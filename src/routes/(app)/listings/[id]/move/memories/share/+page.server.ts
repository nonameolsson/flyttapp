import { error, fail, redirect } from '@sveltejs/kit';
import { resolve } from '$app/paths';
import { linkState } from '#lib/finance/finance.ts';
import { lastDayOf } from '#lib/invite.ts';
import { parseRecapForm, RECAP_DAYS } from '#lib/move-recap.ts';
import { getLocale } from '#lib/paraglide/runtime.js';
import { todayIn } from '#lib/queues.ts';
import type { Actions, PageServerLoad } from './$types';

/** The recap of the move: what is on it, and its link (spec 7.19, issue #436). */
export const load: PageServerLoad = async ({ locals, params, url }) => {
	const [listing, plan, preview] = await Promise.all([
		locals.supabase
			.from('listing')
			.select('id, title, address, type, area')
			.eq('id', params.id)
			.maybeSingle(),
		locals.supabase
			.from('move_plan')
			.select('id, move_in_on')
			.eq('listing_id', params.id)
			.maybeSingle(),
		locals.supabase.rpc('preview_move_recap', { p_listing_id: params.id })
	]);
	// An invalid id is not a server error.
	if (listing.error?.code === '22P02') error(404, 'Not found');
	if (listing.error || plan.error || preview.error) error(500, 'The page could not be loaded');
	if (!listing.data) error(404, 'Not found');
	if (!plan.data || !preview.data)
		redirect(303, resolve('/(app)/listings/[id]/move', { id: params.id }));

	const [recap, parts] = await Promise.all([
		locals.supabase
			.from('move_recap')
			.select(
				'token, language, greeting, photo_ids, cover_id, show_numbers, expires_at, views, viewed_at'
			)
			.eq('plan_id', plan.data.id)
			.maybeSingle(),
		locals.supabase.from('move_part').select('day').eq('plan_id', plan.data.id)
	]);
	if (recap.error || parts.error) error(500, 'The page could not be loaded');

	const { token, ...saved } = recap.data ?? {};
	return {
		listing: listing.data,
		userId: locals.user!.id,
		/** A thank-you is for when it is over. */
		moved: todayIn('Europe/Stockholm') > lastDayOf(plan.data.move_in_on, parts.data),
		language: getLocale(),
		days: RECAP_DAYS,
		...preview.data,
		recap: recap.data && {
			...(saved as Omit<typeof recap.data, 'token'>),
			url: new URL(`/memories/${token}`, url.origin).href,
			active: linkState({ expires_at: recap.data.expires_at, revoked_at: null }) === 'active',
			/** Two weeks before is soon enough to ask for more. */
			endsSoon: Date.parse(recap.data.expires_at) - Date.now() < 14 * 24 * 60 * 60 * 1000
		}
	};
};

export const actions: Actions = {
	save: async ({ request, locals, params }) => {
		const parsed = parseRecapForm(await request.formData());
		const { values } = parsed;
		if (!parsed.ok) return fail(400, { problem: parsed.problem, values });
		const { error: saveError } = await locals.supabase.rpc('save_move_recap', {
			p_listing_id: params.id,
			p_photo_ids: values.photos,
			p_cover_id: values.cover,
			p_greeting: values.greeting,
			p_language: values.language,
			p_show_numbers: values.numbers
		});
		if (saveError?.message === 'recap_empty')
			return fail(400, { problem: 'gone' as const, values });
		if (saveError?.message === 'invalid_recap')
			return fail(400, { problem: 'greeting' as const, values });
		if (saveError) {
			console.error('Saving the recap of a move failed', saveError.code, saveError.message);
			return fail(500, { problem: 'failed' as const, values });
		}
		return { saved: true };
	},

	extend: async ({ locals, params }) => {
		const { error: extendError } = await locals.supabase.rpc('extend_move_recap', {
			p_listing_id: params.id
		});
		if (!extendError) return { extended: true };
		console.error('Extending the recap of a move failed', extendError.code, extendError.message);
		return fail(500, { linkFailed: true });
	},

	off: async ({ locals, params }) => {
		const plan = await locals.supabase
			.from('move_plan')
			.select('id')
			.eq('listing_id', params.id)
			.maybeSingle();
		const { error: offError } = plan.data
			? await locals.supabase.from('move_recap').delete().eq('plan_id', plan.data.id)
			: plan;
		if (!offError) return { off: true };
		console.error('Turning off the recap of a move failed', offError.code, offError.message);
		return fail(500, { linkFailed: true });
	}
};
