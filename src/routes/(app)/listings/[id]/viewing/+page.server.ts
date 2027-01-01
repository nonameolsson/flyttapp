import { error } from '@sveltejs/kit';
import { floorPlansOf } from '#lib/listings/floor-plans.ts';
import { textLanguage } from '#lib/listings/language.ts';
import { currentStatus } from '#lib/listings/status.ts';
import { getLocale } from '#lib/paraglide/runtime.js';
import { loadMeasuresAndDoors, loadPlanRows, measuredPlans } from '#lib/server/plan-measures.ts';
import { replyAvailable } from '#lib/server/landlord-reply.ts';
import { NO_RATINGS } from '#lib/ratings.ts';
import { ratingActions } from '#lib/server/rating-actions.ts';
import { loadRatings, loadViewingRows, viewingFlags } from '#lib/server/viewing.ts';
import { loadViewingPhotos } from '#lib/server/viewing-photos.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, params }) => {
	const [
		listingResult,
		rows,
		photos,
		measures,
		planRows,
		ratings,
		aiAvailable,
		preferencesResult,
		membersResult
	] = await Promise.all([
		locals.supabase
			.from('listing')
			.select(
				`id, title, description, address, area, type, lat, lng, position_looked_up,
				listing_status (status, viewing_at, changed_at),
				listing_note (id, author_id, body, created_at),
				listing_summary (text_hash, summary_sv, summary_en, red_flags),
				listing_source (floor_plans:raw_payload->floorPlans)`
			)
			.eq('id', params.id)
			.maybeSingle(),
		loadViewingRows(locals.supabase, params.id),
		loadViewingPhotos(locals.supabase, params.id),
		loadMeasuresAndDoors(locals.supabase, params.id),
		loadPlanRows(locals.supabase, params.id),
		loadRatings(locals.supabase, params.id),
		replyAvailable(locals.supabase),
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
	if (!rows || !photos || !measures) error(500, 'Checklist could not be loaded');

	const { listing_status, listing_note, listing_summary, listing_source, description, ...listing } =
		listingResult.data;
	const status = currentStatus(listing_status);
	const flags = viewingFlags({ title: listing.title, description }, listing_summary, getLocale());
	const timeZone = preferencesResult.data?.time_zone ?? 'Europe/Stockholm';
	const viewingAt = status?.status === 'viewing_booked' ? status.viewing_at : null;
	const day = (value: Date) => value.toLocaleDateString('en-CA', { timeZone });

	return {
		listing,
		listingLanguage: textLanguage(description ?? ''),
		viewingAt,
		viewingToday: viewingAt !== null && day(new Date(viewingAt)) === day(new Date()),
		rows,
		photos,
		measures,
		plans: measuredPlans(floorPlansOf(listing.id, listing_source), planRows),
		flags,
		// A rating that could not be read only hides its values, as on the home's page.
		ratings: ratings ?? NO_RATINGS,
		aiAvailable,
		notes: [...listing_note].sort((a, b) => a.created_at.localeCompare(b.created_at)),
		members: Object.fromEntries(
			(membersResult.data ?? []).map((p) => [p.id, p.display_name || p.email])
		),
		userId: locals.user!.id,
		timeZone
	};
};

export const actions: Actions = ratingActions;
