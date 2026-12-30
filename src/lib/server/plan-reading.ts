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
import { USER_AGENT } from './sources/types.ts';

/**
 * Reads a floor plan's scale and rooms with AI (spec 7.21), once per plan and
 * when a member first opens the furniture page. Only the drawing is sent (spec
 * 10). Without AI, or when it fails, the member sets the scale by hand.
 */

type Admin = SupabaseClient<Database>;

const FETCH_TIMEOUT_MS = 10_000;
export const PLAN_TIMEOUT_MS = 60_000;
/** The API takes pictures of up to 10 MB in base64, a third larger than the file. */
const MAX_BYTES = 7_400_000;
/** Thinking counts too, and a large home has many rooms. */
const MAX_OUTPUT_TOKENS = 12_000;
/** A reading that has not answered by now never will; the database has the same limit. */
const GIVEN_UP_MS = 2 * 60_000;

type Options = {
	/** For tests: a mock model instead of the configured one. */
	model?: LanguageModel;
	fetcher?: typeof fetch;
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

async function fetchPicture(url: string, fetcher: typeof fetch): Promise<Uint8Array | null> {
	try {
		const response = await fetcher(url, {
			headers: { 'user-agent': USER_AGENT },
			signal: AbortSignal.timeout(FETCH_TIMEOUT_MS)
		});
		if (!response.ok || Number(response.headers.get('content-length')) > MAX_BYTES) return null;
		const bytes = new Uint8Array(await response.arrayBuffer());
		return bytes.byteLength > MAX_BYTES ? null : bytes;
	} catch {
		return null;
	}
}

/** Asks the model about one drawing; null when it could not be read. */
export async function readPlan(
	url: string,
	{ model, fetcher = fetch }: Options = {}
): Promise<{ reading: PlanReading; model: string } | null> {
	const picture = await fetchPicture(url, fetcher);
	const info = picture && pictureInfo(picture);
	if (!info) {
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
		timeoutMs: PLAN_TIMEOUT_MS,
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
	const saved = async () => {
		const { data } = await admin
			.from('plan_reading')
			.select('reading, failed, attempts, updated_at')
			.match(key)
			.maybeSingle();
		return readingState(data);
	};
	// Read already (also for the same plan in another household), or on its way.
	if (!claimed) return saved();

	const made = await readPlan(plan.url, options);
	const { error: saveError } = await admin
		.from('plan_reading')
		.update(
			made ? { reading: made.reading as unknown as Json, model: made.model } : { failed: true }
		)
		.match(key);
	if (saveError) console.error('Saving a floor plan reading failed', saveError.message);
	return made ? { status: 'done', reading: made.reading } : saved();
}
