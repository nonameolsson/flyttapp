import type { SupabaseClient } from '@supabase/supabase-js';
import type { LanguageModel } from 'ai';
import { chooseAlerts } from '#lib/alerts.ts';
import { pictureInfo } from '#lib/plan-reading.ts';
import type { Database, PendingPlanRecipient } from '#lib/supabase/database.types.ts';
import { shareOfBudget, type CallBudget } from './ai.ts';
import { withConditions } from './listing-condition.ts';
import { loadCommute } from './places.ts';
import { planPicture } from './plan-picture.ts';
import { ensurePlanReading, PLAN_TIMEOUT_MS } from './plan-reading.ts';

/**
 * Reads the floor plans of new homes ahead (spec 7.21), in the hourly run, so that the feed can
 * estimate whether the household's furniture has room before anyone opens the drawing. Only for
 * households with furniture, and only homes that are saved or that reach a member's alert
 * threshold: a plan costs far more to read than an ad.
 */

type Admin = SupabaseClient<Database>;

/** The most plans read in one run, of the run's cap on AI calls. */
export const PLANS_PER_RUN = 4;
/** A reading is not begun with less time left than this. */
const LEAST_MS = 30_000;
/** Kept for fetching the drawing and saving what came of it. */
const MARGIN_MS = 12_000;

export type PlansAheadResult = {
	read: number;
	/** Taken over from the same plan in another household. */
	reused: number;
	failed: number;
	left: number;
	/** Model calls this stage took from the run's budget. */
	calls: number;
	error?: string;
};

type Wanted = { listing: string; url: string; known: boolean };

/** The plans worth reading for a member: saved homes first, then the best matches. */
export async function plansWorthReading(
	admin: Admin,
	recipient: PendingPlanRecipient,
	now = new Date()
): Promise<Wanted[]> {
	const saved = recipient.listings.filter((listing) => listing.saved);
	let others = await withConditions(
		admin,
		recipient.listings.filter((listing) => !listing.saved)
	);
	if (recipient.preferences.weight_commute > 0 && others.length > 0) {
		const commute = await loadCommute(
			admin,
			recipient.preferences,
			others.map(({ id }) => id),
			recipient.user_id
		);
		others = others.map((listing) => ({ ...listing, commute: commute[listing.id] ?? null }));
	}
	const areas = (recipient.areas ?? []).map((area) => ({
		center: { lat: area.center_lat, lng: area.center_lng }
	}));
	const plansOf = new Map(recipient.listings.map(({ id, plans }) => [id, plans]));
	const matching = chooseAlerts(
		{ preferences: recipient.preferences, listings: others },
		areas,
		now
	).map(({ listing }) => listing);
	return [...saved, ...matching].flatMap(({ id }) =>
		(plansOf.get(id) ?? []).map((plan) => ({ listing: id, ...plan }))
	);
}

/**
 * Reads the plans that matter until the stage's share of the budget or `deadline` (ms since the
 * epoch) runs out; the rest wait for the next run. A call is taken from the budget before the
 * plan is claimed, so that an empty budget never uses up one of its three attempts.
 */
export async function readPlansAhead(
	admin: Admin,
	options: {
		budget: CallBudget;
		deadline: number;
		maxCalls?: number;
		model?: LanguageModel;
		fetcher?: typeof fetch;
	}
): Promise<PlansAheadResult> {
	const { deadline, maxCalls = PLANS_PER_RUN, model, fetcher } = options;
	const budget = shareOfBudget(options.budget, maxCalls);
	const outcome: PlansAheadResult = { read: 0, reused: 0, failed: 0, left: 0, calls: 0 };
	const { data, error } = await admin.rpc('pending_plan_readings');
	if (error) throw new Error(`Loading floor plans to read failed: ${error.message}`);

	// One entry per drawing: the first home is read, and the others then take over its reading.
	const byUrl = new Map<string, { known: boolean; listings: Set<string> }>();
	for (const recipient of data ?? []) {
		for (const { url, listing, known } of await plansWorthReading(admin, recipient)) {
			const same = byUrl.get(url) ?? { known, listings: new Set<string>() };
			same.listings.add(listing);
			byUrl.set(url, same);
		}
	}

	await Promise.all(
		[...byUrl].map(async ([url, { known, listings }]) => {
			const timeLeft = deadline - Date.now();
			// Nothing is awaited before the call is taken, so the first in line get theirs.
			if (!known && (timeLeft < LEAST_MS || !budget.take())) {
				outcome.left += listings.size;
				return;
			}
			const timeoutMs = Math.min(PLAN_TIMEOUT_MS, timeLeft - MARGIN_MS);
			for (const [i, listing] of [...listings].entries()) {
				const state = await ensurePlanReading(
					admin,
					{ listing, url },
					{ model, fetcher, timeoutMs }
				);
				if (state.status === 'done') outcome[known || i > 0 ? 'reused' : 'read'] += 1;
				else {
					// A page may be reading it right now.
					if (state.status === 'failed') outcome.failed += 1;
					else outcome.left += 1;
					// The other homes would each cost a call that was not counted.
					break;
				}
			}
		})
	);
	outcome.calls = budget.used;
	if (outcome.failed > 0) outcome.error = `${outcome.failed} floor plans could not be read.`;
	return outcome;
}

/** Drawings whose shape is looked up in one run. */
const RATIOS_PER_RUN = 5;

/**
 * Looks up the shape of drawings whose scale or reading was saved before it was kept, without
 * AI. Gives how many were found.
 */
export async function fillPlanRatios(
	admin: Admin,
	deadline: number,
	fetcher: typeof fetch = fetch
): Promise<number> {
	const { data, error } = await admin.rpc('plans_without_ratio', { p_limit: RATIOS_PER_RUN });
	if (error) throw new Error(`Loading floor plans without a shape failed: ${error.message}`);
	let found = 0;
	for (const url of data ?? []) {
		if (deadline - Date.now() < MARGIN_MS) break;
		const picture = await planPicture(url, fetcher);
		const info = picture && pictureInfo(picture);
		if (!info) continue;
		const { error: saveError } = await admin.rpc('set_plan_ratio', {
			p_plan_url: url,
			p_ratio: info.width / info.height
		});
		if (saveError) console.error('Saving the shape of a floor plan failed', saveError.message);
		else found += 1;
	}
	return found;
}
