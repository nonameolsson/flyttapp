import { Optimistic } from '#lib/optimistic/optimistic.svelte.ts';
import type { Opinion, OpinionInput } from '#lib/listings/opinions.ts';
import type { OpinionStage } from '#lib/supabase/database.types.ts';

/** Questions and answers about a home as they show at the tap (spec 7.3), by listing id. */
export const opinionChanges = new Optimistic<readonly Opinion[]>();

/** Changes one member's row at a stage, which may not be there yet. */
function change(
	of: { listingId: string; userId: string; stage: OpinionStage },
	fields: Partial<Opinion>
): (opinions: readonly Opinion[]) => readonly Opinion[] {
	return (opinions) => {
		const isIt = (o: Opinion) => o.user_id === of.userId && o.stage === of.stage;
		const row: Opinion = opinions.find(isIt) ?? {
			listing_id: of.listingId,
			user_id: of.userId,
			stage: of.stage,
			answer: null,
			words: null,
			answered_at: null,
			asked_by: null,
			asked_at: null
		};
		return [...opinions.filter((o) => !isIt(o)), { ...row, ...fields }];
	};
}

export const askOther = (listingId: string, other: string, me: string, stage: OpinionStage) =>
	change({ listingId, userId: other, stage }, { asked_by: me, asked_at: new Date().toISOString() });

export const takeQuestionBack = (listingId: string, other: string, stage: OpinionStage) =>
	change({ listingId, userId: other, stage }, { asked_by: null, asked_at: null });

export const giveOpinion = (
	listingId: string,
	me: string,
	{ stage, answer, words }: OpinionInput
) =>
	change(
		{ listingId, userId: me, stage },
		{ answer, words, answered_at: new Date().toISOString() }
	);
