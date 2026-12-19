import { error, fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, params }) => {
	const [listingResult, preferencesResult] = await Promise.all([
		locals.supabase
			.from('listing')
			.select('*, listing_source (source, url, posted_at), listing_image (url, position)')
			.eq('id', params.id)
			.maybeSingle(),
		locals.supabase.from('user_preferences').select('*').eq('user_id', locals.user!.id).single()
	]);

	if (listingResult.error) {
		// An invalid id is not a server error.
		if (listingResult.error.code === '22P02') error(404, 'Not found');
		console.error('Loading listing failed', listingResult.error);
		error(500, 'Listing could not be loaded');
	}
	if (!listingResult.data) error(404, 'Not found');
	if (!preferencesResult.data) error(500, 'Preferences missing');

	const { listing_source, listing_image, ...listing } = listingResult.data;
	return {
		listing: {
			...listing,
			sources: listing_source,
			images: [...listing_image].sort((a, b) => a.position - b.position).map((i) => i.url)
		},
		preferences: preferencesResult.data
	};
};

export const actions: Actions = {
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
