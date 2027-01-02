import { error, fail, redirect } from '@sveltejs/kit';
import { resolve } from '$app/paths';
import { VEHICLES } from '#lib/bring.ts';
import { formText } from '#lib/form.ts';
import {
	endsTooEarly,
	HELPER_LINK_DAYS,
	lastUntil,
	longerUntil,
	parseHelperLinkForm,
	suggestedUntil
} from '#lib/helper-link.ts';
import { addDays } from '#lib/move-plan.ts';
import { INVITE_DEFAULTS, keptUntil, lastDayOf, sinceYes, withRoute } from '#lib/invite.ts';
import { photoCounts, SEND_DAYS } from '#lib/memories.ts';
import { changedSince } from '#lib/invite-messages.ts';
import { getLocale } from '#lib/paraglide/runtime.js';
import { todayIn } from '#lib/queues.ts';
import { inviteActions } from '#lib/server/invite-actions.ts';
import type { Actions, PageServerLoad } from './$types';

/** As the database counts the days of a link. */
const today = () => todayIn('Europe/Stockholm');

/** Who helps with the move: the invite, the answers and the links (spec 7.19). */
export const load: PageServerLoad = async ({ locals, params, url }) => {
	const from = today();
	const [listing, plan, preview, asSeen] = await Promise.all([
		locals.supabase
			.from('listing')
			.select('id, title, address, type, area')
			.eq('id', params.id)
			.maybeSingle(),
		locals.supabase
			.from('move_plan')
			.select('id, move_in_on')
			.eq('listing_id', params.id)
			.maybeSingle(),
		locals.supabase.rpc('preview_helper_page', { p_listing_id: params.id }),
		locals.supabase.rpc('preview_move_invite', {
			p_listing_id: params.id,
			p_on: from,
			p_coming: false
		})
	]);
	// An invalid id is not a server error.
	if (listing.error?.code === '22P02') error(404, 'Not found');
	if (listing.error || plan.error || preview.error || asSeen.error)
		error(500, 'The links could not be loaded');
	if (!listing.data) error(404, 'Not found');
	// The boxes belong to the plan, which is made first.
	if (!plan.data || !preview.data)
		redirect(303, resolve('/(app)/listings/[id]/move', { id: params.id }));

	const { id: planId, move_in_on: moveOn } = plan.data;

	const [links, parts, invite, people, heavy, furniture, jobs, items, weather, photos, recap] =
		await Promise.all([
			locals.supabase
				.from('helper_link')
				.select('id, token, label, language, created_at, expires_at, revoked_at')
				.eq('plan_id', planId)
				.order('created_at', { ascending: false }),
			locals.supabase
				.from('move_part')
				.select(
					'id, kind, name, day, starts_at, ends_at, town, street, parking, floor, lift, needed'
				)
				.eq('plan_id', planId)
				.order('created_at'),
			locals.supabase
				.from('move_invite')
				.select(
					'open, show_times, show_addresses, addresses_to, show_names, keep_days, photos, asks, food_question'
				)
				.eq('plan_id', planId)
				.maybeSingle(),
			locals.supabase
				.from('move_helper')
				.select(
					'id, name, message, note, declined, from_link, answered_at, corrected, told_apart, keep_days, brings, brings_own, food, move_helper_part (part_id, day, starts_at, time_known, stays_from, stays_until, here_at, late_to)'
				)
				.eq('plan_id', planId)
				.order('created_at'),
			locals.supabase
				.from('move_heavy')
				.select('id, furniture_id, name, furniture (name, coming)')
				.eq('plan_id', planId)
				.order('created_at'),
			locals.supabase.from('furniture').select('id, name').eq('coming', true).order('name'),
			locals.supabase
				.from('move_job')
				.select('id, part_id, name, note, needed, move_helper_job (helper_id)')
				.eq('plan_id', planId)
				.order('created_at')
				.order('id'),
			locals.supabase
				.from('move_item')
				.select('id, name, quantity, brought_by, from_friends, done_at')
				.eq('plan_id', planId)
				.eq('list', 'buy')
				// What is bought is nothing to ask for; what someone brings still is theirs.
				.or('done_at.is.null,brought_by.not.is.null')
				.order('created_at')
				.order('id'),
			locals.supabase.rpc('move_forecasts', { p_listing_id: params.id }),
			locals.supabase
				.from('move_photo')
				.select('saved_at')
				.eq('plan_id', planId)
				.not('uploaded_at', 'is', null),
			locals.supabase
				.from('move_recap')
				.select('token, expires_at, language')
				.eq('plan_id', planId)
				.gt('expires_at', new Date().toISOString())
				.maybeSingle()
		]);
	if (
		links.error ||
		parts.error ||
		invite.error ||
		people.error ||
		heavy.error ||
		furniture.error ||
		jobs.error ||
		items.error
	)
		error(500, 'The helpers could not be loaded');
	// The page is the same without them.
	if (weather.error) console.error('Loading the weather of a move failed', weather.error.message);
	if (photos.error) console.error('Counting the photos of a move failed', photos.error.message);
	if (recap.error) console.error('Loading the recap of a move failed', recap.error.message);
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

	const { asks, food_question, ...settings } = invite.data ?? {
		...INVITE_DEFAULTS,
		asks: [...VEHICLES],
		food_question: null
	};
	/** When the move is done, which the links are to last until. */
	const lastDay = lastDayOf(moveOn, parts.data);
	return {
		listing: listing.data,
		payload: preview.data,
		moveOn,
		/** Where the new home is, for the part about moving in. */
		town: listing.data.area,
		street: listing.data.address,
		/** The invite as it is today to who just looks. */
		asSeen: asSeen.data,
		settings,
		/** What friends are asked to bring and eat, and what is on the list "To buy". */
		asks,
		foodQuestion: food_question,
		items: items.data.filter((one) => one.from_friends),
		/** All there is left to buy, to choose from. */
		toBuy: items.data.filter((one) => one.done_at === null),
		today: from,
		lastDay,
		/** From the first day of the move friends can have sent some. */
		photos:
			[moveOn, ...parts.data.map(({ day }) => day)].some((day) => day <= from) ||
			photos.data?.length
				? photoCounts(photos.data ?? [])
				: null,
		/** What a thank-you can hold: the page with the photos, or the way to send some. */
		recap: recap.data && {
			url: new URL(`/memories/${recap.data.token}`, url.origin).href,
			until: todayIn('Europe/Stockholm', new Date(recap.data.expires_at)),
			language: recap.data.language
		},
		takesPhotos: settings.photos && from > lastDay && from <= addDays(lastDay, SEND_DAYS),
		parts: withRoute(parts.data).map((part) => ({
			...part,
			forecast: weather.data?.[part.id] ?? null
		})),
		/** As friends see it: not what stays behind. */
		heavy: heavy.data.flatMap(({ id, furniture_id, name, furniture: piece }) =>
			piece && !piece.coming ? [] : [{ id, furniture_id, name: piece?.name ?? name ?? '' }]
		),
		furniture: furniture.data,
		jobs: jobs.data.map(({ move_helper_job, ...job }) => ({
			...job,
			helpers: move_helper_job.map(({ helper_id }) => helper_id)
		})),
		people: people.data.map(({ move_helper_part, ...person }) => ({
			...person,
			parts: move_helper_part.map(({ part_id }) => part_id),
			stays: Object.fromEntries(
				move_helper_part
					.filter(({ stays_from, stays_until }) => stays_from || stays_until)
					.map(({ part_id, stays_from, stays_until }) => [
						part_id,
						{ from: stays_from?.slice(0, 5) ?? null, until: stays_until?.slice(0, 5) ?? null }
					])
			),
			...sinceYes(move_helper_part, parts.data),
			/** Who has come, and who has said that they are late: today only. */
			onDay: move_helper_part
				.filter(({ day, here_at, late_to }) => day === from && (here_at || late_to))
				.map(({ part_id, here_at, late_to }) => ({
					part_id,
					late: here_at ? null : late_to!.slice(0, 5)
				}))
		})),
		/** What a part was when friends said yes to it, for those that have been changed since. */
		changed: changedSince(
			people.data.flatMap((one) => one.move_helper_part),
			parts.data
		),
		/** Which message to begin with, as a notice asks for. */
		message: url.searchParams.get('message'),
		userId: locals.user!.id,
		open: invite.data?.open ?? false,
		keptUntil: keptUntil(
			parts.data,
			moveOn,
			// The first that go: an answer is never kept for longer than it was promised.
			Math.min(settings.keep_days, ...people.data.map((one) => one.keep_days))
		),
		days: {
			first: from,
			last: lastUntil(lastDay, from),
			suggested: suggestedUntil(lastDay, from)
		},
		links: links.data.map(({ token, ...link }, i) => {
			const until = todayIn('Europe/Stockholm', new Date(link.expires_at));
			return {
				...link,
				lastDay: until,
				early: endsTooEarly(until, lastDay, from),
				longer: longerUntil(until, lastDay, from),
				url: new URL(`/helpers/${token}`, url.origin).href,
				views: { count: views[i].count ?? 0, last: views[i].data?.[0]?.viewed_at ?? null }
			};
		}),
		created: url.searchParams.get('new'),
		language: getLocale()
	};
};

export const actions: Actions = {
	...inviteActions,

	create: async ({ request, locals, params }) => {
		// How long it may last is the database's to say, which knows the move's days.
		const first = today();
		const { ok, values } = parseHelperLinkForm(await request.formData(), {
			first,
			last: addDays(first, HELPER_LINK_DAYS.most)
		});
		if (!ok) return fail(400, { problem: 'until' as const, values });

		const { data: id, error: createError } = await locals.supabase.rpc('create_helper_link', {
			p_listing_id: params.id,
			p_until: values.until,
			p_language: values.language,
			p_label: values.label
		});
		if (createError) {
			if (createError.message === 'invalid_helper_link')
				return fail(400, { problem: 'until' as const, values });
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
