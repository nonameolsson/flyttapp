import { fail } from '@sveltejs/kit';
import { formText } from '#lib/form.ts';
import { m } from '#lib/paraglide/messages.js';
import { requireAdmin } from '#lib/server/admin.ts';
import { loadLandlords } from '#lib/server/landlords.ts';
import { fetchListings } from '#lib/server/operations.ts';
import { ADAPTERS } from '#lib/server/sources/index.ts';
import { createAdminClient } from '#lib/server/supabase.ts';
import type { Actions, PageServerLoad } from './$types';

/** Fetching: run a fetch now and read the history (the runs come from the layout). */

export const load: PageServerLoad = async ({ locals }) => {
	await requireAdmin(locals);
	return {
		sources: ADAPTERS.map((adapter) => adapter.name),
		landlords: await loadLandlords(locals.supabase)
	};
};

export const actions: Actions = {
	/** Fetches every source, or one, now. Alerts wait for the next run. */
	fetch: async ({ request, locals }) => {
		await requireAdmin(locals);
		const source = formText(await request.formData(), 'source');
		if (source !== '' && !ADAPTERS.some((adapter) => adapter.name === source)) {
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
