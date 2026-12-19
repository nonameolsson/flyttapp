import { error, redirect } from '@sveltejs/kit';
import { areaFromRow } from '#lib/area.ts';
import { getLocale } from '#lib/paraglide/runtime.js';
import { isAdmin } from '#lib/server/admin.ts';
import { setLocaleCookie } from '#lib/server/locale.ts';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = async ({ locals, cookies, url }) => {
	if (!locals.user) redirect(303, '/login');

	const { data: profile } = await locals.supabase
		.from('profile')
		.select('*')
		.eq('id', locals.user.id)
		.single();
	if (!profile) error(500, 'Profile missing');

	// The language is a per-user setting; follow it on every device.
	if (profile.language !== getLocale()) {
		setLocaleCookie(cookies, profile.language);
		redirect(307, `${url.pathname}${url.search}`);
	}

	if (!profile.household_id) redirect(303, '/onboarding');

	const [
		{ data: household },
		{ data: areaRows, error: areasError },
		admin,
		{ data: landlordRows }
	] = await Promise.all([
		locals.supabase.from('household').select('*').eq('id', profile.household_id).single(),
		// The household's search areas (spec 7.10), used for scoring on every page.
		locals.supabase
			.from('search_area')
			.select('id, name, center_lat, center_lng, qasa_area, landlords')
			.order('created_at'),
		isAdmin(locals.supabase),
		// Landlord names, so listings from a landlord's vacancy page show its name.
		locals.supabase.from('landlord').select('id, name')
	]);
	if (!household) error(500, 'Household missing');
	if (areasError) error(500, 'Search areas could not be loaded');

	return {
		profile,
		household,
		areas: areaRows.map(areaFromRow),
		isAdmin: admin,
		landlordNames: landlordRows ?? []
	};
};
