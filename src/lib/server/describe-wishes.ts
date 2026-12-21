import { fail, type ActionFailure } from '@sveltejs/kit';
import type { LanguageModel } from 'ai';
import { formText } from '#lib/form.ts';
import {
	cleanDescription,
	describedSchema,
	DESCRIBE_INSTRUCTIONS,
	describePrompt,
	fillsAnything,
	normalizeDescribed,
	type DescribedWishes
} from '#lib/wishes/describe.ts';
import { aiEnabled, aiSwitchedOn, generateStructured } from './ai.ts';

/**
 * Wishes from a description (issue #158): one call to the small model, from
 * the member's own text and today's date only (spec 10). Nothing is saved
 * here; the page shows the proposal and the member saves it with the form.
 */

export type DescribeError = 'empty' | 'too_long' | 'unavailable' | 'failed' | 'nothing';

/** Whether the description field is shown: a key is set and admins have not switched AI off. */
export async function describeAvailable(locals: App.Locals): Promise<boolean> {
	return aiEnabled() && (await aiSwitchedOn(locals.supabase));
}

/** Today in Sweden, for "from March" and "as soon as possible". */
export function swedishToday(now = new Date()): string {
	return now.toLocaleDateString('sv-SE', { timeZone: 'Europe/Stockholm' });
}

export async function describeWishes(
	raw: string,
	saved: Parameters<typeof normalizeDescribed>[1],
	options: { today?: string; model?: LanguageModel } = {}
): Promise<{ ok: true; described: DescribedWishes } | { ok: false; error: DescribeError }> {
	const cleaned = cleanDescription(raw);
	if (!cleaned.ok) return { ok: false, error: cleaned.reason };

	const result = await generateStructured({
		task: 'describe-wishes',
		schema: describedSchema,
		instructions: DESCRIBE_INSTRUCTIONS,
		prompt: describePrompt(cleaned.text, options.today ?? swedishToday()),
		tier: 'small',
		maxOutputTokens: 1_000,
		model: options.model
	});
	if (!result.ok)
		return { ok: false, error: result.reason === 'unavailable' ? 'unavailable' : 'failed' };

	const described = normalizeDescribed(result.output, saved);
	if (!fillsAnything(described) && described.unused.length === 0) {
		return { ok: false, error: 'nothing' };
	}
	return { ok: true, described };
}

/**
 * The `describe` form action both the wizard's wishes step and Sökning >
 * Önskemål use: reads `description`, answers `{ described }` or a failure
 * with `describeError`.
 */
export async function describeAction(
	locals: App.Locals,
	form: FormData
): Promise<
	| { described: DescribedWishes }
	| ActionFailure<{ describeError: DescribeError; description: string }>
> {
	const description = formText(form, 'description');
	if (!(await describeAvailable(locals))) {
		return fail(503, { describeError: 'unavailable' as const, description });
	}
	const { data: saved } = await locals.supabase
		.from('user_preferences')
		.select('rent_min, rent_max, rooms_min, rooms_max')
		.eq('user_id', locals.user!.id)
		.single();
	if (!saved) return fail(500, { describeError: 'failed' as const, description });

	const result = await describeWishes(description, saved);
	if (!result.ok) {
		const status = result.error === 'failed' || result.error === 'unavailable' ? 503 : 400;
		return fail(status, { describeError: result.error, description });
	}
	return { described: result.described };
}
