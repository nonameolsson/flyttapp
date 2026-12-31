import { createAnthropic } from '@ai-sdk/anthropic';
import { ANTHROPIC_API_KEY } from '$app/env/private';
import { generateText, Output, type LanguageModel, type ModelMessage } from 'ai';
import type { z } from 'zod';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '#lib/supabase/database.types.ts';

/**
 * The language model behind the AI features (spec 9), through the Vercel AI
 * SDK and Anthropic's Claude. Every feature calls the model through
 * `generateStructured()` here, so model choice, timeouts, failure logging and
 * the per-run call budget live in one place.
 *
 * AI is optional: with no ANTHROPIC_API_KEY, or when a call fails, the helpers
 * answer `{ ok: false }` and never throw, and the app keeps its rule-based
 * behaviour (scoring, regex paste parsing). Callers save what a call returns
 * (per listing), so a listing is read once, not on every fetch or page view.
 *
 * What may be sent is in spec 10: listing text and photos, and for application
 * drafts only the finance fields the member chose. Never personal identity
 * numbers or bank details.
 */

/**
 * Which model a call uses. `small` is for high-volume reads where it is good
 * enough (one read per new listing); `medium` where the small one was tried and
 * was not (measuring a floor plan); `large` for work that needs more judgement.
 */
export type AiTier = 'small' | 'medium' | 'large';

export const AI_MODELS: Record<AiTier, string> = {
	small: 'claude-haiku-5-5',
	medium: 'claude-sonnet-5-6',
	large: 'claude-opus-5-5'
};

/**
 * The longest answer a call may give, unless the feature asks for more. The
 * SDK's default is the model's maximum (128K), far beyond a JSON answer.
 */
export const AI_MAX_OUTPUT_TOKENS = 4_000;

/** A call is given up after this long; the hourly run must not hang on it. */
export const AI_TIMEOUT_MS = 30_000;

/** The most model calls one hourly fetch run makes, so a burst of new listings cannot run up a bill. */
export const AI_CALLS_PER_RUN = 40;

/** Whether the AI features are set up (ANTHROPIC_API_KEY). */
export function aiEnabled(): boolean {
	return Boolean(ANTHROPIC_API_KEY);
}

/**
 * Whether the admins' off switch allows AI (Admin > AI). True when the check
 * fails, for example before its migration is applied: the switch only ever
 * turns AI off.
 */
export async function aiSwitchedOn(supabase: SupabaseClient<Database>): Promise<boolean> {
	const { data, error } = await supabase.rpc('ai_switched_on');
	if (error) {
		console.error('Reading the AI switch failed', error.message);
		return true;
	}
	return data !== false;
}

let provider: ReturnType<typeof createAnthropic> | undefined;

/** The model for a tier, or null when AI is not set up. */
export function aiModel(tier: AiTier = 'small'): LanguageModel | null {
	if (!ANTHROPIC_API_KEY) return null;
	provider ??= createAnthropic({ apiKey: ANTHROPIC_API_KEY });
	return provider(AI_MODELS[tier]);
}

/**
 * Counts model calls against a cap, e.g. one per hourly run. `take()` answers
 * false once the cap is reached; the caller then leaves the rest for the next
 * run.
 */
export function createCallBudget(limit = AI_CALLS_PER_RUN) {
	let used = 0;
	return {
		take(): boolean {
			if (used >= limit) return false;
			used += 1;
			return true;
		},
		get used() {
			return used;
		},
		get remaining() {
			return Math.max(0, limit - used);
		},
		/** The cap, shown beside the calls used on Admin > Översikt (issue #123). */
		get limit() {
			return limit;
		}
	};
}

export type CallBudget = ReturnType<typeof createCallBudget>;

/**
 * At most `limit` calls of a run's budget, for work that goes first and must
 * leave the rest to the others.
 */
