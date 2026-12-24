import { createHash } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { LanguageModel } from 'ai';
import { generateStructured, type CallBudget } from '#lib/server/ai.ts';
import { checkedForSigns, type AiSign } from '#lib/listings/ai-signs.ts';
import {
	checkedSummarySchema,
	normalizeSummary,
	summaryPrompt,
	summarySchema,
	CHECKED_SUMMARY_INSTRUCTIONS,
	SUMMARY_INSTRUCTIONS,
	type SummaryAnswer,
	type SummaryInput
} from '#lib/listings/summary.ts';
import type {
	Database,
	ListingSummaryRow,
	PendingListingSummary
} from '#lib/supabase/database.types.ts';

/**
 * Makes and saves the AI summary of listings (issue #55): in the hourly run
 * for new listings (`runListingSummaries()`), and on a listing's page when it
 * has none yet (`ensureListingSummary()`), e.g. right after a paste. The same
 * call looks for signs of a rental scam (issue #21, spec 7.9) on homes that
 * are checked for them. Only the listing's own text and facts are sent
 * (spec 10). Without ANTHROPIC_API_KEY nothing is made and the pages show no
 * summary.
 */

type Admin = SupabaseClient<Database>;
type SummaryFields = Pick<
	ListingSummaryRow,
	'summary_sv' | 'summary_en' | 'red_flags' | 'warning_signs'
>;

/** The same hash as public.listing_text_hash() in the database. */
export function textHash(title: string | null, description: string | null): string {
	return createHash('md5')
		.update(`${title ?? ''}\n${description ?? ''}`, 'utf8')
		.digest('hex');
}

type Options = {
	/** Also look for signs of a scam: only for a home `checkedForSigns()` accepts. */
	checkSigns?: boolean;
	budget?: CallBudget;
	timeoutMs?: number;
	/** For tests: a mock model. */
	model?: LanguageModel;
};

type Made = SummaryFields & { model: string };

/** Asks the model for one listing's summary. Null when AI is off, the budget is spent or the call failed. */
export async function summarizeListing(
	listing: SummaryInput,
	options: Options = {}
): Promise<Made | null> {
	const result = await askForSummary(listing, options);
	return 'error' in result ? null : result;
}

/** The summary, or why there is none: the AI call's error, or that its answer was empty. */
async function askForSummary(
	listing: SummaryInput,
	options: Options
): Promise<Made | { error: string }> {
	const result = await generateStructured<SummaryAnswer>({
		task: 'listing-summary',
		schema: options.checkSigns ? checkedSummarySchema : summarySchema,
		instructions: options.checkSigns ? CHECKED_SUMMARY_INSTRUCTIONS : SUMMARY_INSTRUCTIONS,
		prompt: summaryPrompt(listing),
		tier: 'small',
		budget: options.budget,
		timeoutMs: options.timeoutMs,
		model: options.model
	});
	if (!result.ok) return { error: result.error ?? result.reason };
	const fields = normalizeSummary(result.output, listing);
	return fields ? { ...fields, model: result.model } : { error: 'The answer held no summary.' };
}

/**
 * Summaries already made from these texts, e.g. for the same home in another
 * household; one that was checked for signs before one that was not.
 */
async function summariesByHash(admin: Admin, hashes: string[]) {
	const found = new Map<string, Made>();
	if (hashes.length === 0) return found;
	const { data, error } = await admin
		.from('listing_summary')
		.select('text_hash, summary_sv, summary_en, red_flags, warning_signs, model')
		.in('text_hash', hashes);
	if (error) console.error('Loading listing summaries failed', error.message);
	for (const { text_hash, ...row } of data ?? [])
		if (row.warning_signs || !found.get(text_hash)?.warning_signs) found.set(text_hash, row);
	return found;
}

/**
 * The saved summary of the same text, when it will do: a home that is checked
 * for signs needs one that was. A home that is not checked gets no signs.
 */
function reusable(known: Made | undefined, checkSigns: boolean): Made | undefined {
	if (!known) return undefined;
	if (!checkSigns) return { ...known, warning_signs: null };
	return known.warning_signs ? known : undefined;
}

