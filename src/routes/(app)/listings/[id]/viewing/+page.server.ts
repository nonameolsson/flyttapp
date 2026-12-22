import { error } from '@sveltejs/kit';
import { textLanguage } from '#lib/listings/language.ts';
import { currentStatus } from '#lib/listings/status.ts';
import { summaryIn } from '#lib/listings/summary.ts';
import { getLocale } from '#lib/paraglide/runtime.js';
import { textHash } from '#lib/server/listing-summary.ts';
import { loadViewingRows } from '#lib/server/viewing.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, params }) => {
	const [listingResult, rows, preferencesResult, membersResult] = await Promise.all([
		locals.supabase
			.from('listing')
			.select(
				`id, title, description, address, area, type, lat, lng,
				listing_status (status, viewing_at, changed_at),
				listing_note (id, author_id, body, created_at),
				listing_summary (text_hash, summary_sv, summary_en, red_flags)`
			)
			.eq('id', params.id)
			.maybeSingle(),
		loadViewingRows(locals.supabase, params.id),
		locals.supabase
			.from('user_preferences')
			.select('time_zone')
			.eq('user_id', locals.user!.id)
			.single(),
		locals.supabase.from('profile').select('id, display_name, email')
	]);

	if (listingResult.error) {
		// An invalid id is not a server error.
		if (listingResult.error.code === '22P02') error(404, 'Not found');
		console.error('Loading listing for the viewing failed', listingResult.error.message);
		error(500, 'Listing could not be loaded');
	}
	if (!listingResult.data) error(404, 'Not found');
	// An empty list here would look as if the answers were gone.
	if (!rows) error(500, 'Checklist could not be loaded');

	const { listing_status, listing_note, listing_summary, description, ...listing } =
		listingResult.data;
	const status = currentStatus(listing_status);
	// "Worth asking" from the AI summary, when made from the text as it is now.
	// Kept by its Swedish text, so members with different languages share it.
	const current = listing_summary?.text_hash === textHash(listing.title, description);
	const flags =
		listing_summary && current
			? summaryIn(listing_summary, getLocale()).flags.map((flag, i) => ({
					item: listing_summary.red_flags[i].sv,
					...flag
				}))
			: [];

	return {
		listing,
		listingLanguage: textLanguage(description ?? ''),
		viewingAt: status?.status === 'viewing_booked' ? status.viewing_at : null,
		rows,
		flags,
		notes: [...listing_note].sort((a, b) => a.created_at.localeCompare(b.created_at)),
		members: Object.fromEntries(
			(membersResult.data ?? []).map((p) => [p.id, p.display_name || p.email])
		),
		userId: locals.user!.id,
		timeZone: preferencesResult.data?.time_zone ?? 'Europe/Stockholm'
	};
};
