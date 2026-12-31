import { error, fail } from '@sveltejs/kit';
import { linkState } from '#lib/finance/finance.ts';
import { getLocale } from '#lib/paraglide/runtime.js';
import { shareHome } from '#lib/server/share-home.ts';
import { loadViewingPhotos } from '#lib/server/viewing-photos.ts';
import { HOME_PARTS, parseGreeting, parseHomePage, previewHome } from '#lib/shortlist.ts';
import type { Actions, PageServerLoad } from './$types';

/** The page's language: the link's own when the member came from it, else the member's. */
const languageOf = (url: URL) => {
	const asked = url.searchParams.get('language');
	return asked === 'sv' || asked === 'en' ? asked : getLocale();
};

/** Choosing what the link to one home's page shows (spec 7.3). */
export const load: PageServerLoad = async ({ locals, params, url }) => {
	const [listing, links, photos, members] = await Promise.all([
		locals.supabase
			.from('listing')
			.select(
				'id, title, address, area, type, rooms, size_m2, rent_sek, available_from, removed_at, description, created_by, listing_image(url, position), listing_source(source, url, removed_at), listing_note(id, author_id, body, created_at)'
			)
			.eq('id', params.id)
			.maybeSingle(),
		locals.supabase
			.from('shortlist')
			.select(
				'token, name, greeting, expires_at, revoked_at, parts, photo_ids, note_ids, shortlist_listing!inner(listing_id)'
			)
			.eq('shortlist_listing.listing_id', params.id)
			.eq('whole_home', true)
			.eq('language', languageOf(url))
			.is('revoked_at', null)
			.order('created_at', { ascending: false }),
		loadViewingPhotos(locals.supabase, params.id),
		locals.supabase.from('profile').select('id, display_name, email')
	]);
	// An invalid id is not a server error.
	if (listing.error?.code === '22P02') error(404, 'Not found');
	// Without the photos a save would take them off the page.
	if (listing.error || links.error || !photos)
		error(500, 'What the page shows could not be loaded');
	if (!listing.data) error(404, 'Not found');

	const { listing_image, listing_source, listing_note, description, created_by, ...home } =
		listing.data;
	const link = links.data.find((row) => linkState(row) === 'active') ?? null;
	// As in shared_shortlist(): a text the household put in itself stays off the page.
	const enteredHere =
		created_by !== null ||
		listing_source.some(({ source }) => source === 'manual' || source === 'facebook');
	const offered = {
		photos: listing_image.length > 0,
		facts: true,
		description: Boolean(description) && !enteredHere,
		ad: previewHome({ ...listing.data, removed_at: null }).url !== null
	};
	return {
		listing: { id: home.id, title: home.title, address: home.address, type: home.type },
		/** The parts there is something to show of. */
		offered: HOME_PARTS.filter((part) => offered[part]),
		textLeftOut: Boolean(description) && enteredHere,
		photos,
		notes: listing_note.sort((a, b) => a.created_at.localeCompare(b.created_at)),
		members: Object.fromEntries(
			(members.data ?? []).map((member) => [member.id, member.display_name || member.email])
		),
		link: link && {
			name: link.name,
			url: new URL(`/homes/${link.token}`, url.origin).href
		},
		chosen: {
			parts: link?.parts ?? [...HOME_PARTS],
			photo: photos.map(({ id }) => id).filter((id) => link?.photo_ids.includes(id)),
			note: listing_note.map(({ id }) => id).filter((id) => link?.note_ids.includes(id)),
			greeting: link?.greeting ?? ''
		}
	};
};

export const actions: Actions = {
	/** Saves the choices, and makes the link first when there is none. */
	default: async ({ request, locals, params, url }) => {
		const form = await request.formData();
		const greeting = parseGreeting(form);
		if (greeting === null) return fail(400, { problem: 'greeting' as const });

		const token = await shareHome(locals.supabase, params.id, languageOf(url));
		if (!token.ok) return fail(token.status, { problem: 'failed' as const });
		const { data, error: saveError } = await locals.supabase
			.from('shortlist')
			.update({ ...parseHomePage(form), greeting: greeting || null })
			.eq('token', token.token)
			.is('revoked_at', null)
			.select('id');
		if (saveError || data.length === 0) {
			console.error('Saving what a shared home shows failed', saveError?.code ?? 'no row');
			return fail(500, { problem: 'failed' as const });
		}
		return { saved: true };
	}
};