async function save(admin: Admin, row: Omit<ListingSummaryRow, 'created_at'>): Promise<boolean> {
	const { error } = await admin
		.from('listing_summary')
		.upsert({ ...row, created_at: new Date().toISOString() }, { onConflict: 'listing_id' });
	if (error) console.error('Saving a listing summary failed', error.message);
	return !error;
}

export type SummaryRunResult = {
	made: number;
	reused: number;
	failed: number;
	left: number;
	/** Model calls this run took from its budget, and the budget's cap (issue #123). */
	calls: number;
	cap: number;
	/** When summaries failed: how many, and the first reason, for the run's record. */
	error?: string;
};

/** Calls made at once in the hourly run. */
const CONCURRENCY = 4;

/**
 * Summarises live listings that have no summary, or one made from older text,
 * newest first, then checks those summarised before signs were looked for,
 * until `budget` or `deadline` (ms since the epoch) runs out; the rest wait
 * for the next run. With `newToCheck` it takes only the new homes that are
 * checked for signs: the hourly run does those before the alerts, which name
 * the signs.
 */
export async function runListingSummaries(
	admin: Admin,
	options: { budget: CallBudget; deadline: number; model?: LanguageModel; newToCheck?: boolean }
): Promise<SummaryRunResult> {
	const outcome: SummaryRunResult = {
		made: 0,
		reused: 0,
		failed: 0,
		left: 0,
		calls: 0,
		cap: options.budget.limit
	};
	const { data, error } = await admin.rpc('pending_listing_summaries', { p_limit: 200 });
	if (error) throw new Error(`Loading listings to summarise failed: ${error.message}`);
	const pending = (data ?? []).filter(
		(l) => !options.newToCheck || (l.check_signs && l.is_new && !l.check_only)
	);
	const known = await summariesByHash(admin, [...new Set(pending.map((l) => l.text_hash))]);

	const errors = new Map<string, number>();
	const queue: PendingListingSummary[] = [];
	for (const listing of pending) {
		const same = reusable(known.get(listing.text_hash), listing.check_signs);
		if (
			same &&
			(await save(admin, { listing_id: listing.id, text_hash: listing.text_hash, ...same }))
		)
			outcome.reused += 1;
		else queue.push(listing);
	}

	while (queue.length > 0) {
		const left = options.deadline - Date.now();
		if (left < 5_000 || options.budget.remaining === 0) break;
		// No more at once than there are calls left: the rest wait, they have not failed.
		const batch = queue.splice(0, Math.min(CONCURRENCY, options.budget.remaining));
		await Promise.all(
			batch.map(async ({ id, text_hash, check_signs, ...listing }) => {
				// Another listing in this run may have the same text.
				const summary =
					reusable(known.get(text_hash), check_signs) ??
					(await askForSummary(listing, {
						checkSigns: check_signs,
						budget: options.budget,
						timeoutMs: Math.min(left - 2_000, 30_000),
						model: options.model
					}));
				const failure =
					'error' in summary
						? summary.error
						: (await save(admin, { listing_id: id, text_hash, ...summary }))
							? null
							: 'Saving the summary failed.';
				if (failure === null && !('error' in summary)) {
					known.set(text_hash, summary);
					outcome.made += 1;
				} else {
					outcome.failed += 1;
					if (failure) errors.set(failure, (errors.get(failure) ?? 0) + 1);
				}
			})
		);
	}
	outcome.left = queue.length;
	outcome.calls = options.budget.used;
	if (outcome.failed > 0) outcome.error = describeFailures(outcome.failed, errors);
	return outcome;
}

/** "3 failed: <most common reason> (2), <next> (1)", short enough for job_run.errors. */
export function describeFailures(failed: number, errors: Map<string, number>): string {
	const reasons = [...errors]
		.sort((a, b) => b[1] - a[1])
		.slice(0, 3)
		.map(([reason, count]) => `${reason} (${count})`);
	return `${failed} failed: ${reasons.join('; ') || 'unknown'}`.slice(0, 1000);
}

type PageListing = SummaryInput & { id: string };

