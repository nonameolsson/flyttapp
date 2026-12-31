import { fail, redirect } from '@sveltejs/kit';
import { formText } from '#lib/form.ts';
import { setLocaleCookie } from '#lib/server/locale.ts';
import { rememberVisitorWishes, visitorWishes } from '#lib/server/visitor-wishes.ts';
import { parseTownId } from '#lib/towns.ts';
import { parseVisitorForm, visitorRooms } from '#lib/visitor.ts';
import type { Actions, PageServerLoad } from './$types';

/** The public page (spec 7.22). A signed-in member has the app. */
export const load: PageServerLoad = ({ locals, cookies, url }) => {
	if (locals.user) redirect(303, '/');
	return { wishes: visitorWishes(cookies), origin: url.origin };
};

export const actions: Actions = {
	/** The sentence: keeps the answers for the setup wizard and goes on to signing up. */
	start: async ({ request, cookies }) => {
		const form = await request.formData();
		const parsed = parseVisitorForm(form);
		if (!parsed.ok) {
			return fail(400, {
				town: formText(form, 'name'),
				townId: parseTownId(form.get('town_id')),
				roomsMin: visitorRooms(formText(form, 'rooms_min')),
				rent: formText(form, 'rent_max')
			});
		}
		rememberVisitorWishes(cookies, parsed.value);
		redirect(303, '/signup');
	},

	language: async ({ request, cookies }) => {
		setLocaleCookie(cookies, formText(await request.formData(), 'language') === 'en' ? 'en' : 'sv');
		redirect(303, '/welcome');
	}
};
