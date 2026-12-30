import { fail } from '@sveltejs/kit';
import { inSweden, parseCoordinates } from '#lib/area.ts';
import { databaseErrorMessage } from '#lib/errors.ts';
import { formText } from '#lib/form.ts';
import { m } from '#lib/paraglide/messages.js';
import { requireAdmin } from '#lib/server/admin.ts';
import type { AdminListing } from '#lib/supabase/database.types.ts';
import type { Actions, PageServerLoad } from './$types';

/**
 * Listings for admins (issue #121): look one up by id, its link in the app
 * or a source's URL (`?q=`), then mark it removed or split a wrongly merged
 * source off, or correct a fetched home's address and position. Results never say which households have the listing, only how
 * many, and never their statuses, notes or finances.
 */
export const load: PageServerLoad = async ({ locals, url }) => {
	await requireAdmin(locals);
	const query = (url.searchParams.get('q') ?? '').trim().slice(0, 2000);
	if (!query) return { query, listings: null as AdminListing[] | null, loadError: false };

	const { data, error } = await locals.supabase.rpc('admin_find_listings', { p_query: query });
	if (error) console.error('Admin: looking up listings failed', error.message);
	return { query, listings: data ?? [], loadError: Boolean(error) };
};

/** Runs one admin listing function and answers which row it was about. */
async function run(
	locals: App.Locals,
	request: Request,
	call: (id: string) => PromiseLike<{ error: { message: string } | null }>,
	done: 'removed' | 'restored'
) {
	await requireAdmin(locals);
	const id = formText(await request.formData(), 'id');
	const { error } = await call(id);
	if (error) {
		console.error(`Admin: listing ${done} failed`, error.message);
		return fail(400, { listing: id, listingError: databaseErrorMessage(error.message) });
	}
	return { listing: id, done };
}

export const actions: Actions = {
	/** Marks a listing removed; the hourly fetch does not bring it back. */
	remove: ({ request, locals }) =>
		run(
			locals,
			request,
			(id) => locals.supabase.rpc('admin_remove_listing', { p_listing: id }),
			'removed'
		),

	/** Undoes a removal. */
	restore: ({ request, locals }) =>
		run(
			locals,
			request,
			(id) => locals.supabase.rpc('admin_restore_listing', { p_listing: id }),
			'restored'
		),

	/** Corrects the address and position; an empty field is left to the source. */
	correct: async ({ request, locals }) => {
		await requireAdmin(locals);
		const form = await request.formData();
		const listing = formText(form, 'id');
		const address = formText(form, 'address');
		const typed = formText(form, 'position');
		const position = parseCoordinates(typed);
		if (typed && !(position && inSweden(position))) {
			return fail(400, { listing, typed: { address, position: typed }, positionError: true });
		}
		if (address.length > 200) {
			return fail(400, {
				listing,
				typed: { address, position: typed },
				listingError: m.admin_listings_address_long()
			});
		}
		const { error } = await locals.supabase.rpc('admin_correct_listing', {
			p_listing: listing,
			p_address: address || null,
			p_lat: position?.lat ?? null,
			p_lng: position?.lng ?? null
		});
		if (error) {
			console.error('Admin: correcting a listing failed', error.message);
			return fail(400, {
				listing,
				typed: { address, position: typed },
				listingError: databaseErrorMessage(error.message)
			});
		}
		return { listing, done: 'corrected' as const };
	},

	/** Leaves the address and position to the source again. */
	uncorrect: async ({ request, locals }) => {
		await requireAdmin(locals);
		const listing = formText(await request.formData(), 'id');
		const { error } = await locals.supabase.rpc('admin_correct_listing', {
			p_listing: listing,
			p_address: null,
			p_lat: null,
			p_lng: null
		});
		if (error) {
			console.error('Admin: undoing a correction failed', error.message);
			return fail(400, { listing, listingError: databaseErrorMessage(error.message) });
		}
		return { listing, done: 'uncorrected' as const };
	},

	/** Moves one source into a listing of its own. */
	split: async ({ request, locals }) => {
		await requireAdmin(locals);
		const form = await request.formData();
		const listing = formText(form, 'listing');
		const source = formText(form, 'source');
		const { data, error } = await locals.supabase.rpc('admin_split_listing_source', {
			p_source: source
		});
		if (error || !data) {
			console.error('Admin: splitting a listing failed', error?.message);
			return fail(400, { listing, listingError: databaseErrorMessage(error?.message) });
		}
		return { listing, split: data };
	}
};
