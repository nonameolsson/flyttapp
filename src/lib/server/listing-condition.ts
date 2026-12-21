import type { SupabaseClient } from '@supabase/supabase-js';
import type { LanguageModel } from 'ai';
import {
	CONDITION_INSTRUCTIONS,
	CONDITION_VALUE,
	conditionPrompt,
	conditionSchema,
	MAX_CONDITION_PHOTOS,
	normalizeCondition,
	type ConditionFields,
	type ConditionListing
} from '#lib/listings/condition.ts';
import { detectCondition, type Condition } from '#lib/listings/text.ts';
import type {
	Database,
	ListingConditionRow,
	PendingListingCondition
} from '#lib/supabase/database.types.ts';
import { generateStructured, type CallBudget } from './ai.ts';
import { describeFailures, textHash } from './listing-summary.ts';
import { USER_AGENT } from './sources/types.ts';

/**
 * Rates the condition of new and changed listings with AI (issue #18), in the
 * hourly run before the alerts, so a new listing is scored with its rating.
 * Only the listing's own text, building years and first photos are sent, the
 * photos by address (spec 10). Without ANTHROPIC_API_KEY nothing is rated and
 * the score keeps the keyword rule.
 */

type Admin = SupabaseClient<Database>;
type Made = ConditionFields & { model: string };

/**
 * The described condition for the score (spec 6): the saved rating while the
 * text is the one it was made from, otherwise the keyword rule. A rating of
 * 'unknown' answers null, since the AI read the text and found nothing.
 */
export function conditionFor(
	saved: Pick<ListingConditionRow, 'text_hash' | 'level'> | null | undefined,
	title: string | null,
	description: string | null
): number | Condition | null {
	if (saved && saved.text_hash === textHash(title, description))
		return CONDITION_VALUE[saved.level];
	return detectCondition(`${title ?? ''}\n${description ?? ''}`);
}

/** Listing ids per request, to keep its address short. */
const IDS_PER_REQUEST = 100;

/**
 * Adds the described condition to listings about to be scored for alerts and
 * digests. When the ratings cannot be loaded the keyword rule stands in.
 */
export async function withConditions<
	T extends { id: string; title: string | null; description: string | null }
>(admin: Admin, listings: T[]): Promise<(T & { condition: number | Condition | null })[]> {
	const saved = new Map<string, Pick<ListingConditionRow, 'text_hash' | 'level'>>();
	for (let i = 0; i < listings.length; i += IDS_PER_REQUEST) {
		const { data, error } = await admin
			.from('listing_condition')
			.select('listing_id, text_hash, level')
			.in(
				'listing_id',
				listings.slice(i, i + IDS_PER_REQUEST).map((listing) => listing.id)
			);
		if (error) console.error('Loading condition ratings failed', error.message);
		for (const row of data ?? []) saved.set(row.listing_id, row);
	}
	return listings.map((listing) => ({
		...listing,
		condition: conditionFor(saved.get(listing.id), listing.title, listing.description)
	}));
}

/**
 * The largest photo sent, in bytes. The API takes images of up to 10 MB in
 * base64, which is a third larger than the file.
 */
const MAX_PHOTO_BYTES = 7_400_000;
const PHOTO_CHECK_TIMEOUT_MS = 3_000;

/** Whether the photo's host says that it is too large to send. When the host does not say, it is sent. */
async function isTooLarge(url: string, fetcher: typeof fetch): Promise<boolean> {
	try {
		const response = await fetcher(url, {
			method: 'HEAD',
			headers: { 'user-agent': USER_AGENT },
			signal: AbortSignal.timeout(PHOTO_CHECK_TIMEOUT_MS)
		});
		return response.ok && Number(response.headers.get('content-length')) > MAX_PHOTO_BYTES;
	} catch {
		return false;
	}
}

type Options = {
	budget?: CallBudget;
	timeoutMs?: number;
	model?: LanguageModel;
	/** Asks the photos' hosts for their sizes; tests pass their own. */
	fetcher?: typeof fetch;
};

/**
 * Asks the model for one listing's rating, or answers why there is none. One
 * photo the API cannot take fails the whole request (HTTP 400), so photos
 * that are too large are left out first, and when it fails for another reason
 * the text is tried on its own.
 */
export async function rateCondition(
	listing: ConditionListing,
	options: Options = {}
): Promise<Made | { error: string }> {
	const { fetcher = fetch } = options;
	const photos = await Promise.all(
		listing.photos.map(async (url) => (url && (await isTooLarge(url, fetcher)) ? null : url))
	);
	return askForCondition({ ...listing, photos }, options);
}

async function askForCondition(
	listing: ConditionListing,
	options: Options
): Promise<Made | { error: string }> {
	const result = await generateStructured({
		task: 'listing-condition',
		schema: conditionSchema,
		instructions: CONDITION_INSTRUCTIONS,
		prompt: conditionPrompt(listing),
		tier: 'small',
		budget: options.budget,
		timeoutMs: options.timeoutMs,
		model: options.model
	});
	if (!result.ok) {
		if (listing.photos.some(Boolean) && /\bHTTP 400\b/.test(result.error ?? ''))
			return askForCondition({ ...listing, photos: [] }, options);
		return { error: result.error ?? result.reason };
	}
	const fields = normalizeCondition(result.output, listing);
	return fields ? { ...fields, model: result.model } : { error: 'The answer held no reason.' };
}

