import { formText } from '#lib/form.ts';
import { hasPersonnummer } from '#lib/finance/finance.ts';
import { m } from '#lib/paraglide/messages.js';
import type {
	Language,
	ListingOpinionRow,
	ListingStatusName,
	OpinionAnswer,
	OpinionStage
} from '#lib/supabase/database.types.ts';

/**
 * Asking the other member what they think of a home (spec 7.3): what is asked
 * at which stage, the form and the wording. Pure, so it can be tested. An
 * answer never changes a status, hides a home or moves the score.
 */

export const OPINION_STAGES = ['see', 'go_on', 'offer'] as const satisfies OpinionStage[];
export const OPINION_ANSWERS = ['yes', 'unsure', 'no'] as const satisfies OpinionAnswer[];
export const MAX_OPINION_WORDS = 200;

/** A question that has gone unanswered this long can be asked again. */
const ASK_AGAIN_MS = 24 * 60 * 60 * 1000;

export type Opinion = Omit<ListingOpinionRow, 'household_id' | 'noticed_at'>;

type Change = {
	status: ListingStatusName;
	viewing_at: string | null;
	changed_at: string;
};

/** A viewing that took place: its time came while the home was still booked for it. */
function hasBeenSeen(history: readonly Change[], now: Date): boolean {
	const inOrder = [...history].sort((a, b) => a.changed_at.localeCompare(b.changed_at));
	return inOrder.some(({ status, viewing_at }, i) => {
		if (status !== 'viewing_booked' || !viewing_at) return false;
		const until = inOrder[i + 1] ? Date.parse(inOrder[i + 1].changed_at) : now.getTime();
		return Date.parse(viewing_at) < until;
	});
}

/** What there is to ask about a home now; null once it is signed or came to nothing. */
export function opinionStage(
	history: readonly Change[],
	rated: boolean,
	now: Date
): OpinionStage | null {
	const latest = history.reduce<Change | null>(
		(last, change) => (last && last.changed_at >= change.changed_at ? last : change),
		null
	);
	switch (latest?.status) {
		case 'signed':
		case 'rejected':
		case 'declined':
			return null;
		case 'offered':
			return 'offer';
		default:
			return rated || hasBeenSeen(history, now) ? 'go_on' : 'see';
	}
}

/** Whether the member has been asked and has not answered since. */
export function isOpenQuestion({
	asked_by,
	asked_at,
	answered_at
}: Pick<Opinion, 'asked_by' | 'asked_at' | 'answered_at'>): boolean {
	return (
		asked_by !== null &&
		asked_at !== null &&
		(answered_at === null || Date.parse(answered_at) < Date.parse(asked_at))
	);
}

export type Standing = {
	/** The member's own opinion, and whether it is asked for. */
	mine: Opinion | null;
	asked: boolean;
	other: Opinion | null;
	/** The member has asked, and waits for the answer. */
	waiting: boolean;
	/** They have waited long enough to ask once more. */
	askAgain: boolean;
};

/** Where the two stand at a stage. */
export function standingAt(
	opinions: readonly Opinion[],
	stage: OpinionStage,
	me: string,
	now: Date
): Standing {
	const mine = opinions.find((o) => o.stage === stage && o.user_id === me) ?? null;
	const other = opinions.find((o) => o.stage === stage && o.user_id !== me) ?? null;
	const waiting = other !== null && isOpenQuestion(other);
	return {
		mine,
		asked: mine !== null && isOpenQuestion(mine),
		other,
		waiting,
		askAgain: waiting && now.getTime() - Date.parse(other.asked_at!) >= ASK_AGAIN_MS
	};
}

export function questionText(stage: OpinionStage, language?: Language): string {
	const locale = language && { locale: language };
	return {
		see: m.opinion_question_see,
		go_on: m.opinion_question_go_on,
		offer: m.opinion_question_offer
	}[stage]({}, locale);
}

/** What a button says. */
export function answerText(stage: OpinionStage, answer: OpinionAnswer): string {
	if (answer === 'unsure') return m.opinion_answer_unsure();
	if (stage === 'see')
		return answer === 'yes' ? m.opinion_answer_see_yes() : m.opinion_answer_see_no();
	return answer === 'yes' ? m.opinion_answer_yes() : m.opinion_answer_no();
}

/** An answer as a sentence, about the other member by name, or about the reader. */
export function opinionText(
	stage: OpinionStage,
	answer: OpinionAnswer,
	name: string | null,
	language?: Language
): string {
	const locale = language && { locale: language };
	if (name === null) {
		if (answer === 'unsure') return m.opinion_you_unsure({}, locale);
		if (answer === 'no') return m.opinion_you_no({}, locale);
		return { see: m.opinion_you_see, go_on: m.opinion_you_go_on, offer: m.opinion_you_offer }[
			stage
		]({}, locale);
	}
	if (answer === 'unsure') return m.opinion_other_unsure({ name }, locale);
	if (answer === 'no') return m.opinion_other_no({ name }, locale);
	return { see: m.opinion_other_see, go_on: m.opinion_other_go_on, offer: m.opinion_other_offer }[
		stage
	]({ name }, locale);
}

/**
 * "You want to see it · Sam is not sure". Empty until one of them has said
 * something or the reader has asked. Whoever saved the home wants to see it until they
 * say something else.
 */
export function standingText(
	{ mine, other, waiting }: Standing,
	stage: OpinionStage,
	{ me, name, savedBy }: { me: string; name: string; savedBy: string | null }
): string {
	if (!mine?.answer && !other?.answer && !waiting) return '';
	const assumed = (own: boolean): OpinionAnswer | null =>
		stage === 'see' && savedBy !== null && (savedBy === me) === own ? 'yes' : null;
	const my = mine?.answer ?? assumed(true);
	// Asked and silent, what saving the home says is not an answer.
	const their = other?.answer ?? (waiting ? null : assumed(false));
	return [
		my && opinionText(stage, my, null),
		their && opinionText(stage, their, name),
		waiting && m.opinion_waiting({ name })
	]
		.filter(Boolean)
		.join(' · ');
}

export function parseStage(form: FormData): OpinionStage | null {
	const stage = formText(form, 'stage');
	return OPINION_STAGES.find((known) => known === stage) ?? null;
}

export type OpinionInput = { stage: OpinionStage; answer: OpinionAnswer; words: string | null };

export function parseOpinionForm(form: FormData): OpinionInput | null {
	const stage = parseStage(form);
	const given = formText(form, 'answer');
	const answer = OPINION_ANSWERS.find((known) => known === given);
	const words = formText(form, 'words').trim();
	if (!stage || !answer || [...words].length > MAX_OPINION_WORDS || hasPersonnummer(words))
		return null;
	return { stage, answer, words: words || null };
}
