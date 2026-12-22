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

/**
 * Fetching: run a fetch now, pause or resume a source (issue #120), and read
 * the history (the runs come from the layout).
 */

/** Every source a fetch can run: the adapters and the landlords' vacancy pages. */
function sourceNames(landlords: Landlord[]): string[] {
	return [
		...ADAPTERS.map((adapter) => adapter.name),
		...landlords.filter((l) => l.vacancy_url && !hasAdapter(l.id)).map((l) => l.id)
	];
}

export const load: PageServerLoad = async ({ locals }) => {
	await requireAdmin(locals);
	const [landlords, pauses] = await Promise.all([
		loadLandlords(locals.supabase),
		locals.supabase.rpc('admin_source_pauses')
	]);
	if (pauses.error) console.error('Admin: loading paused sources failed', pauses.error.message);
	return { sources: sourceNames(landlords), landlords, paused: pauses.data ?? [] };
};

/** The posted source, if a fetch can run it. */
async function knownSource(locals: App.Locals, form: FormData): Promise<string | null> {
	const source = formText(form, 'source');
	const known = sourceNames(await loadLandlords(locals.supabase));
	return known.includes(source) ? source : null;
}

export const actions: Actions = {
	/** Fetches every source, or one, now. Alerts wait for the next run. */
	fetch: async ({ request, locals }) => {
		await requireAdmin(locals);
		const source = formText(await request.formData(), 'source');
		const known = sourceNames(await loadLandlords(locals.supabase));
		if (source !== '' && !known.includes(source)) {
			return fail(400, { fetchError: m.error_generic(), fetchSource: source });
		}
		const startedAt = Date.now();
		try {
			const results = await fetchListings(createAdminClient(), source || undefined);
			return { fetched: { results, seconds: Math.round((Date.now() - startedAt) / 100) / 10 } };
		} catch (err) {
			console.error('Admin fetch failed', err);
			return fail(500, {
				fetchError: err instanceof Error ? err.message : String(err),
				fetchSource: source || null
			});
		}
	},

	/** Pauses a source, so no fetch asks it until it is resumed. */
	pause: async ({ request, locals }) => {
		await requireAdmin(locals);
		const form = await request.formData();
		const source = await knownSource(locals, form);
		if (!source) return fail(400, { pauseError: true });
		const { error } = await locals.supabase.rpc('admin_pause_source', {
			p_source: source,
			p_reason: formText(form, 'reason').slice(0, 500) || null
		});
		if (error) {
			console.error('Admin: pausing a source failed', error.message);
			return fail(500, { pauseError: true });
		}
		return { paused: source };
	},

	/** Lets a paused source run again from the next fetch. */
	resume: async ({ request, locals }) => {
		await requireAdmin(locals);
		// A source that is no longer known (a landlord's page was removed) can still be resumed.
		const source = formText(await request.formData(), 'source');
		if (!source) return fail(400, { pauseError: true });
		const { error } = await locals.supabase.rpc('admin_resume_source', { p_source: source });
		if (error) {
			console.error('Admin: resuming a source failed', error.message);
			return fail(500, { pauseError: true });
		}
		return { resumed: source };
	}
};
