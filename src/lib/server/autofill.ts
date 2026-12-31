import type { LanguageModel } from 'ai';
import {
	fillForm,
	formSchema,
	MATCH_INSTRUCTIONS,
	matchPrompt,
	matchSchema,
	neverAnswered,
	readMatches,
	ruleFor,
	type DetailKey,
	type FormAnswers,
	type Question
} from '#lib/autofill/form.ts';
import type { AutofillData } from '#lib/supabase/database.types.ts';
import { generateStructured } from './ai.ts';

/** The member waits with the form open, so the model gets less time than elsewhere. */
const MATCH_TIMEOUT_MS = 12_000;

/** The questions in what the shortcut sent, or null when it is not a form's questions. */
export function readForm(raw: string): Question[] | null {
	try {
		const read = formSchema.safeParse(JSON.parse(raw));
		return read.success ? read.data.questions : null;
	} catch {
		return null;
	}
}

/**
 * The household's answers to a form (spec 7.20). The small model is asked only
 * about questions the rules do not know, and gets the questions alone (spec
 * 10). Without it, those questions are left for the member.
 */
export async function answerForm(
	questions: readonly Question[],
	data: AutofillData,
	options: { ai: boolean; model?: LanguageModel }
): Promise<FormAnswers> {
	const unknown = questions.filter((one) => !neverAnswered(one) && ruleFor(one) === null);
	let matched = new Map<number, DetailKey>();
	if (options.ai && unknown.length > 0) {
		const result = await generateStructured({
			task: 'autofill',
			schema: matchSchema,
			instructions: MATCH_INSTRUCTIONS,
			prompt: matchPrompt(unknown),
			tier: 'small',
			timeoutMs: MATCH_TIMEOUT_MS,
			model: options.model
		});
		if (result.ok) matched = readMatches(result.output, unknown);
	}
	return fillForm(questions, matched, data);
}
