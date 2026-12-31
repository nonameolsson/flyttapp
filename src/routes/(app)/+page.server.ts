import { error, fail, redirect } from '@sveltejs/kit';
import { detectIncluded, incomeRatio } from '#lib/costs.ts';
import { loadMoney } from '#lib/server/money.ts';
import { upcomingViewings } from '#lib/server/viewing.ts';
import { saveStatus } from '#lib/server/listing-changes.ts';
import { tellOtherMember } from '#lib/server/status-notices.ts';
import { currentStatus, parseStatusForm } from '#lib/listings/status.ts';
import { parseWeightsForm } from '#lib/preferences.ts';
import { formText } from '#lib/form.ts';
import { todayIn } from '#lib/queues.ts';
import { loadCommute } from '#lib/server/places.ts';
import { ratingMarks, type RatingMark } from '#lib/ratings.ts';
import { withMunicipalities } from '#lib/server/sources/index.ts';
import { householdKeys, sourceHealth, type HealthRun } from '#lib/server/sources/health.ts';
import { summaryIn } from '#lib/listings/summary.ts';
import { getLocale } from '#lib/paraglide/runtime.js';
import { conditionFor } from '#lib/server/listing-condition.ts';
import { isWarned, listingSigns, openSigns } from '#lib/listings/warning-signs.ts';
import { earlierRent, rentLoweredBy, markSince } from '#lib/home-changes.ts';
import { textHash } from '#lib/server/listing-summary.ts';
import { aiEnabled, aiSwitchedOn } from '#lib/server/ai.ts';
import { listingSearchText, queryFromUrl, wordsMatch } from '#lib/listings/feed-search.ts';
import { floorPlansOf } from '#lib/listings/floor-plans.ts';
import { loadEstimates } from '#lib/server/furniture-estimate.ts';
import { FEED_LISTING_LIMIT, parseIds } from '#lib/listings/feed.ts';
import type { Actions, PageServerLoad } from './$types';

/** The day this device last opened on På gång by itself. */
const OPENED_COOKIE = 'ongoing-opened';

