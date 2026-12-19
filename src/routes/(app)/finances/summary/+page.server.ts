import { error, fail } from '@sveltejs/kit';
import {
	LINK_DAYS,
	parseLinkDays,
	parseSummaryOptions,
	summaryQuery
} from '#lib/finance/finance.ts';
import { buildSummary } from '#lib/finance/summary.ts';
import { formText } from '#lib/form.ts';
import { getLocale } from '#lib/paraglide/runtime.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
	// The layout keeps the locale equal to the user's language, so there is no
	// need to await parent() (which would hold these queries back).
	const options = parseSummaryOptions(url.searchParams, getLocale());

	const [preview, links, views] = await Promise.all([
		locals.supabase.rpc('preview_summary', { p_fields: options.fields, p_rent: options.rent }),
		locals.supabase
			.from('share_link')
			.select('id, token, label, fields, rent_sek, language, created_at, expires_at, revoked_at')
			.order('created_at', { ascending: false }),
		locals.supabase
			.from('share_link_view')
			.select('share_link_id, viewed_at')
			.order('viewed_at', { ascending: false })
	]);
	if (preview.error || !preview.data) {
		console.error('Summary preview failed', preview.error?.message);
		error(500, 'The summary could not be loaded');
	}
	if (links.error || views.error) error(500, 'Share links could not be loaded');

	// Views per link: how many, and the latest.
	const viewsByLink = new Map<string, { count: number; last: string }>();
	for (const view of views.data) {
		const entry = viewsByLink.get(view.share_link_id);
		if (entry) entry.count++;
		else viewsByLink.set(view.share_link_id, { count: 1, last: view.viewed_at });
	}

	return {
		options,
		query: summaryQuery(options),
		doc: buildSummary(preview.data, { locale: options.language }),
		links: links.data.map((link) => ({
			...link,
			url: new URL(`/s/${link.token}`, url.origin).href,
			views: viewsByLink.get(link.id) ?? { count: 0, last: null }
		})),
		linkDays: LINK_DAYS
	};
};

export const actions: Actions = {
	/** A share link for the chosen fields (spec 7.5): expires, can be revoked. */
	share: async ({ request, locals }) => {
		const form = await request.formData();
		const options = parseSummaryOptions(form, formText(form, 'lang') === 'en' ? 'en' : 'sv');
		const label = formText(form, 'label');
		const days = parseLinkDays(formText(form, 'days'));

		const values = { label, days: formText(form, 'days') };
		if (options.fields.length === 0) return fail(400, { shareProblem: 'fields' as const, values });
		if (days === null) return fail(400, { shareProblem: 'days' as const, values });
		if (label.length > 100) return fail(400, { shareProblem: 'label' as const, values });

		const { data: link, error: insertError } = await locals.supabase
			.from('share_link')
			.insert({
				label: label || null,
				fields: options.fields,
				rent_sek: options.rent,
				language: options.language,
				expires_at: new Date(Date.now() + days * 86_400_000).toISOString()
			})
			.select('id')
			.single();
		if (insertError) {
			console.error('Creating a share link failed', insertError.code, insertError.message);
			return fail(500, { shareProblem: 'failed' as const, values });
		}
		return { created: link.id };
	},

	revoke: async ({ request, locals }) => {
		const id = formText(await request.formData(), 'id');
		const { error: revokeError } = await locals.supabase
			.from('share_link')
			.update({ revoked_at: new Date().toISOString() })
			.eq('id', id)
			.is('revoked_at', null);
		if (revokeError) {
			console.error('Revoking a share link failed', revokeError.code, revokeError.message);
			return fail(500, { linkError: id });
		}
		return { revoked: id };
	},

	remove: async ({ request, locals }) => {
		const id = formText(await request.formData(), 'id');
		const { error: deleteError } = await locals.supabase.from('share_link').delete().eq('id', id);
		if (deleteError) {
			console.error('Deleting a share link failed', deleteError.code, deleteError.message);
			return fail(500, { linkError: id });
		}
		return { removed: id };
	}
};
