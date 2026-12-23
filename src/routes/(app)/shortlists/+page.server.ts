import { error, fail, redirect } from '@sveltejs/kit';
import { resolve } from '$app/paths';
import { formText } from '#lib/form.ts';
import { parsePickedIds } from '#lib/listings/compare.ts';
import { getLocale } from '#lib/paraglide/runtime.js';
import { parseShortlistForm, SHORTLIST_DAYS } from '#lib/shortlist.ts';
import type { Actions, PageServerLoad } from './$types';

/** Making a shared list from the homes picked in Saved, and the lists made (spec 7.3). */
export const load: PageServerLoad = async ({ locals, url }) => {
	const ids = parsePickedIds(url.searchParams.get('ids'));
	const [picked, lists, entries] = await Promise.all([
		ids.length > 0
			? locals.supabase
					.from('listing')
					.select('id, address, title, type, rent_sek, removed_at')
					.in('id', ids)
			: Promise.resolve({ data: [], error: null }),
		locals.supabase
			.from('shortlist')
			.select('id, token, name, language, created_at, expires_at, revoked_at')
			.order('created_at', { ascending: false }),
		locals.supabase.from('shortlist_listing').select('shortlist_id')
	]);
	if (picked.error || lists.error || entries.error) error(500, 'Shared lists could not be loaded');

	// Counted by the database, one list at a time: rows fetched to be counted
	// here would stop at the API's row limit.
	const views = await Promise.all(
		lists.data.map((list) =>
			locals.supabase
				.from('shortlist_view')
				.select('viewed_at', { count: 'exact' })
				.eq('shortlist_id', list.id)
				.order('viewed_at', { ascending: false })
				.limit(1)
		)
	);
	if (views.some((view) => view.error)) error(500, 'Shared lists could not be loaded');

	return {
		/** The picked homes the household still has, in the order picked. */
		homes: ids.flatMap((id) => picked.data.filter((home) => home.id === id)),
		lists: lists.data.map((list, i) => ({
			...list,
			url: new URL(`/homes/${list.token}`, url.origin).href,
			homes: entries.data.filter((entry) => entry.shortlist_id === list.id).length,
			views: { count: views[i]?.count ?? 0, last: views[i]?.data?.[0]?.viewed_at ?? null }
		})),
		created: url.searchParams.get('new'),
		language: getLocale(),
		days: SHORTLIST_DAYS
	};
};

export const actions: Actions = {
	create: async ({ request, locals }) => {
		const form = await request.formData();
		const parsed = parseShortlistForm(form);
		const { values } = parsed;
		if (!parsed.ok) return fail(400, { problem: parsed.problem, values });

		const { data: id, error: createError } = await locals.supabase.rpc('create_shortlist', {
			p_name: values.name,
			p_greeting: values.greeting || null,
			p_days: parsed.days,
			p_language: values.language,
			p_listing_ids: parsePickedIds(formText(form, 'ids'))
		});
		if (createError) {
			const gone = ['not_found', 'invalid_shortlist'].includes(createError.message);
			if (!gone) console.error('Creating a shared list failed', createError.code);
			return fail(gone ? 400 : 500, {
				problem: gone ? ('homes' as const) : ('failed' as const),
				values
			});
		}
		// A reload must not make a second list.
		redirect(303, `${resolve('/(app)/shortlists')}?new=${id}`);
	},

	revoke: async ({ request, locals }) => {
		const id = formText(await request.formData(), 'id');
		const { error: revokeError } = await locals.supabase
			.from('shortlist')
			.update({ revoked_at: new Date().toISOString() })
			.eq('id', id)
			.is('revoked_at', null);
		if (revokeError) {
			console.error('Revoking a shared list failed', revokeError.code);
			return fail(500, { listError: id });
		}
		return { revoked: id };
	},

	remove: async ({ request, locals }) => {
		const id = formText(await request.formData(), 'id');
		const { error: deleteError } = await locals.supabase.from('shortlist').delete().eq('id', id);
		if (deleteError) {
			console.error('Deleting a shared list failed', deleteError.code);
			return fail(500, { listError: id });
		}
		return { removed: id };
	}
};
