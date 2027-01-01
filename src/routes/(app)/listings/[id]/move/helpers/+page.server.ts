import { error, fail, redirect } from '@sveltejs/kit';
import { resolve } from '$app/paths';
import { formText } from '#lib/form.ts';
import {
	endsTooEarly,
	HELPER_LINK_DAYS,
	longerUntil,
	parseHelperLinkForm,
	suggestedUntil
} from '#lib/helper-link.ts';
import { addDays } from '#lib/move-plan.ts';
import { getLocale } from '#lib/paraglide/runtime.js';
import { todayIn } from '#lib/queues.ts';
import type { Actions, PageServerLoad } from './$types';

/** As the database counts the days of a link. */
const today = () => todayIn('Europe/Stockholm');

/** A link for those who help with the move, and the links made (spec 7.19). */
export const load: PageServerLoad = async ({ locals, params, url }) => {
	const [listing, plan, preview] = await Promise.all([
		locals.supabase
			.from('listing')
			.select('id, title, address, type')
			.eq('id', params.id)
			.maybeSingle(),
		locals.supabase
			.from('move_plan')
			.select('id, move_in_on')
			.eq('listing_id', params.id)
			.maybeSingle(),
		locals.supabase.rpc('preview_helper_page', { p_listing_id: params.id })
	]);
	// An invalid id is not a server error.
	if (listing.error?.code === '22P02') error(404, 'Not found');
	if (listing.error || plan.error || preview.error) error(500, 'The links could not be loaded');
	if (!listing.data) error(404, 'Not found');
	// The boxes belong to the plan, which is made first.
	if (!plan.data || !preview.data)
		redirect(303, resolve('/(app)/listings/[id]/move', { id: params.id }));

	const { id: planId, move_in_on: moveOn } = plan.data;

	const links = await locals.supabase
		.from('helper_link')
		.select('id, token, label, language, created_at, expires_at, revoked_at')
		.eq('plan_id', planId)
		.order('created_at', { ascending: false });
	if (links.error) error(500, 'The links could not be loaded');
	// Counted by the database, one link at a time: rows fetched to be counted
	// here would stop at the API's row limit.
	const views = await Promise.all(
		links.data.map((link) =>
			locals.supabase
				.from('helper_link_view')
				.select('viewed_at', { count: 'exact' })
				.eq('helper_link_id', link.id)
				.order('viewed_at', { ascending: false })
				.limit(1)
		)
	);
	if (views.some((view) => view.error)) error(500, 'The links could not be loaded');

	const from = today();
	return {
		listing: listing.data,
		payload: preview.data,
		moveOn,
		days: {
			first: from,
			last: addDays(from, HELPER_LINK_DAYS.max),
			suggested: suggestedUntil(moveOn, from)
		},
		links: links.data.map(({ token, ...link }, i) => {
			const lastDay = todayIn('Europe/Stockholm', new Date(link.expires_at));
			return {
				...link,
				lastDay,
				early: endsTooEarly(lastDay, moveOn, from),
				longer: longerUntil(lastDay, moveOn, from),
				url: new URL(`/helpers/${token}`, url.origin).href,
				views: { count: views[i].count ?? 0, last: views[i].data?.[0]?.viewed_at ?? null }
			};
		}),
		created: url.searchParams.get('new'),
		language: getLocale()
	};
};

export const actions: Actions = {
	create: async ({ request, locals, params }) => {
		const { ok, values } = parseHelperLinkForm(await request.formData(), today());
		if (!ok) return fail(400, { problem: 'until' as const, values });

		const { data: id, error: createError } = await locals.supabase.rpc('create_helper_link', {
			p_listing_id: params.id,
			p_until: values.until,
			p_language: values.language,
			p_label: values.label
		});
		if (createError) {
			const gone = createError.message === 'not_found';
			if (!gone) console.error('Making a helper link failed', createError.code);
			return fail(gone ? 400 : 500, {
				problem: gone ? ('gone' as const) : ('failed' as const),
				values
			});
		}
		// A reload must not make a second link.
		redirect(303, `${resolve('/(app)/listings/[id]/move/helpers', { id: params.id })}?new=${id}`);
	},

	extend: async ({ request, locals }) => {
		const form = await request.formData();
		const id = formText(form, 'id');
		const { error: extendError } = await locals.supabase.rpc('extend_helper_link', {
			p_link_id: id,
			p_until: formText(form, 'until')
		});
		if (extendError) {
			console.error('Extending a helper link failed', extendError.code);
			return fail(500, { linkError: id });
		}
		return { extended: id };
	},

	revoke: async ({ request, locals }) => {
		const id = formText(await request.formData(), 'id');
		const { error: revokeError } = await locals.supabase
			.from('helper_link')
			.update({ revoked_at: new Date().toISOString() })
			.eq('id', id)
			.is('revoked_at', null);
		if (revokeError) {
			console.error('Revoking a helper link failed', revokeError.code);
			return fail(500, { linkError: id });
		}
		return { revoked: id };
	},

	remove: async ({ request, locals }) => {
		const id = formText(await request.formData(), 'id');
		const { error: deleteError } = await locals.supabase.from('helper_link').delete().eq('id', id);
		if (deleteError) {
			console.error('Deleting a helper link failed', deleteError.code);
			return fail(500, { linkError: id });
		}
		return { removed: id };
	}
};
