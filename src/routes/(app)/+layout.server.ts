import { error, redirect } from '@sveltejs/kit';
import { getLocale } from '#lib/paraglide/runtime.js';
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

	const { data: household } = await locals.supabase
		.from('household')
		.select('*')
		.eq('id', profile.household_id)
		.single();
	if (!household) error(500, 'Household missing');

	return { profile, household };
};
