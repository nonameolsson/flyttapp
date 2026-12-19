import { fail } from '@sveltejs/kit';
import { formText } from '#lib/form.ts';
import { hasAdapter, type Landlord } from '#lib/landlords.ts';
import { m } from '#lib/paraglide/messages.js';
import { requireAdmin } from '#lib/server/admin.ts';
import { loadLandlords } from '#lib/server/landlords.ts';
import { fetchListings } from '#lib/server/operations.ts';
import { ADAPTERS } from '#lib/server/sources/index.ts';
import { createAdminClient } from '#lib/server/supabase.ts';
import type { Actions, PageServerLoad } from './$types';

/** Fetching: run a fetch now and read the history (the runs come from the layout). */

/** Every source a fetch can run: the adapters and the landlords' vacancy pages. */
function sourceNames(landlords: Landlord[]): string[] {
	return [
		...ADAPTERS.map((adapter) => adapter.name),
		...landlords.filter((l) => l.vacancy_url && !hasAdapter(l.id)).map((l) => l.id)
	];
}

export const load: PageServerLoad = async ({ locals }) => {
	await requireAdmin(locals);
	const landlords = await loadLandlords(locals.supabase);
	return { sources: sourceNames(landlords), landlords };
};

export const actions: Actions = {
	/** Fetches every source, or one, now. Alerts wait for the next run. */
	fetch: async ({ request, locals }) => {
		await requireAdmin(locals);
		const source = formText(await request.formData(), 'source');
		const known = sourceNames(await loadLandlords(locals.supabase));
		if (source !== '' && !known.includes(source)) {
			return fail(400, { fetchError: m.error_generic() });
		}
		const startedAt = Date.now();
		try {
			const results = await fetchListings(createAdminClient(), source || undefined);
			return { fetched: { results, seconds: Math.round((Date.now() - startedAt) / 100) / 10 } };
		} catch (err) {
			console.error('Admin fetch failed', err);
			return fail(500, { fetchError: err instanceof Error ? err.message : String(err) });
		}
	}
};
