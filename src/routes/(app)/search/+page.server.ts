import { error, fail } from '@sveltejs/kit';
import { FEED_LISTING_LIMIT } from '#lib/listings/feed.ts';
import { currentStatus } from '#lib/listings/status.ts';
import { parseSearchForm } from '#lib/preferences.ts';
import { describeAction, describeAvailable } from '#lib/server/describe-wishes.ts';
import { parseWeightOverrides } from '#lib/wishes/describe.ts';
import type { CountedListing } from '#lib/wishes/wishes.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	const [{ data: preferences }, describe, listings] = await Promise.all([
		locals.supabase.from('user_preferences').select('*').eq('user_id', locals.user!.id).single(),
		describeAvailable(locals),
		loadCounted(locals.supabase)
	]);
	if (!preferences) error(500, 'Preferences missing');

	return { preferences, describe, listings };
};

/**
 * The homes the feed would list, with only what the limits look at, so the
 * page can say how many are shown. A nicety: null when they could not be read.
 */
async function loadCounted(supabase: App.Locals['supabase']): Promise<CountedListing[] | null> {
	const { data, error: listingsError } = await supabase
		.from('listing')
		.select(
			`rent_sek, utilities_sek, lat, lng, position_looked_up, rooms, size_m2, balcony, garden,
			build_year, renovation_year, available_from, available_to, contract_type, first_seen_at,
			listing_status (status, changed_at), listing_hidden (hidden_at)`
		)
		.is('removed_at', null)
		.order('first_seen_at', { ascending: false })
		.limit(FEED_LISTING_LIMIT);
	if (listingsError) {
		console.error('Counting listings for the wishes failed', listingsError.message);
		return null;
	}
	return data
		.filter((row) => row.listing_hidden === null)
		.map((row) => ({
			...row,
			title: null,
			condition: null,
			status: currentStatus(row.listing_status)?.status ?? 'new'
		}));
}

/** The typed values, so a rejected form keeps what the user wrote. */
function typedValues(form: FormData): Record<string, string> {
	const values: Record<string, string> = {};
	for (const [key, value] of form) {
		if (typeof value === 'string') values[key] = value;
	}
	return values;
}

export const actions: Actions = {
	/**
	 * The search wishes. The page submits it without reloading. A field that is
	 * wrong is sent back; the others are saved all the same.
	 */
	save: async ({ request, locals }) => {
		const form = await request.formData();
		const parsed = parseSearchForm(form);
		// Weights come along only when a proposal from a description was used (issue #158).
		const weights = parseWeightOverrides(form);
		if (!weights) return fail(400, { weightsError: true, values: typedValues(form) });

		const { error: saveError } = await locals.supabase
			.from('user_preferences')
			.update({ ...parsed.value, ...weights })
			.eq('user_id', locals.user!.id);
		if (saveError) {
			console.error('Saving search wishes failed', saveError);
			return fail(500, { saveFailed: true, values: typedValues(form) });
		}
		if (!parsed.ok) return fail(400, { errors: parsed.errors, values: typedValues(form) });
		return { saved: true };
	},

	/** Reads a description into a proposal for the form; saves nothing (issue #158). */
	describe: async ({ request, locals }) => describeAction(locals, await request.formData())
};
