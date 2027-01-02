import { error, fail, redirect } from '@sveltejs/kit';
import { resolve } from '$app/paths';
import { changedSettings, INVITE_DEFAULTS, lastDayOf, parseInviteSettings } from '#lib/invite.ts';
import { todayIn } from '#lib/queues.ts';
import type { Actions, PageServerLoad } from './$types';

/** What friends see of the invite, and when (spec 7.19, issue #453). */
export const load: PageServerLoad = async ({ locals, params }) => {
	const today = todayIn('Europe/Stockholm');
	const [listing, plan] = await Promise.all([
		locals.supabase
			.from('listing')
			.select('id, title, address, type, area')
			.eq('id', params.id)
			.maybeSingle(),
		locals.supabase
			.from('move_plan')
			.select('id, move_in_on, move_part (kind, name, day, starts_at, street)')
			.eq('listing_id', params.id)
			.maybeSingle()
	]);
	// An invalid id is not a server error.
	if (listing.error?.code === '22P02') error(404, 'Not found');
	if (listing.error || plan.error) error(500, 'The settings could not be loaded');
	if (!listing.data) error(404, 'Not found');
	if (!plan.data) redirect(303, resolve('/(app)/listings/[id]/move', { id: params.id }));

	const parts = plan.data.move_part;
	const look = (p_on: string, p_coming: boolean) =>
		locals.supabase.rpc('preview_move_invite', { p_listing_id: params.id, p_on, p_coming });
	const [invite, now, later] = await Promise.all([
		locals.supabase
			.from('move_invite')
			.select(
				'open, opened_at, show_times, show_addresses, addresses_to, show_names, keep_days, photos'
			)
			.eq('plan_id', plan.data.id)
			.maybeSingle(),
		look(today, false),
		// Everything that will show has, once the last part has come.
		look(lastDayOf(plan.data.move_in_on, parts), true)
	]);
	if (invite.error) error(500, 'The settings could not be loaded');
	if (now.error || later.error) error(500, 'The preview could not be loaded');
	return {
		listing: listing.data,
		today,
		open: invite.data?.open ?? false,
		/** Who said yes then still sees their own parts. */
		beenOpen: Boolean(invite.data?.opened_at),
		lastDay: lastDayOf(plan.data.move_in_on, parts),
		settings: invite.data ?? INVITE_DEFAULTS,
		parts,
		hasStreet: parts.some(({ street }) => street !== null),
		now: now.data,
		later: later.data
	};
};

export const actions: Actions = {
	default: async ({ request, locals, params }) => {
		const form = await request.formData();
		const { data: now, error: readError } = await locals.supabase
			.from('move_invite')
			.select(
				'show_times, show_addresses, addresses_to, show_names, keep_days, photos, move_plan!inner (listing_id)'
			)
			.eq('move_plan.listing_id', params.id)
			.maybeSingle();
		if (readError) {
			console.error('Reading what an invite shows failed', readError.code);
			return fail(500, { failed: true });
		}
		const settings = changedSettings(
			parseInviteSettings(form),
			parseInviteSettings(form, 'was_'),
			now ?? INVITE_DEFAULTS
		);
		const { error: saveError } = await locals.supabase.rpc('set_move_invite', {
			p_listing_id: params.id,
			p_times: settings.show_times,
			p_addresses: settings.show_addresses,
			p_addresses_to: settings.addresses_to,
			p_names: settings.show_names,
			p_keep_days: settings.keep_days,
			p_photos: settings.photos
		});
		if (saveError) {
			console.error('Saving what an invite shows failed', saveError.code);
			return fail(500, { failed: true });
		}
		return { saved: true };
	}
};
