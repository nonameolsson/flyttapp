import type { LanguageModel } from 'ai';
import {
	cleanImpression,
	impressionInstructions,
	impressionPrompt,
	impressionSchema,
	normalizeImpression,
	type ReadImpression
} from '#lib/listings/impression.ts';
import { generateStructured } from '#lib/server/ai.ts';

export type ImpressionError = 'empty' | 'too_long' | 'unavailable' | 'failed' | 'nothing';

/**
 * Tidies what a member said after a viewing (issue #196): one call to the
 * small model, from their text only (spec 10). Nothing is saved; the page
 * shows the note and the values, and the member saves what is right.
 */
export async function readImpression(
	raw: string,
	options: { model?: LanguageModel } = {}
): Promise<{ ok: true; impression: ReadImpression } | { ok: false; error: ImpressionError }> {
	const cleaned = cleanImpression(raw);
	if (!cleaned.ok) return { ok: false, error: cleaned.reason };

	const result = await generateStructured({
		task: 'impression',
		schema: impressionSchema,
		instructions: impressionInstructions(),
		prompt: impressionPrompt(cleaned.text),
		tier: 'small',
		maxOutputTokens: 1_500,
		model: options.model
	});
	if (!result.ok)
		return { ok: false, error: result.reason === 'unavailable' ? 'unavailable' : 'failed' };
	const impression = normalizeImpression(result.output, cleaned.text);
	return impression ? { ok: true, impression } : { ok: false, error: 'nothing' };
}
