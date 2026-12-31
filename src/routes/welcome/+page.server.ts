import { fail, redirect } from '@sveltejs/kit';
import { formText } from '#lib/form.ts';
import { setLocaleCookie } from '#lib/server/locale.ts';
import { visitorTown } from '#lib/server/visitor-towns.ts';
import { rememberVisitorWishes, visitorWishes } from '#lib/server/visitor-wishes.ts';
import { parseTownId } from '#lib/towns.ts';
import {
	isUntouched,
	parseVisitorForm,
	parseVisitorWeights,
	visitorRooms,
	type VisitorWishes
} from '#lib/visitor.ts';
import type { Actions, PageServerLoad } from './$types';

/** The public page (spec 7.22). A signed-in member has the app. */
export const load: PageServerLoad = async ({ locals, cookies, url }) => {
	if (locals.user) redirect(303, '/');
	const wishes = visitorWishes(cookies);
	// Coming back finds the town as picked, with what the app reads there.
	return { wishes, picked: wishes && (await visitorTown(wishes)), origin: url.origin };
};

/** The answers with the town linked, also when its name was typed and not picked. */
async function withTown(wishes: VisitorWishes): Promise<VisitorWishes> {
	if (wishes.townId !== null) return wishes;
	const town = await visitorTown(wishes);
	return town ? { ...wishes, town: town.name, townId: town.id } : wishes;
}

export const actions: Actions = {
	/** The sentence: keeps the answers for the setup wizard and goes on to signing up. */
	start: async ({ request, cookies }) => {
		const form = await request.formData();
		const parsed = parseVisitorForm(form);
		if (!parsed.ok) {
			const town = formText(form, 'name');
			const picked = await visitorTown({ town, townId: parseTownId(form.get('town_id')) });
			return fail(400, {
				town: picked?.name ?? town,
				picked,
				roomsMin: visitorRooms(formText(form, 'rooms_min')),
				rent: formText(form, 'rent_max'),
				weights: parseVisitorWeights(form)
			});
		}
		rememberVisitorWishes(cookies, await withTown(parsed.value));
		redirect(303, '/signup');
	},

	/** The other language, with the sentence as it stands. */
	language: async ({ request, cookies }) => {
		const form = await request.formData();
		setLocaleCookie(cookies, formText(form, 'language') === 'en' ? 'en' : 'sv');
		const parsed = parseVisitorForm(form);
		// A sentence nobody has filled in is not a search to remember.
		if (parsed.ok && (!isUntouched(parsed.value) || visitorWishes(cookies))) {
			rememberVisitorWishes(cookies, await withTown(parsed.value));
		}
		redirect(303, '/welcome');
	}
};
