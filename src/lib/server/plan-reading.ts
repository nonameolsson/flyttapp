import type { SupabaseClient } from '@supabase/supabase-js';
import type { LanguageModel } from 'ai';
import {
	MAX_ATTEMPTS,
	pictureInfo,
	PLAN_INSTRUCTIONS,
	planPrompt,
	planSchema,
	readingFrom,
	savedReading,
	seenSize,
	type PlanReading,
	type ReadingState
} from '#lib/plan-reading.ts';
import type { Database, Json, PlanReadingRow } from '#lib/supabase/database.types.ts';
import { generateStructured } from './ai.ts';
import { planPicture } from './plan-picture.ts';

/**
 * Reads a floor plan's scale, rooms, wardrobes, windows, north and drawn furniture with AI (spec 7.21), once per
 * plan: when a member first opens the furniture page, or ahead in the hourly run (plan-ahead.ts). Only the drawing is sent (spec
 * 10). Without AI, or when it fails, the member sets the scale by hand.
 */

type Admin = SupabaseClient<Database>;

export const PLAN_TIMEOUT_MS = 60_000;
/** The API takes pictures of up to 10 MB in base64, a third larger than the file. */
const MAX_BYTES = 7_400_000;
/** Thinking counts too, and a large home has many rooms. */
const MAX_OUTPUT_TOKENS = 16_000;
/** A reading that has not answered by now never will; the database has the same limit. */
const GIVEN_UP_MS = 2 * 60_000;

type Options = {
	/** For tests: a mock model instead of the configured one. */
	model?: LanguageModel;
	fetcher?: typeof fetch;
	timeoutMs?: number;
};

export function readingState(
	row: Pick<PlanReadingRow, 'reading' | 'failed' | 'attempts' | 'updated_at'> | null,
	now = Date.now()
): ReadingState {
	if (!row) return { status: 'none' };
	const reading = savedReading(row.reading);
	if (reading) return { status: 'done', reading };
	if (!row.failed && now - Date.parse(row.updated_at) < GIVEN_UP_MS) return { status: 'busy' };
	return { status: 'failed', again: row.attempts < MAX_ATTEMPTS };
}

/** Asks the model about one drawing; null when it could not be read. */
export async function readPlan(
	url: string,
	{ model, fetcher = fetch, timeoutMs = PLAN_TIMEOUT_MS }: Options = {}
): Promise<{ reading: PlanReading; model: string } | null> {
	const picture = await planPicture(url, fetcher);
	const info = picture && picture.byteLength <= MAX_BYTES ? pictureInfo(picture) : null;
	if (!picture || !info) {
		console.error('A floor plan could not be fetched as a picture');
		return null;
	}
	const size = seenSize(info);
	const result = await generateStructured({
		task: 'plan-reading',
		schema: planSchema,
		instructions: PLAN_INSTRUCTIONS,
		prompt: planPrompt(picture, info.mediaType, size),
		tier: 'medium',
		timeoutMs,
		maxOutputTokens: MAX_OUTPUT_TOKENS,
		model
	});
	const reading = result.ok ? readingFrom(result.output, size) : null;
	return result.ok && reading ? { reading, model: result.model } : null;
}

/**
 * Reads a home's plan unless it is read already or being read, and saves what
 * came of it. The caller has checked that the home is the member's own and that
 * the plan is one of its plans. `admin` writes, since members only read.
 */
export async function ensurePlanReading(
	admin: Admin,
	plan: { listing: string; url: string },
	options: Options = {}
): Promise<ReadingState> {
	const key = { listing_id: plan.listing, plan_url: plan.url };
	const { data: claimed, error } = await admin.rpc('claim_plan_reading', {
		p_listing_id: plan.listing,
		p_plan_url: plan.url
	});
	if (error) {
		console.error('Claiming a floor plan failed', error.code, error.message);
		return { status: 'failed', again: false };
	}
	const kept = async () => {
		const { data } = await admin
			.from('plan_reading')
			.select('reading, failed, attempts, updated_at')
			.match(key)
			.maybeSingle();
		return data;
	};
	const saved = async () => readingState(await kept());
	// Read already (also for the same plan in another household), or on its way.
	if (!claimed) return saved();

	// Read before AI looked for all that it does now: what members have seen stays.
	const before = (await kept())?.reading as Partial<PlanReading> | null | undefined;
	const made = await readPlan(plan.url, options);
	if (made && savedReading(before)) made.reading = { ...made.reading, ...before };
	const { error: saveError } = await admin
		.from('plan_reading')
		.update(
			made ? { reading: made.reading as unknown as Json, model: made.model } : { failed: true }
		)
		.match(key);
	if (saveError) console.error('Saving a floor plan reading failed', saveError.message);
	return made ? { status: 'done', reading: made.reading } : saved();
}
