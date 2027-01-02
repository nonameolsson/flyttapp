import { error, redirect } from '@sveltejs/kit';
import { resolve } from '$app/paths';
import { linkState } from '#lib/finance/finance.ts';
import { lastDayOf } from '#lib/invite.ts';
import { keptUntilDay, sending } from '#lib/memories.ts';
import { getLocale } from '#lib/paraglide/runtime.js';
import { todayIn } from '#lib/queues.ts';
import { MOVE_PHOTO_COLUMNS } from '#lib/server/move-photos.ts';
import type { PageServerLoad } from './$types';

/** Photos of the move, from friends and the members' own (spec 7.19, issue #436). */
export const load: PageServerLoad = async ({ locals, params }) => {
	const [listing, plan, members, preferences] = await Promise.all([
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
		locals.supabase.from('profile').select('id, email, display_name'),
		locals.supabase
			.from('user_preferences')
			.select('time_zone')
			.eq('user_id', locals.user!.id)
			.maybeSingle()
	]);
	// An invalid id is not a server error.
	if (listing.error?.code === '22P02') error(404, 'Not found');
	if (listing.error || plan.error) error(500, 'The photos could not be loaded');
	if (!listing.data) error(404, 'Not found');
	if (!plan.data) redirect(303, resolve('/(app)/listings/[id]/move', { id: params.id }));

	const { id: planId, move_in_on: moveOn } = plan.data;
	const [photos, parts, links, invite, recap] = await Promise.all([
		locals.supabase
			.from('move_photo')
			.select(MOVE_PHOTO_COLUMNS)
			.eq('plan_id', planId)
			.not('uploaded_at', 'is', null),
		locals.supabase.from('move_part').select('day').eq('plan_id', planId),
		locals.supabase
			.from('helper_link')
			.select('id, label, language, expires_at, revoked_at')
			.eq('plan_id', planId),
		locals.supabase.from('move_invite').select('photos').eq('plan_id', planId).maybeSingle(),
		locals.supabase
			.from('move_recap')
			.select('expires_at, photo_ids')
			.eq('plan_id', planId)
			.maybeSingle()
	]);
	if (photos.error || parts.error || links.error || invite.error || recap.error)
		error(500, 'The photos could not be loaded');

	// As the database counts the days of a move.
	const today = todayIn('Europe/Stockholm');
	const last = lastDayOf(moveOn, parts.data);
	return {
		listing: listing.data,
		language: getLocale(),
		userId: locals.user!.id,
		timeZone: preferences.data?.time_zone ?? 'Europe/Stockholm',
		members: Object.fromEntries((members.data ?? []).map((p) => [p.id, p.display_name || p.email])),
		photos: photos.data,
		/** Which link a friend's photo came through, when there are more than one. */
		links: Object.fromEntries(
			links.data.map(({ id, label, language }) => [id, { label, language }])
		),
		sending: sending({
			on: invite.data?.photos ?? true,
			first: [moveOn, ...parts.data.map(({ day }) => day)].sort()[0],
			last,
			links: links.data
				.filter((link) => linkState(link) === 'active')
				.map((link) => todayIn('Europe/Stockholm', new Date(link.expires_at))),
			today
		}),
		keptUntil: keptUntilDay(last),
		/** The page that is shared, by the last day its link works. */
		recap: recap.data && {
			until: todayIn('Europe/Stockholm', new Date(recap.data.expires_at)),
			active: new Date(recap.data.expires_at) > new Date(),
			photos: recap.data.photo_ids
		},
		moved: today > last
	};
};
