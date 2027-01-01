import { fail } from '@sveltejs/kit';
import { GITHUB_ISSUES_TOKEN } from '$app/env/private';
import { databaseErrorMessage } from '#lib/errors.ts';
import { formText } from '#lib/form.ts';
import {
	isFetched,
	landlordId,
	parseLandlordForm,
	type Landlord,
	type LandlordErrors
} from '#lib/landlords.ts';
import { m } from '#lib/paraglide/messages.js';
import { requestAdapter, type AdapterRequest } from '#lib/server/adapter-issue.ts';
import { requireAdmin } from '#lib/server/admin.ts';
import { loadLandlords } from '#lib/server/landlords.ts';
import type { Actions, PageServerLoad } from './$types';

/**
 * The landlord catalog (spec 7.10): admins add, edit and remove the landlords
 * households can turn on per search area, and add or decline the landlords
 * households suggest. Every load and action checks the admin role; the
 * database functions check it again.
 */

export const load: PageServerLoad = async ({ locals }) => {
	await requireAdmin(locals);

	const [landlords, usage, suggestions, vacancyPages] = await Promise.all([
		loadLandlords(locals.supabase),
		locals.supabase.rpc('admin_landlord_usage'),
		locals.supabase.rpc('admin_landlord_suggestions'),
		locals.supabase.rpc('admin_vacancy_pages')
	]);
	if (usage.error) console.error('Loading landlord usage failed', usage.error.message);
	if (suggestions.error) console.error('Loading suggestions failed', suggestions.error.message);
	// Before its migration is applied the function is missing.
	if (vacancyPages.error) console.error('Loading vacancy pages failed', vacancyPages.error.message);

	return {
		landlords,
		usage: usage.data ?? {},
		suggestions: suggestions.data ?? [],
		// Changes on vacancy pages that brought no new listing (issue #51), so
		// the reader can be improved.
		vacancyPages: vacancyPages.data ?? {}
	};
};

/** The form values, sent back with errors so the admin does not retype them. */
function values(form: FormData) {
	return {
		name: formText(form, 'name'),
		municipality: formText(form, 'municipality'),
		website: formText(form, 'website'),
		vacancy_url: formText(form, 'vacancy_url'),
		queue: formText(form, 'queue'),
		queue_url: formText(form, 'queue_url'),
		queue_renew_months: formText(form, 'queue_renew_months'),
		queue_costs: formText(form, 'queue_costs')
	};
}

/**
 * Asks Claude for an adapter (a GitHub issue) for a landlord that was just
 * added and cannot be fetched yet. Null when it can already be fetched.
 */
async function adapterFor(landlord: Landlord): Promise<AdapterRequest | null> {
	if (isFetched(landlord)) return null;
	return requestAdapter(landlord, GITHUB_ISSUES_TOKEN);
}

const none: LandlordErrors = {};
const badName: LandlordErrors = { name: true };

export const actions: Actions = {
	/** Adds a landlord (no id) or edits one (id). */
	save: async ({ request, locals }) => {
		await requireAdmin(locals);
		const form = await request.formData();
		const existing = formText(form, 'id');
		const key = existing || 'new';
		const parsed = parseLandlordForm(form);
		if (!parsed.ok) {
			return fail(400, { key, errors: parsed.errors, values: values(form) });
		}
		const { name, municipality, website, vacancy_url, queue } = parsed.value;
		const id = existing || landlordId(name);
		if (!id) {
			return fail(400, { key, errors: badName, values: values(form) });
		}
		const { error } = await locals.supabase.rpc('admin_save_landlord', {
			p_id: id,
			p_name: name,
			p_municipality: municipality,
			p_website: website,
			p_new: !existing,
			p_vacancy_url: vacancy_url,
			p_queue: queue,
			p_queue_url: parsed.value.queue_url,
			p_queue_renew_months: parsed.value.queue_renew_months,
			p_queue_costs: parsed.value.queue_costs
		});
		if (error) {
			return fail(400, {
				key,
				errors: none,
				values: values(form),
				error: databaseErrorMessage(error.message)
			});
		}
		const adapter = existing
			? null
			: await adapterFor({ id, name, municipality, website, vacancy_url });
		return { key, saved: name, adapter };
	},

	remove: async ({ request, locals }) => {
		await requireAdmin(locals);
		const form = await request.formData();
		const id = formText(form, 'id');
		const { error } = await locals.supabase.rpc('admin_remove_landlord', { p_id: id });
		if (error) return fail(400, { key: id, error: m.error_generic() });
		return { removed: formText(form, 'name') };
	},

	/** Adds a suggested landlord to the catalog, or links it to one already there. */
	addSuggestion: async ({ request, locals }) => {
		await requireAdmin(locals);
		const form = await request.formData();
		const suggestion = formText(form, 'suggestion');
		const key = `suggestion-${suggestion}`;
		const existing = formText(form, 'existing');

		if (existing) {
			const { error } = await locals.supabase.rpc('admin_add_suggested_landlord', {
				p_suggestion: suggestion,
				p_id: existing,
				p_name: '',
				p_municipality: '',
				p_website: null,
				p_existing: true
			});
			if (error) return fail(400, { key, error: databaseErrorMessage(error.message) });
			return { suggestionAdded: true };
		}

		const parsed = parseLandlordForm(form);
		if (!parsed.ok) return fail(400, { key, errors: parsed.errors, values: values(form) });
		const { name, municipality, website } = parsed.value;
		const id = landlordId(name);
		if (!id) {
			return fail(400, { key, errors: badName, values: values(form) });
		}
		const { error } = await locals.supabase.rpc('admin_add_suggested_landlord', {
			p_suggestion: suggestion,
			p_id: id,
			p_name: name,
			p_municipality: municipality,
			p_website: website,
			p_existing: false
		});
		if (error) {
			return fail(400, {
				key,
				errors: none,
				values: values(form),
				error: databaseErrorMessage(error.message)
			});
		}
		const adapter = await adapterFor({ id, name, municipality, website });
		return { suggestionAdded: true, adapter };
	},

	/** Asks Claude for an adapter for a landlord already in the catalog. */
	requestAdapter: async ({ request, locals }) => {
		await requireAdmin(locals);
		const id = formText(await request.formData(), 'id');
		const landlord = (await loadLandlords(locals.supabase)).find((l) => l.id === id);
		if (!landlord || isFetched(landlord)) return fail(400, { key: id, error: m.error_generic() });
		return { key: id, adapter: await requestAdapter(landlord, GITHUB_ISSUES_TOKEN) };
	},

	declineSuggestion: async ({ request, locals }) => {
		await requireAdmin(locals);
		const suggestion = formText(await request.formData(), 'suggestion');
		const { error } = await locals.supabase.rpc('admin_decline_landlord_suggestion', {
			p_suggestion: suggestion
		});
		if (error) return fail(400, { key: `suggestion-${suggestion}`, error: m.error_generic() });
		return { suggestionDeclined: true };
	}
};
