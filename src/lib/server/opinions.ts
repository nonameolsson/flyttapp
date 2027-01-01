import { fail, type RequestEvent } from '@sveltejs/kit';
import { parseOpinionForm, parseStage } from '#lib/listings/opinions.ts';
import { tellOtherMember } from '#lib/server/status-notices.ts';

type Event = RequestEvent<{ id: string }>;

/**
 * The form actions behind "Ask <name>" on a home's page (spec 7.3): the
 * question, taking it back, and the member's own answer. The database keeps
 * each to the household and says who did it.
 */
export const opinionActions = {
	ask: async ({ request, locals, params, url }: Event) => {
		const stage = parseStage(await request.formData());
		if (!stage) return fail(400, { opinionError: true });
		const { error } = await locals.supabase.rpc('ask_opinion', {
			p_listing: params.id,
			p_stage: stage
		});
		if (error) {
			console.error('Asking about a home failed', error.code, error.message);
			return fail(500, { opinionError: true });
		}
		tellOtherMember(url.origin, params.id);
		return { opinionSaved: true };
	},

	takeBack: async ({ request, locals, params }: Event) => {
		const stage = parseStage(await request.formData());
		if (!stage) return fail(400, { opinionError: true });
		const { error } = await locals.supabase.rpc('take_back_question', {
			p_listing: params.id,
			p_stage: stage
		});
		if (error) {
			console.error('Taking a question back failed', error.code, error.message);
			return fail(500, { opinionError: true });
		}
		return { opinionSaved: true };
	},

	opinion: async ({ request, locals, params, url }: Event) => {
		const given = parseOpinionForm(await request.formData());
		if (!given) return fail(400, { opinionError: true });
		const { error } = await locals.supabase.rpc('give_opinion', {
			p_listing: params.id,
			p_stage: given.stage,
			p_answer: given.answer,
			p_words: given.words
		});
		if (error) {
			console.error('Saving an opinion failed', error.code, error.message);
			return fail(500, { opinionError: true });
		}
		tellOtherMember(url.origin, params.id);
		return { opinionSaved: true };
	}
};
