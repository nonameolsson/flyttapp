import { error, fail, redirect } from '@sveltejs/kit';
import { currentStatus, parseNoteForm, parseStatusForm } from '#lib/listings/status.ts';
import { formText } from '#lib/form.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, params }) => {
	const [listingResult, preferencesResult, membersResult] = await Promise.all([
		locals.supabase
			.from('listing')
			.select(
				`*, listing_source (source, url, posted_at), listing_image (url, position),
				listing_status (id, status, viewing_at, changed_by, changed_at),
				listing_note (id, author_id, body, created_at),
				listing_hidden (hidden_by, hidden_at)`
			)
			.eq('id', params.id)
			.maybeSingle(),
		locals.supabase.from('user_preferences').select('*').eq('user_id', locals.user!.id).single(),
		// RLS returns the user and the other household member.
		locals.supabase.from('profile').select('id, display_name, email')
	]);

	if (listingResult.error) {
		// An invalid id is not a server error.
		if (listingResult.error.code === '22P02') error(404, 'Not found');
		console.error('Loading listing failed', listingResult.error);
		error(500, 'Listing could not be loaded');
	}
	if (!listingResult.data) error(404, 'Not found');
	if (!preferencesResult.data) error(500, 'Preferences missing');

	const {
		listing_source,
		listing_image,
		listing_status,
		listing_note,
		listing_hidden,
		...listing
	} = listingResult.data;
	const history = [...listing_status].sort((a, b) => b.changed_at.localeCompare(a.changed_at));
	return {
		listing: {
			...listing,
			sources: listing_source,
			images: [...listing_image].sort((a, b) => a.position - b.position).map((i) => i.url)
		},
		status: currentStatus(history),
		history,
		notes: [...listing_note].sort((a, b) => a.created_at.localeCompare(b.created_at)),
		hidden: listing_hidden,
		members: Object.fromEntries(
			(membersResult.data ?? []).map((p) => [p.id, p.display_name || p.email])
		),
		preferences: preferencesResult.data,
		userId: locals.user!.id
	};
};

export const actions: Actions = {
	status: async ({ request, locals, params }) => {
		const { data: preferences } = await locals.supabase
			.from('user_preferences')
			.select('time_zone')
			.eq('user_id', locals.user!.id)
			.single();
		const change = parseStatusForm(
			await request.formData(),
			preferences?.time_zone ?? 'Europe/Stockholm'
		);
		if (!change) return fail(400, { statusError: true });

		const { error: saveError } = await locals.supabase
			.from('listing_status')
			.insert({ listing_id: params.id, ...change });
		if (saveError) {
			console.error('Saving status failed', saveError);
			return fail(500, { statusError: true });
		}
		return { statusSaved: true };
	},

	note: async ({ request, locals, params }) => {
		const body = parseNoteForm(await request.formData());
		if (!body) return fail(400, { noteError: true });

		const { error: saveError } = await locals.supabase
			.from('listing_note')
			.insert({ listing_id: params.id, body });
		if (saveError) {
			console.error('Saving note failed', saveError);
			return fail(500, { noteError: true });
		}
		return { noteSaved: true };
	},

	deleteNote: async ({ request, locals, params }) => {
		const id = formText(await request.formData(), 'id');
		// RLS allows deleting only your own notes.
		const { data, error: deleteError } = await locals.supabase
			.from('listing_note')
			.delete()
			.eq('id', id)
			.eq('listing_id', params.id)
			.select('id');
		if (deleteError || !data?.length) {
			if (deleteError) console.error('Deleting note failed', deleteError);
			return fail(400, { noteDeleteError: true });
		}
		return { noteDeleted: true };
	},

	hide: async ({ locals, params }) => {
		const { error: hideError } = await locals.supabase
			.from('listing_hidden')
			.insert({ listing_id: params.id });
		// 23505: the other member already hid it.
		if (hideError && hideError.code !== '23505') {
			console.error('Hiding listing failed', hideError);
			return fail(500, { hideError: true });
		}
		return { hidden: true };
	},

	unhide: async ({ locals, params }) => {
		const { error: unhideError } = await locals.supabase
			.from('listing_hidden')
			.delete()
			.eq('listing_id', params.id);
		if (unhideError) {
			console.error('Showing listing failed', unhideError);
			return fail(500, { hideError: true });
		}
		return { hidden: false };
	},

	delete: async ({ locals, params }) => {
		// RLS allows deleting only listings entered by hand.
		const { data, error: deleteError } = await locals.supabase
			.from('listing')
			.delete()
			.eq('id', params.id)
			.not('created_by', 'is', null)
			.select('id');
		if (deleteError || !data?.length) {
			if (deleteError) console.error('Deleting listing failed', deleteError);
			return fail(400, { deleteError: true });
		}
		redirect(303, '/');
	}
};