export const load: PageServerLoad = async ({ locals, parent, url, cookies, isDataRequest }) => {
	// Only when the app opens, never on the way between pages: those are kept in
	// the browser under the feed's own address (src/lib/instant/).
	if (!isDataRequest) {
		const params = url.searchParams;
		// The household's own homes as a list are På gång (spec 7.3).
		if (params.get('view') === 'saved' && params.get('layout') !== 'map') redirect(303, '/ongoing');
		// Something is due today: the app opens there, once a day (spec 7.3).
		const today = todayIn('Europe/Stockholm');
		if (params.size === 0 && cookies.get(OPENED_COOKIE) !== today) {
			const { dueToday } = await parent();
			if (dueToday > 0) {
				cookies.set(OPENED_COOKIE, today, { path: '/', maxAge: 86_400 });
				redirect(303, '/ongoing');
			}
		}
	}
	// "Ask about the listings" (spec 7.17) is offered only when AI is on.
	const askAvailable = aiEnabled() ? aiSwitchedOn(locals.supabase) : Promise.resolve(false);
	const feedListings = () =>
		locals.supabase
			.from('listing')
			.select(
				`id, title, description, address, area, lat, lng, position_looked_up, type, rooms, size_m2, rent_sek,
		utilities_sek, balcony, garden, build_year, renovation_year, available_from,
		available_to, closes_at, contract_type, furnished, first_seen_at, removed_at, created_by,
		listing_source (source, url, posted_at, floor_plans:raw_payload->floorPlans),
		listing_image (url, position),
		listing_status (status, viewing_at, answer_by, changed_at),
		listing_hidden (hidden_at),
		listing_summary (text_hash, summary_sv, summary_en, red_flags, warning_signs),
		listing_condition (text_hash, level),
		listing_change (field, old_value, new_value, changed_at),
		scam_flag (sign)`
			)
			// Only what can give the mark for a lowered rent (spec 7.2).
			.eq('listing_change.field', 'rent_sek')
			.gte('listing_change.changed_at', markSince())
			.order('first_seen_at', { ascending: false })
			.limit(FEED_LISTING_LIMIT);
	const [
		listingsResult,
		removedResult,
		preferencesResult,
		runsResult,
		money,
		placesResult,
		viewings,
		furniture
	] = await Promise.all([
		feedListings().is('removed_at', null),
		// Homes whose ad is gone that have a status, for the saved view.
		feedListings()
			.not('removed_at', 'is', null)
			.is('removed_by_admin_at', null)
			.not('listing_status', 'is', null),
		locals.supabase.from('user_preferences').select('*').eq('user_id', locals.user!.id).single(),
		// Fetch runs for the household's own areas only (#59).
		parent().then(async (layout) => {
			const areas = await withMunicipalities(locals.supabase, layout.areas);
			return { areas, runs: await loadRuns(locals.supabase, householdKeys(areas)) };
		}),
		loadMoney(locals.supabase),
		// The household's places, drawn on the map (spec 7.8).
		locals.supabase
			.from('place')
			.select('id, name, category, lat, lng, is_default')
			.eq('hidden', false),
		// "Time for the viewing" (spec 7.15).
		upcomingViewings(locals.supabase),
		// Whether the household's furniture seems to have room (spec 7.21).
		loadEstimates(locals.supabase)
	]);
	// Places are a nicety on the map: without them it still shows the listings.
	if (placesResult.error) console.error('Loading places failed', placesResult.error.message);

	if (listingsResult.error) {
		console.error('Loading listings failed', listingsResult.error);
		error(500, 'Listings could not be loaded');
	}
	if (!preferencesResult.data) error(500, 'Preferences missing');

	// Without them the saved view only misses the homes whose ad is gone.
	if (removedResult.error)
		console.error('Loading removed homes failed', removedResult.error.message);
	const rows = [
		...listingsResult.data,
		// A home taken out of the saved view again is not followed any more.
		...(removedResult.data ?? []).filter(
			(row) => (currentStatus(row.listing_status)?.status ?? 'new') !== 'new'
		)
	];

	// Travel times to the member's commute places, for the commute factor (spec 6, 7.8).
	// Loaded even at weight 0, so moving the slider scores at once.
	const commute =
		(placesResult.data ?? []).length > 0
			? await loadCommute(locals.supabase, preferencesResult.data)
			: {};

	// Ratings after a viewing for the saved view's mark (spec 7.15). Only
	// listings past "new" can have one worth showing.
	const ratedIds = rows
		.filter((row) => (currentStatus(row.listing_status)?.status ?? 'new') !== 'new')
		.map((row) => row.id);
	let marks: Record<string, RatingMark> = {};
	if (ratedIds.length > 0) {
		const { data: ratings, error: ratingsError } = await locals.supabase.rpc('listing_ratings', {
			p_listings: ratedIds
		});
		// The mark is a nicety: without it the saved view still works.
		if (ratingsError) console.error('Loading ratings failed', ratingsError.message);
		marks = ratingMarks(ratings ?? []);
	}

	// A search's words (issue #155) are matched here, where the listing text
	// is, and only the matching ids go to the page. A new search brings its
	// own matches (POST /listings/search), so this is for a reload or a link.
	const words = queryFromUrl(url.searchParams).words;
	const wordMatches =
		words.length > 0
			? rows.filter((row) => wordsMatch(listingSearchText(row), words)).map((row) => row.id)
			: null;

	// Scores are computed in the page, so slider changes re-rank at once. The
	// description is replaced by what scoring needs from it, to keep the page small.
	const locale = getLocale();
	const aiOn = await askAvailable;
	const listings = rows.map(
		({
			description,
			listing_source,
			listing_image,
			listing_status,
			listing_hidden,
			listing_summary,
			listing_condition,
			listing_change,
			scam_flag,
			...listing
		}) => {
			const status = currentStatus(listing_status);
			// The AI summary's line (issue #55), when made from the text as it is now.
			const summary =
				listing_summary && listing_summary.text_hash === textHash(listing.title, description)
					? summaryIn(listing_summary, locale)
					: null;
			// Warning signs (spec 7.9); the rent is compared on the home's page only.
			const signs = listingSigns({
				title: listing.title,
				description,
				sources: listing_source.map((s) => s.source),
				ai:
					listing_summary?.text_hash === textHash(listing.title, description)
						? listing_summary.warning_signs
						: null
			});
			const room = furniture.estimate(listing.id, floorPlansOf(listing.id, listing_source), aiOn);
			return {
				...listing,
				condition: conditionFor(listing_condition, listing.title, description),
				// The label for warning signs (spec 7.9).
				warned: isWarned(signs, scam_flag),
				warnedSign: openSigns(signs, scam_flag)[0]?.kind ?? null,
				// What the rent covers, for the monthly cost (spec 7.2).
				included: detectIncluded(`${listing.title ?? ''}\n${description ?? ''}`),
				sources: listing_source.map(({ source, url, posted_at }) => ({ source, url, posted_at })),
				// The pieces that found no room; null without an answer.
				furnitureLeft: room && 'left' in room ? room.left : null,
				image: [...listing_image].sort((a, b) => a.position - b.position)[0]?.url ?? null,
				status: status?.status ?? 'new',
				viewingAt: status?.viewing_at ?? null,
				answerBy: status?.answer_by ?? null,
				lastAnswerBy:
					[...listing_status]
						.sort((a, b) => b.changed_at.localeCompare(a.changed_at))
						.find((row) => row.answer_by)?.answer_by ?? null,
				notInterested: listing_hidden !== null,
				commute: commute[listing.id] ?? null,
				rating: marks[listing.id] ?? null,
				incomeRatio: incomeRatio(money.income, listing.rent_sek),
				rentLoweredBy: rentLoweredBy(earlierRent(listing_change, listing.rent_sek)),
				summary: summary && { text: summary.text, flags: summary.flags.length }
			};
		}
	);

	// The latest run per source for this household's areas, for a small
	// "source health" note and how fresh the feed is (spec 5).
	const { failingSources, lastFetchedAt } = sourceHealth(runsResult.runs, runsResult.areas);

	return {
		listings,
		lastFetchedAt,
		preferences: preferencesResult.data,
		failingSources,
		costs: money.costs,
		places: placesResult.data ?? [],
		viewings,
		userId: locals.user!.id,
		askAvailable: aiOn,
		/** Whether there is furniture to try, for the filter. */
		hasFurniture: furniture.any,
		/** The estimates could not be loaded, so no home has one now. */
		furnitureFailed: furniture.failed,
		wordMatches,
		/** The words `wordMatches` was matched for. */
		wordsKey: words.join(' ')
	};
};