/**
 * The summary for a listing's page: the saved one when its text has not
 * changed, otherwise one made now and saved (a pasted listing, or one the
 * hourly run has not reached). Null without a summary or AI.
 */
export async function ensureListingSummary(
	admin: Admin,
	listing: PageListing,
	saved: Omit<ListingSummaryRow, 'listing_id' | 'created_at'> | null,
	options: Options = {}
): Promise<SummaryFields | null> {
	if (!listing.description?.trim()) return null;
	const hash = textHash(listing.title, listing.description);
	if (saved?.text_hash === hash) return saved;
	const { id, ...input } = listing;
	const summary =
		reusable((await summariesByHash(admin, [hash])).get(hash), options.checkSigns ?? false) ??
		(await summarizeListing(input, options));
	if (!summary) return null;
	await save(admin, { listing_id: id, text_hash: hash, ...summary });
	return summary;
}

export type RemakeResult =
	| { ok: true; summary: SummaryFields; listings: number }
	| { ok: false; reason: 'not_found' | 'no_text' | 'failed' };

/**
 * Makes a listing's summary again from scratch, for an admin who found it
 * wrong (Admin > AI). Every listing with the same text gets the new one too,
 * since they share it. The caller checks the key and the switch.
 */
export async function remakeListingSummary(
	admin: Admin,
	listingId: string,
	options: Options = {}
): Promise<RemakeResult> {
	const { data: listing, error } = await admin
		.from('listing')
		.select(
			'id, title, description, type, area, rooms, size_m2, rent_sek, available_from, available_to, contract_type, furnished, listing_source (source)'
		)
		.eq('id', listingId)
		.maybeSingle();
	if (error) console.error('Loading a listing to summarise failed', error.message);
	if (!listing) return { ok: false, reason: 'not_found' };
	if (!listing.description?.trim()) return { ok: false, reason: 'no_text' };

	const { id, listing_source, ...input } = listing;
	const checkSigns = checkedForSigns((listing_source ?? []).map((s) => s.source));
	const summary = await summarizeListing(input, { ...options, checkSigns });
	if (!summary) return { ok: false, reason: 'failed' };
	const hash = textHash(listing.title, listing.description);
	if (!(await save(admin, { listing_id: id, text_hash: hash, ...summary })))
		return { ok: false, reason: 'failed' };
	// A home that is not checked must not take the signs from those that are.
	const { warning_signs, ...shared } = summary;
	const { error: shareError, count } = await admin
		.from('listing_summary')
		.update(
			{ ...shared, ...(warning_signs && { warning_signs }), created_at: new Date().toISOString() },
			{ count: 'exact' }
		)
		.eq('text_hash', hash)
		.neq('listing_id', id);
	if (shareError) console.error('Sharing a remade summary failed', shareError.message);
	return { ok: true, summary, listings: 1 + (count ?? 0) };
}

/** Listings asked about in one request. */
const SIGN_IDS_PER_REQUEST = 100;

/**
 * Listings with what the AI found in them, for alerts and digests (spec 7.4,
 * 7.9): only from a summary of the text as it is now.
 */
export async function withWarningSigns<
	T extends { id: string; title: string | null; description: string | null }
>(admin: Admin, listings: T[]): Promise<(T & { ai_signs: AiSign[] | null })[]> {
	const saved = new Map<string, Pick<ListingSummaryRow, 'text_hash' | 'warning_signs'>>();
	for (let i = 0; i < listings.length; i += SIGN_IDS_PER_REQUEST) {
		const { data, error } = await admin
			.from('listing_summary')
			.select('listing_id, text_hash, warning_signs')
			.in(
				'listing_id',
				listings.slice(i, i + SIGN_IDS_PER_REQUEST).map((listing) => listing.id)
			);
		// The rules' signs are still named.
		if (error) console.error('Loading warning signs failed', error.message);
		for (const row of data ?? []) saved.set(row.listing_id, row);
	}
	return listings.map((listing) => {
		const row = saved.get(listing.id);
		const current = row?.text_hash === textHash(listing.title, listing.description);
		return { ...listing, ai_signs: (current && row?.warning_signs) || null };
	});
}
