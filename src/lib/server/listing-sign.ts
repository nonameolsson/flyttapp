import type { LanguageModel } from 'ai';
import { aiFormValues } from '#lib/listings/paste-ai.ts';
import { PASTE_MAX_LENGTH, pasteFormValues, worthReading } from '#lib/listings/paste.ts';
import { withoutIdentityNumbers } from '#lib/listings/reply.ts';
import {
	isJpeg,
	SIGN_INSTRUCTIONS,
	SIGN_PHOTO_MAX_BYTES,
	signPrompt,
	signSchema,
	type SignProblem
} from '#lib/listings/sign.ts';
import { generateStructured } from './ai.ts';
import { swedishToday } from './describe-wishes.ts';

/** Reading a photo and writing its text down takes longer than reading a pasted text. */
export const SIGN_TIMEOUT_MS = 25_000;

export type SignReading =
	| {
			ok: true;
			/** The text on the note, without identity numbers. */
			text: string;
			values: Record<string, string>;
	  }
	| { ok: false; problem: SignProblem };

/**
 * Reads a photo of a rental note into the manual entry form's values (issue
 * #195, spec 5). Only the photo and today's date are sent to the model, and
 * the photo is not stored (spec 10). There are no rules to fall back on for a
 * photo, so a failed call leaves the form to the member.
 */
export async function readSignPhoto(options: {
	photo: Uint8Array;
	/** The household's search area names. */
	areas: string[];
	now?: Date;
	/** For tests: a mock model instead of the configured one. */
	model?: LanguageModel;
}): Promise<SignReading> {
	const { photo } = options;
	if (!isJpeg(photo) || photo.byteLength > SIGN_PHOTO_MAX_BYTES) {
		return { ok: false, problem: 'invalid' };
	}
	const now = options.now ?? new Date();
	const result = await generateStructured({
		task: 'listing-sign',
		schema: signSchema,
		instructions: SIGN_INSTRUCTIONS,
		prompt: signPrompt(photo, swedishToday(now)),
		tier: 'small',
		timeoutMs: SIGN_TIMEOUT_MS,
		maxOutputTokens: 3_000,
		model: options.model
	});
	if (!result.ok) return { ok: false, problem: 'failed' };

	const { found, ...answer } = result.output;
	if (found !== 'one') return { ok: false, problem: found };
	const text = withoutIdentityNumbers(answer.text).trim().slice(0, PASTE_MAX_LENGTH);
	if (!worthReading(text)) return { ok: false, problem: 'unreadable' };
	return {
		ok: true,
		text,
		values: aiFormValues(answer, pasteFormValues(text, null, now, options.areas), text)
	};
}
