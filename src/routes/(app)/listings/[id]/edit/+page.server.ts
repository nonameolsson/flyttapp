import { error, fail, redirect } from '@sveltejs/kit';
import { listingFormValues, parseListingForm } from '#lib/listings/form.ts';
import { getLocale } from '#lib/paraglide/runtime.js';
import type { Actions, PageServerLoad } from './$types';

/**
 * Correcting a home a member entered by hand (spec 5). Row-level security lets
 * either member change it, and never a fetched home: its source keeps that one
 * up to date.
 */

const ENTERED_SOURCES = ['manual', 'facebook'] as const;

/** The listing with the link it was entered with, or null when it is not the household's. */
async function enteredListing(supabase: App.Locals['supabase'], id: string) {
	const { data, error: listingError } = await supabase
		.from('listing')
		.select(
			`id, title, description, address, area, lat, lng, type, rooms, size_m2, rent_sek,
			utilities_sek, balcony, garden, build_year, renovation_year, available_from, available_to,
			closes_at, closes_at_confirmed_at, contract_type, furnished, created_by,
			listing_source (id, source, url)`
		)
		.eq('id', id)
		.maybeSingle();
	if (listingError) {
		// Not an id at all.
		if (listingError.code === '22P02') return null;
		console.error('Loading a listing to correct failed', listingError);
		error(500, 'Listing could not be loaded');
	}
	if (!data) return null;
	const { listing_source, ...listing } = data;
	const source = listing_source.find((one) => ENTERED_SOURCES.some((name) => name === one.source));
	return { listing, source: source ?? null };
}

export const load: PageServerLoad = async ({ locals, params }) => {
	const entered = await enteredListing(locals.supabase, params.id);
	if (!entered) error(404, 'Listing not found');
	const { listing, source } = entered;
	if (!listing.created_by) redirect(303, `/listings/${listing.id}`);
	return {
		listing: { id: listing.id, title: listing.title, address: listing.address, type: listing.type },
		values: listingFormValues(listing, source?.url ?? null, getLocale()) as Record<string, string>,
		position:
			listing.lat === null || listing.lng === null ? null : { lat: listing.lat, lng: listing.lng }
	};
};

export const actions: Actions = {
	default: async ({ locals, params, request }) => {
		const form = await request.formData();
		const values = Object.fromEntries(
			[...form].filter((entry): entry is [string, string] => typeof entry[1] === 'string')
		);
		const parsed = parseListingForm(form);
		if (!parsed.ok) return fail(400, { errors: parsed.errors, values });

		const entered = await enteredListing(locals.supabase, params.id);
		if (!entered?.listing.created_by) error(404, 'Listing not found');
		const { listing: before, source: link } = entered;
		const { listing, source, url } = parsed.value;

		// A day confirmed from the landlord's reply is held until its mark changes too.
		const confirmed =
			before.closes_at_confirmed_at !== null && before.closes_at !== listing.closes_at
				? { closes_at_confirmed_at: listing.closes_at ? new Date().toISOString() : null }
				: {};
		const { data: saved, error: saveError } = await locals.supabase
			.from('listing')
			// A form without a position has had it removed.
			.update({ lat: null, lng: null, ...listing, ...confirmed })
			.eq('id', params.id)
			.not('created_by', 'is', null)
			.select('id');
		if (saveError || !saved?.length) {
			console.error('Correcting a listing failed', saveError);
			return fail(500, { saveFailed: true, values });
		}

		if (link && link.url !== url) {
			const { error: linkError } = await locals.supabase
				.from('listing_source')
				.update({ source, url })
				.eq('id', link.id);
			if (linkError) {
				console.error('Correcting a listing link failed', linkError);
				return fail(500, { saveFailed: true, values });
			}
		}
		redirect(303, `/listings/${params.id}`);
	}
};
