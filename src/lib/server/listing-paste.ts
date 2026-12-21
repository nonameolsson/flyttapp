import type { LanguageModel } from 'ai';
import {
	aiFormValues,
	PASTE_INSTRUCTIONS,
	pastePrompt,
	pasteSchema
} from '#lib/listings/paste-ai.ts';
import {
	contractAssumed,
	PASTE_MAX_LENGTH,
	pasteFormValues,
	worthReading
} from '#lib/listings/paste.ts';
import { withoutIdentityNumbers } from '#lib/listings/reply.ts';
import { generateStructured } from './ai.ts';
import { swedishToday } from './describe-wishes.ts';

/** The member is waiting at the form; after this the rules' reading stands. */
export const PASTE_TIMEOUT_MS = 12_000;

/** Who read the text: the AI; the rules since AI is off or had nothing to read; or the rules after a failed call. */
export type PasteReader = 'ai' | 'rules' | 'failed';

/**
 * Reads a pasted listing into the manual entry form's values (issue #19, spec
 * 5). Only the pasted text, without identity numbers, and today's date are sent to the model (spec 10),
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
}): Promise<{
	values: Record<string, string>;
	by: PasteReader;
	/** Second hand only because the link is to Facebook, so the page can say so. */
	contractAssumed: boolean;
}> {
	const now = options.now ?? new Date();
	const text = options.pasted.slice(0, PASTE_MAX_LENGTH);
	const rules = pasteFormValues(text, options.url ?? null, now, options.areas);
	const assumed = contractAssumed(rules, text);
	if (!options.useAi || !worthReading(text)) {
		return { values: rules, by: 'rules', contractAssumed: assumed };
	}

	const result = await generateStructured({
		task: 'listing-paste',
		schema: pasteSchema,
		instructions: PASTE_INSTRUCTIONS,
		prompt: pastePrompt(withoutIdentityNumbers(text), swedishToday(now)),
		tier: 'small',
		timeoutMs: PASTE_TIMEOUT_MS,
		maxOutputTokens: 1_000,
		model: options.model
	});
	if (!result.ok) {
		const by = result.reason === 'failed' ? 'failed' : 'rules';
		return { values: rules, by, contractAssumed: assumed };
	}
	return {
		values: aiFormValues(result.output, rules, text),
		by: 'ai',
		contractAssumed: result.output.contract_type === null && assumed
	};
}
