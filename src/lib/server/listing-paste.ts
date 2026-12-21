import type { LanguageModel } from 'ai';
import {
	aiFormValues,
	PASTE_INSTRUCTIONS,
	pastePrompt,
	pasteSchema,
	worthReading
} from '#lib/listings/paste-ai.ts';
import { PASTE_MAX_LENGTH, pasteFormValues } from '#lib/listings/paste.ts';
import { generateStructured } from './ai.ts';
import { swedishToday } from './describe-wishes.ts';

/** The member is waiting at the form; after this the rules' reading stands. */
export const PASTE_TIMEOUT_MS = 12_000;

/** Who read the text: the AI; the rules since AI is off or had nothing to read; or the rules after a failed call. */
export type PasteReader = 'ai' | 'rules' | 'failed';

/**
 * Reads a pasted listing into the manual entry form's values (issue #19, spec
 * 5). Only the pasted text and today's date are sent to the model (spec 10),
 * and links in it are never opened. The rules read the text first, so the form
 * is filled in whether or not the AI answers.
 */
export async function readPastedListing(options: {
	pasted: string;
	/** The link the text was shared with, when it came separately. */
	url?: string | null;
	/** The household's search area names. */
	areas: string[];
	/** False when AI is not set up or switched off under Admin > AI. */
	useAi: boolean;
	now?: Date;
	/** For tests: a mock model instead of the configured one. */
	model?: LanguageModel;
}): Promise<{ values: Record<string, string>; by: PasteReader }> {
	const now = options.now ?? new Date();
	const text = options.pasted.slice(0, PASTE_MAX_LENGTH);
	const rules = pasteFormValues(text, options.url ?? null, now, options.areas);
	if (!options.useAi || !worthReading(text)) return { values: rules, by: 'rules' };

	const result = await generateStructured({
		task: 'listing-paste',
		schema: pasteSchema,
		instructions: PASTE_INSTRUCTIONS,
		prompt: pastePrompt(text, swedishToday(now)),
		tier: 'small',
		timeoutMs: PASTE_TIMEOUT_MS,
		maxOutputTokens: 1_000,
		model: options.model
	});
	if (!result.ok) return { values: rules, by: result.reason === 'failed' ? 'failed' : 'rules' };
	return { values: aiFormValues(result.output, rules, text), by: 'ai' };
}
