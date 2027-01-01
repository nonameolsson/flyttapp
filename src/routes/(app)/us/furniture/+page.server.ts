import { error, fail } from '@sveltejs/kit';
import { formText } from '#lib/form.ts';
import { alikeNames, parseCount, parseFurnitureForm } from '#lib/furniture.ts';
import { isGone, parseChoice, toGoThrough } from '#lib/furniture-choice.ts';
import { floorPlansOf } from '#lib/listings/floor-plans.ts';
import { listingName } from '#lib/listings/labels.ts';
import { loadCurrentMove } from '#lib/server/move-plan.ts';
import type { Actions, PageServerLoad } from './$types';

const byName = new Intl.Collator('sv', { numeric: true });

/**
 * The household's furniture (spec 7.21), saved once and tried in every home. Row-level security
 * limits every query to the household. `home` and `plan` are the drawing that the member came
 * from, which the page leads back to.
 */
export const load: PageServerLoad = async ({ locals, url }) => {
	const from = url.searchParams.get('home');
	const [furniture, home, current] = await Promise.all([
		locals.supabase
			.from('furniture')
			.select('id, name, width_cm, depth_cm, height_cm, in_parts, coming, choice, created_at')
			.order('created_at')
			.order('id'),
		from
			? locals.supabase
					.from('listing')
					.select('id, title, address, type')
					.eq('id', from)
					.maybeSingle()
			: null,
		loadCurrentMove(locals.supabase, locals.user!.id)
	]);
	// Several alike are added at the same moment: 2 before 10.
	furniture.data?.sort(
		(a, b) => a.created_at.localeCompare(b.created_at) || byName.compare(a.name, b.name)
	);
	if (furniture.error) {
		console.error('Loading furniture failed', furniture.error.message);
		error(500, 'The furniture could not be loaded');
	}
	// Only a way back: the page works without it.
	const back = home?.data ?? null;
	const move = current?.move ?? null;
	const [places, sources, items] = move
		? await Promise.all([
				locals.supabase.from('furniture_place').select('furniture_id').eq('listing_id', move.id),
				locals.supabase
					.from('listing_source')
					.select('floor_plans:raw_payload->floorPlans')
					.eq('listing_id', move.id),
				locals.supabase
					.from('move_item')
					.select('furniture_id, list, done_at, price, sold_for, link, note, assignee_id')
					.not('furniture_id', 'is', null)
			])
		: [];
	// Each only takes its own line with it.
	for (const failed of [places?.error, sources?.error, items?.error])
		if (failed) console.error('Loading furniture for the move failed', failed.code, failed.message);
	const placed = new Set((places?.data ?? []).map(({ furniture_id }) => furniture_id));
	const going = (items?.data ?? []).filter(({ list }) => list === 'part');
	const rows = new Map((items?.data ?? []).map((item) => [item.furniture_id, item]));
	const hasPlan = Boolean(move?.plan) && Boolean(items?.data);
	return {
		furniture: toGoThrough(furniture.data, placed),
		/** The move there is something to decide for, or null. */
		move: move && {
			id: move.id,
			hasPlan: move.plan !== null,
			/** The pieces on its drawing; null without one, when it says nothing that they are not. */
			placed:
				places?.data && sources?.data && floorPlansOf(move.id, sources.data).length > 0
					? [...placed]
					: null,
			/** Sold, given away or thrown out already. */
			gone: furniture.data.flatMap(({ id, choice }) =>
				isGone(choice, rows.get(id), hasPlan) ? [id] : []
			),
			/** Something is written about it on the list, which another choice would remove. */
			written: going.flatMap(({ furniture_id, done_at, ...item }) =>
				done_at || Object.entries(item).some(([field, value]) => field !== 'list' && value !== null)
					? [furniture_id]
					: []
			)
		},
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
		wanted: form.get('wanted') !== null,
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
			.insert(
				alikeNames(parsed.value.name, count).map((name) => ({
					...parsed.value,
					name,
					...(form.get('wanted') !== null && { choice: 'buy' as const })
				}))
			)
			.select('id');
		if (saveError) {
			const full = saveError.message === 'too_much_furniture';
			const listFull = saveError.message.includes('too_many_items');
			if (!full && !listFull)
				console.error('Adding furniture failed', saveError.code, saveError.message);
			return fail(full || listFull ? 400 : 500, {
				id: 'new',
				saveError: full
					? ('full' as const)
					: listFull
						? ('listFull' as const)
						: ('failed' as const),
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
		const wanted = form.get('wanted') !== null;
		const { data, error: saveError } = await locals.supabase
			.from('furniture')
			.update({ ...parsed.value, ...(wanted && { choice: 'buy' as const }) })
			.eq('id', id)
			.select('id, choice');
		if (saveError || data.length === 0) {
			const listFull = saveError?.message.includes('too_many_items');
			if (saveError && !listFull)
				console.error('Changing furniture failed', saveError.code, saveError.message);
			return fail(listFull ? 400 : saveError ? 500 : 404, {
				id,
				saveError: listFull ? ('listFull' as const) : ('failed' as const),
				values: typedValues(form)
			});
		}
		// No longer to be bought: they have it.
		if (!wanted && data[0].choice === 'buy') {
			const { error: boughtError } = await locals.supabase
				.from('furniture')
				.update({ choice: 'bring' })
				.eq('id', id)
				.eq('choice', 'buy');
			if (boughtError) {
				console.error('Changing furniture failed', boughtError.code, boughtError.message);
				return fail(500, { id, saveError: 'failed' as const, values: typedValues(form) });
			}
		}
		return { saved: id };
	},

	/**
	 * What becomes of a piece, or of several at once (issue #358). The database puts
	 * what goes, and what is to be bought, on the shared lists. With `undecided`, a
	 * piece that the other member has decided about meanwhile is left as it is.
	 */
	choose: async ({ request, locals }) => {
		const form = await request.formData();
		const ids = form.getAll('id').filter((id) => typeof id === 'string');
		const choice = parseChoice(formText(form, 'choice'));
		if (choice === undefined || ids.length === 0) return fail(400, {});
		const change = locals.supabase.from('furniture').update({ choice }).in('id', ids);
		const { data, error: saveError } = await (
			form.get('undecided') === null ? change : change.is('choice', null)
		).select('id');
		if (saveError) {
			const full = saveError.message.includes('too_many_items');
			if (!full) console.error('Choosing furniture failed', saveError.code, saveError.message);
			return fail(full ? 400 : 500, { full });
		}
		// The other member has removed the piece.
		return data.length === 0 && ids.length === 1 ? fail(404, { gone: true }) : {};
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