const keyOf = (row: { text_hash: string; photos_hash: string }) =>
	`${row.text_hash}:${row.photos_hash}`;

/** Ratings already made from these texts and photos, e.g. for the same home in another household. */
async function ratingsByHash(admin: Admin, pending: PendingListingCondition[]) {
	const found = new Map<string, Made>();
	const hashes = [...new Set(pending.map((listing) => listing.text_hash))];
	for (let i = 0; i < hashes.length; i += IDS_PER_REQUEST) {
		const { data, error } = await admin
			.from('listing_condition')
			.select('text_hash, photos_hash, level, reason_sv, reason_en, phrases, photos, model')
			.in('text_hash', hashes.slice(i, i + IDS_PER_REQUEST));
		if (error) console.error('Loading condition ratings failed', error.message);
		for (const { text_hash, photos_hash, ...row } of data ?? [])
			found.set(keyOf({ text_hash, photos_hash }), row);
	}
	return found;
}

async function save(admin: Admin, listing: PendingListingCondition, made: Made): Promise<boolean> {
	const { error } = await admin.from('listing_condition').upsert(
		{
			listing_id: listing.id,
			text_hash: listing.text_hash,
			photos_hash: listing.photos_hash,
			...made,
			created_at: new Date().toISOString()
		},
		{ onConflict: 'listing_id' }
	);
	if (error) console.error('Saving a condition rating failed', error.message);
	return !error;
}

export type ConditionRunResult = {
	made: number;
	reused: number;
	failed: number;
	left: number;
	/** Model calls this stage took from the run's budget. */
	calls: number;
	/** When ratings failed: how many, and the first reasons, for the run's record. */
	error?: string;
};

/** Calls made at once. */
const CONCURRENCY = 4;

/**
 * The most calls the ratings take of the run's cap, so that a backlog leaves
 * some for the vacancy pages and summaries after them.
 */
export const CONDITION_CALLS_PER_RUN = 25;

/**
 * Rates live listings that have no rating, or one made from other text or
 * photos, newest first, until its share of the budget or `deadline` (ms since
 * the epoch) runs out; the rest wait for the next run.
 */
export async function runListingConditions(
	admin: Admin,
	options: {
		budget: CallBudget;
		deadline: number;
		maxCalls?: number;
		model?: LanguageModel;
		fetcher?: typeof fetch;
	}
): Promise<ConditionRunResult> {
	const { budget, deadline, maxCalls = CONDITION_CALLS_PER_RUN } = options;
	const usedBefore = budget.used;
	const outcome: ConditionRunResult = { made: 0, reused: 0, failed: 0, left: 0, calls: 0 };
	const { data, error } = await admin.rpc('pending_listing_conditions', {
		p_limit: 200,
		p_photos: MAX_CONDITION_PHOTOS
	});
	if (error) throw new Error(`Loading listings to rate failed: ${error.message}`);
	const known = await ratingsByHash(admin, data ?? []);

	// One entry per home: listings with the same text and photos share a call.
	const homes = new Map<string, PendingListingCondition[]>();
	for (const listing of data ?? []) {
		const same = known.get(keyOf(listing));
		if (same && (await save(admin, listing, same))) outcome.reused += 1;
		else homes.set(keyOf(listing), [...(homes.get(keyOf(listing)) ?? []), listing]);
	}

	const errors = new Map<string, number>();
	const fail = (reason: string) => {
		outcome.failed += 1;
		errors.set(reason, (errors.get(reason) ?? 0) + 1);
	};
	const queue = [...homes.values()];
	while (queue.length > 0) {
		const timeLeft = deadline - Date.now();
		const callsLeft = Math.min(budget.remaining, maxCalls - (budget.used - usedBefore));
		if (timeLeft < 5_000 || callsLeft <= 0) break;
		await Promise.all(
			queue.splice(0, Math.min(CONCURRENCY, callsLeft)).map(async (listings) => {
				const made = await rateCondition(listings[0], {
					budget,
					timeoutMs: Math.min(timeLeft - PHOTO_CHECK_TIMEOUT_MS - 1_000, 30_000),
					model: options.model,
					fetcher: options.fetcher
				});
				if ('error' in made) return fail(made.error);
				for (const [i, listing] of listings.entries()) {
					if (!(await save(admin, listing, made))) fail('Saving the rating failed.');
					else if (i === 0) outcome.made += 1;
					else outcome.reused += 1;
				}
			})
		);
	}
	outcome.left = queue.reduce((sum, listings) => sum + listings.length, 0);
	outcome.calls = budget.used - usedBefore;
	if (outcome.failed > 0) outcome.error = describeFailures(outcome.failed, errors);
	return outcome;
}
