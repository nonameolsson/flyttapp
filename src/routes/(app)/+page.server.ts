import { error, fail, redirect } from '@sveltejs/kit';
import { detectCondition } from '#lib/listings/text.ts';
import { currentStatus } from '#lib/listings/status.ts';
import { parseWeightsForm } from '#lib/preferences.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
	const [listingsResult, preferencesResult, runsResult] = await Promise.all([
		locals.supabase
			.from('listing')
			.select(
				`id, title, description, address, area, lat, lng, type, rooms, size_m2, rent_sek,
				utilities_sek, balcony, garden, build_year, renovation_year, available_from,
				available_to, closes_at, contract_type, furnished, first_seen_at, removed_at, created_by,
				listing_source (source, url, posted_at),
				listing_image (url, position),
				listing_status (status, viewing_at, changed_at),
				listing_hidden (hidden_at)`
			)
			.is('removed_at', null)
			.order('first_seen_at', { ascending: false })
			.limit(500),
		locals.supabase.from('user_preferences').select('*').eq('user_id', locals.user!.id).single(),
		locals.supabase
			.from('scrape_run')
			.select('source, finished_at, errors')
			.order('started_at', { ascending: false })
			.limit(10)
	]);

	if (listingsResult.error) {
		console.error('Loading listings failed', listingsResult.error);
		error(500, 'Listings could not be loaded');
	}
	if (!preferencesResult.data) error(500, 'Preferences missing');

	// Scores are computed in the page, so slider changes re-rank at once. The
	// description is replaced by what scoring needs from it, to keep the page small.
	const listings = listingsResult.data.map(
		({
			description,
			listing_source,
			listing_image,
			listing_status,
			listing_hidden,
			...listing
		}) => {
			const status = currentStatus(listing_status);
			return {
				...listing,
				condition: detectCondition(`${listing.title ?? ''}\n${description ?? ''}`),
				sources: listing_source,
				image: [...listing_image].sort((a, b) => a.position - b.position)[0]?.url ?? null,
				status: status?.status ?? 'new',
				viewingAt: status?.viewing_at ?? null,
				notInterested: listing_hidden !== null
			};
		}
	);

	// The latest run per source, for a small "source health" note (spec 5).
	const latestRuns = new Map<string, { finished_at: string | null; errors: string | null }>();
	for (const run of runsResult.data ?? []) {
		if (!latestRuns.has(run.source)) latestRuns.set(run.source, run);
	}
	const failingSources = [...latestRuns.entries()]
		.filter(([, run]) => run.errors)
		.map(([source]) => source);

	return {
		listings,
		preferences: preferencesResult.data,
		failingSources,
		weightsSaved: url.searchParams.has('weights-saved')
	};
};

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
		redirect(303, '/?weights-saved');
	}
};