/** The latest fetch runs that fetched one of the given keys, newest first. */
async function loadRuns(supabase: App.Locals['supabase'], keys: string[]): Promise<HealthRun[]> {
	if (keys.length === 0) return [];
	const { data, error: runsError } = await supabase
		.from('scrape_run')
		.select('source, finished_at, errors, keys, failed_keys, skipped')
		.overlaps('keys', keys)
		.order('started_at', { ascending: false })
		.limit(30);
	if (runsError) console.error('Loading fetch runs failed', runsError);
	return data ?? [];
}

export const actions: Actions = {
	weights: async ({ request, locals }) => {
		const weights = parseWeightsForm(await request.formData());
		if (!weights) return fail(400, { weightsError: true });

		const { error: saveError } = await locals.supabase
			.from('user_preferences')
			.update(weights)
			.eq('user_id', locals.user!.id);
		if (saveError) {
			console.error('Saving weights failed', saveError);
			return fail(500, { weightsError: true });
		}
		return { weightsSaved: true };
	},

	// Quick actions on a coupon, so the feed doesn't need a trip to the listing.
	// A viewing can carry its time here too, as on the listing page.
	status: async ({ request, locals, url }) => {
		const form = await request.formData();
		const id = formText(form, 'id');
		const { data: preferences } = await locals.supabase
			.from('user_preferences')
			.select('time_zone')
			.eq('user_id', locals.user!.id)
			.single();
		const change = parseStatusForm(form, preferences?.time_zone ?? 'Europe/Stockholm');
		if (!id || !change) return fail(400, { actionError: true });
		const saved = await saveStatus(locals.supabase, id, change);
		if (!saved) return fail(500, { actionError: true });
		tellOtherMember(url.origin, id);
		// The slip offers to undo exactly this change.
		return { statusSaved: id, undo: { id: saved } };
	},

	/** Takes back the member's own latest status change (spec 7.3). */
	undoStatus: async ({ request, locals }) => {
		const { error: undoError } = await locals.supabase.rpc('undo_listing_status', {
			p_id: formText(await request.formData(), 'id')
		});
		if (undoError) {
			console.error('Undoing a status change failed', undoError.code, undoError.message);
			return fail(409, { undoError: true });
		}
		return { statusUndone: true };
	},

	hide: async ({ request, locals }) => {
		const id = formText(await request.formData(), 'id');
		if (!id) return fail(400, { actionError: true });
		const { error: hideError } = await locals.supabase
			.from('listing_hidden')
			.insert({ listing_id: id });
		// 23505: the other member already hid it.
		if (hideError && hideError.code !== '23505') {
			console.error('Hiding listing failed', hideError);
			return fail(500, { actionError: true });
		}
		return { hidden: id };
	},

	// "Dölj allt under N" and its undo (one call each, however many listings).
	hideMany: async ({ request, locals }) => {
		const ids = [...parseIds(formText(await request.formData(), 'ids'), FEED_LISTING_LIMIT)];
		if (ids.length === 0) return fail(400, { actionError: true });
		const { error: hideError } = await locals.supabase
			.from('listing_hidden')
			// One the other member already hid stays as it is.
			.upsert(
				ids.map((listing_id) => ({ listing_id })),
				{ onConflict: 'listing_id', ignoreDuplicates: true }
			);
		if (hideError) {
			console.error('Hiding listings failed', hideError);
			return fail(500, { actionError: true });
		}
		return { hiddenMany: ids.length };
	},
	unhideMany: async ({ request, locals }) => {
		const ids = [...parseIds(formText(await request.formData(), 'ids'), FEED_LISTING_LIMIT)];
		if (ids.length === 0) return fail(400, { actionError: true });
		const { error: unhideError } = await locals.supabase
			.from('listing_hidden')
			.delete()
			.in('listing_id', ids);
		if (unhideError) {
			console.error('Showing listings failed', unhideError);
			return fail(500, { actionError: true });
		}
		return { unhiddenMany: ids.length };
	},
	unhide: async ({ request, locals }) => {
		const id = formText(await request.formData(), 'id');
		if (!id) return fail(400, { actionError: true });
		const { error: unhideError } = await locals.supabase
			.from('listing_hidden')
			.delete()
			.eq('listing_id', id);
		if (unhideError) {
			console.error('Showing listing failed', unhideError);
			return fail(500, { actionError: true });
		}
		return { unhidden: id };
	}
};
