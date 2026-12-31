import { error, fail, redirect } from '@sveltejs/kit';
import { resolve } from '$app/paths';
import { formText } from '#lib/form.ts';
import { floorPlansOf } from '#lib/listings/floor-plans.ts';
import { MODEL_LINK_DAYS, parseModelLinkForm } from '#lib/model-link.ts';
import { getLocale } from '#lib/paraglide/runtime.js';
import type { Actions, PageServerLoad } from './$types';

/** Sharing the home in 3D by link, and the links made (spec 7.21). */
export const load: PageServerLoad = async ({ locals, params, url }) => {
	const [listing, links] = await Promise.all([
		locals.supabase
			.from('listing')
			.select('id, title, address, type, listing_source (floor_plans:raw_payload->floorPlans)')
			.eq('id', params.id)
			.maybeSingle(),
		locals.supabase
			.from('model_link')
			.select('id, token, name, language, show_ad, created_at, expires_at, revoked_at')
			.eq('listing_id', params.id)
			.order('created_at', { ascending: false })
	]);
	// An invalid id is not a server error.
	if (listing.error?.code === '22P02') error(404, 'Not found');
	if (listing.error || links.error) error(500, 'Shared 3D views could not be loaded');
	if (!listing.data) error(404, 'Not found');

	const { listing_source, ...home } = listing.data;
	const plans = floorPlansOf(home.id, listing_source);
	const wanted = Number(url.searchParams.get('plan') ?? 1) - 1;
	const open = plans[wanted] ? wanted : 0;
	const plan = plans[open] ?? null;

	const [preview, views] = await Promise.all([
		plan
			? locals.supabase.rpc('preview_model', { p_listing_id: home.id, p_plan_url: plan.url })
			: { data: null, error: null },
		// Counted by the database, one link at a time: rows fetched to be counted
		// here would stop at the API's row limit.
		Promise.all(
			links.data.map((link) =>
				locals.supabase
					.from('model_link_view')
					.select('viewed_at', { count: 'exact' })
					.eq('model_link_id', link.id)
					.order('viewed_at', { ascending: false })
					.limit(1)
			)
		)
	]);
	if (preview.error || views.some((view) => view.error)) {
		error(500, 'Shared 3D views could not be loaded');
	}
	return {
		listing: home,
		open,
		plan,
		model: preview.data,
		links: links.data.map(({ token, ...link }, i) => ({
			...link,
			url: new URL(`/3d/${token}`, url.origin).href,
			views: { count: views[i].count ?? 0, last: views[i].data?.[0]?.viewed_at ?? null }
		})),
		created: url.searchParams.get('new'),
		language: getLocale(),
		days: MODEL_LINK_DAYS
	};
};

export const actions: Actions = {
	create: async ({ request, locals, params, url }) => {
		const parsed = parseModelLinkForm(await request.formData());
		const { values } = parsed;
		if (!parsed.ok) return fail(400, { problem: parsed.problem, values });

		const { data: id, error: createError } = await locals.supabase.rpc('create_model_link', {
			p_listing_id: params.id,
			p_plan_url: parsed.plan,
			p_ratio: parsed.ratio,
			p_name: values.name,
			p_greeting: values.greeting,
			p_days: parsed.days,
			p_language: values.language,
			p_show_ad: values.ad
		});
		if (createError) {
			const gone = ['not_found', 'invalid_model_link'].includes(createError.message);
			if (!gone) console.error('Sharing a 3D view failed', createError.code);
			return fail(gone ? 400 : 500, {
				problem: gone ? ('gone' as const) : ('failed' as const),
				values
			});
		}
		// A reload must not make a second link.
		const page = resolve('/(app)/listings/[id]/furniture/share', { id: params.id });
		const plan = Number(url.searchParams.get('plan')) || 1;
		redirect(303, `${page}?plan=${plan}&new=${id}`);
	},

	revoke: async ({ request, locals }) => {
		const id = formText(await request.formData(), 'id');
		const { error: revokeError } = await locals.supabase
			.from('model_link')
			.update({ revoked_at: new Date().toISOString() })
			.eq('id', id)
			.is('revoked_at', null);
		if (revokeError) {
			console.error('Revoking a 3D link failed', revokeError.code);
			return fail(500, { linkError: id });
		}
		return { revoked: id };
	},

	remove: async ({ request, locals }) => {
		const id = formText(await request.formData(), 'id');
		const { error: deleteError } = await locals.supabase.from('model_link').delete().eq('id', id);
		if (deleteError) {
			console.error('Deleting a 3D link failed', deleteError.code);
			return fail(500, { linkError: id });
		}
		return { removed: id };
	}
};
