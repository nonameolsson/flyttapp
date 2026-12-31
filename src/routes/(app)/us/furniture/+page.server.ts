import { error, fail } from '@sveltejs/kit';
import { formText } from '#lib/form.ts';
import { alikeNames, parseCount, parseFurnitureForm } from '#lib/furniture.ts';
import { listingName } from '#lib/listings/labels.ts';
import type { Actions, PageServerLoad } from './$types';

/**
 * The household's furniture (spec 7.21), saved once and tried in every home. Row-level security
 * limits every query to the household. `home` and `plan` are the drawing that the member came
 * from, which the page leads back to.
 */
export const load: PageServerLoad = async ({ locals, url }) => {
	const from = url.searchParams.get('home');
	const [furniture, home] = await Promise.all([
		locals.supabase
			.from('furniture')
			.select('id, name, width_cm, depth_cm, height_cm, in_parts, coming')
			.order('created_at')
			// Several alike are added at the same moment.
			.order('name')
			.order('id'),
		from
			? locals.supabase
					.from('listing')
					.select('id, title, address, type')
					.eq('id', from)
					.maybeSingle()
			: null
	]);
	if (furniture.error) {
		console.error('Loading furniture failed', furniture.error.message);
		error(500, 'The furniture could not be loaded');
	}
	// Only a way back: the page works without it.
	const back = home?.data ?? null;
	return {
		furniture: furniture.data,
		home: back && {
			id: back.id,
			name: listingName(back),
			plan: Math.max(1, Math.trunc(Number(url.searchParams.get('plan')) || 1))
		}
	};
};

function typedValues(form: FormData) {
	return {
		name: formText(form, 'name'),
		width: formText(form, 'width'),
		depth: formText(form, 'depth'),
		height: formText(form, 'height'),
		inParts: form.get('in_parts') !== null,
		count: formText(form, 'count')
	};
}

export const actions: Actions = {
	add: async ({ request, locals }) => {
		const form = await request.formData();
		const parsed = parseFurnitureForm(form);
		const count = parseCount(formText(form, 'count'));
		if (!parsed.ok || !count) {
			const errors = { ...(!parsed.ok && parsed.errors), ...(!count && { count: true as const }) };
			return fail(400, { id: 'new', errors, values: typedValues(form) });
		}
		const { data, error: saveError } = await locals.supabase
			.from('furniture')
			.insert(alikeNames(parsed.value.name, count).map((name) => ({ ...parsed.value, name })))
			.select('id');
		if (saveError) {
			const full = saveError.message === 'too_much_furniture';
			if (!full) console.error('Adding furniture failed', saveError.code, saveError.message);
			return fail(full ? 400 : 500, {
				id: 'new',
				saveError: full ? ('full' as const) : ('failed' as const),
				values: typedValues(form)
			});
		}
		return { added: { ids: data.map(({ id }) => id), name: parsed.value.name } };
	},

	save: async ({ request, locals }) => {
		const form = await request.formData();
		const id = formText(form, 'id');
		const parsed = parseFurnitureForm(form);
		if (!parsed.ok) return fail(400, { id, errors: parsed.errors, values: typedValues(form) });
		const { data, error: saveError } = await locals.supabase
			.from('furniture')
			.update(parsed.value)
			.eq('id', id)
			.select('id');
		if (saveError || data.length === 0) {
			if (saveError) console.error('Changing furniture failed', saveError.code, saveError.message);
			return fail(saveError ? 500 : 404, {
				id,
				saveError: 'failed' as const,
				values: typedValues(form)
			});
		}
		return { saved: id };
	},

	/** Whether a piece comes along to the new home; one that does not is left out of the estimate. */
	coming: async ({ request, locals }) => {
		const form = await request.formData();
		const id = formText(form, 'id');
		const coming = formText(form, 'coming') === 'yes';
		const { data, error: saveError } = await locals.supabase
			.from('furniture')
			.update({ coming })
			.eq('id', id)
			.select('id');
		if (saveError || data.length === 0) {
			if (saveError) console.error('Changing furniture failed', saveError.code, saveError.message);
			// No row was changed: the other member has removed the piece.
			return saveError
				? fail(500, { id, actionError: 'coming' as const })
				: fail(404, { id, actionError: 'gone' as const });
		}
		return { id, comingSaved: coming };
	},

	/** Gone from every home's plan too. */
	remove: async ({ request, locals }) => {
		const id = formText(await request.formData(), 'id');
		const { error: removeError } = await locals.supabase.from('furniture').delete().eq('id', id);
		if (removeError) {
			console.error('Removing furniture failed', removeError.code, removeError.message);
			return fail(500, { id, actionError: 'remove' as const });
		}
		return { removed: true };
	}
};