export function shareOfBudget(budget: CallBudget, limit: number): CallBudget {
	let used = 0;
	return {
		take(): boolean {
			if (used >= limit || !budget.take()) return false;
			used += 1;
			return true;
		},
		get used() {
			return used;
		},
		get remaining() {
			return Math.max(0, Math.min(limit - used, budget.remaining));
		},
		get limit() {
			return limit;
		}
	};
}

export type StructuredRequest<T> = {
	/** Names the feature in logs, e.g. 'listing-read'. */
	task: string;
	/** The shape of the answer; the reply is validated against it. */
	schema: z.ZodType<T>;
	/** Standing instructions for the model. */
	instructions?: string;
	/** The input: plain text, or messages (e.g. listing text with photos). */
	prompt: string | ModelMessage[];
	tier?: AiTier;
	/** Counted before the call; a spent budget skips it. */
	budget?: CallBudget;
	timeoutMs?: number;
	maxOutputTokens?: number;
	/** For tests: a mock model instead of the configured one. */
	model?: LanguageModel;
};

export type StructuredResult<T> =
	| { ok: true; output: T; model: string; inputTokens?: number; outputTokens?: number }
	| {
			ok: false;
			/** unavailable: no key; budget: the run's cap is reached; failed: the call or its answer failed. */
			reason: 'unavailable' | 'budget' | 'failed';
			/** Why it failed, short and without the prompt, for the admin pages. */
			error?: string;
	  };

/**
 * Asks the model for one schema-validated JSON answer. Never throws: a missing
 * key, a spent budget, a timeout, an API error or an answer that does not match
 * the schema all come back as `{ ok: false }`, and failures are logged.
 */
export async function generateStructured<T>(
	request: StructuredRequest<T>
): Promise<StructuredResult<T>> {
	const tier = request.tier ?? 'small';
	const model = request.model ?? aiModel(tier);
	if (!model) return { ok: false, reason: 'unavailable' };
	if (request.budget && !request.budget.take()) return { ok: false, reason: 'budget' };

	try {
		const result = await generateText({
			model,
			output: Output.object({ schema: request.schema }),
			instructions: request.instructions,
			...(typeof request.prompt === 'string'
				? { prompt: request.prompt }
				: { messages: request.prompt }),
			timeout: request.timeoutMs ?? AI_TIMEOUT_MS,
			maxOutputTokens: request.maxOutputTokens ?? AI_MAX_OUTPUT_TOKENS,
			maxRetries: 1
		});
		return {
			ok: true,
			output: result.output,
			model: typeof model === 'string' ? model : model.modelId,
			inputTokens: result.usage.inputTokens,
			outputTokens: result.usage.outputTokens
		};
	} catch (error) {
		const described = describeError(error);
		console.error(`AI ${request.task} failed (${tier}):`, described);
		return { ok: false, reason: 'failed', error: described };
	}
}

/**
 * A short description of a failure for the logs and the admin pages, without
 * the prompt or the reply: the error, its HTTP status when the API answered,
 * and the API's own message (e.g. a wrong model id or a rejected key).
 */
export function describeError(error: unknown): string {
	if (!(error instanceof Error)) return String(error).slice(0, 300);
	const parts = [`${error.name}: ${error.message}`];
	// The SDK wraps the last API error (retries) and keeps the API's answer on it.
	const api = (error as { lastError?: unknown }).lastError ?? error;
	const { statusCode, responseBody } = api as { statusCode?: unknown; responseBody?: unknown };
	if (typeof statusCode === 'number') parts.push(`HTTP ${statusCode}`);
	if (typeof responseBody === 'string' && responseBody) parts.push(apiMessage(responseBody));
	return parts.join(' · ').slice(0, 300);
}

/** The message in an Anthropic error body ({"error": {"message": ...}}), or the body itself. */
function apiMessage(body: string): string {
	try {
		const message = (JSON.parse(body) as { error?: { message?: unknown } }).error?.message;
		if (typeof message === 'string') return message;
	} catch {
		// Not JSON: show the start of it.
	}
	return body.slice(0, 200);
}
