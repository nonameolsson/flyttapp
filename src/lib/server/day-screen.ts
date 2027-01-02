import type { SupabaseClient } from '@supabase/supabase-js';
import type { DayContact, DayState } from '#lib/day-screen.ts';
import { progress } from '#lib/inspection.ts';
import { notThen, withRoute } from '#lib/invite.ts';
import { loadFurnishingState } from '#lib/server/plan-print.ts';
import type { Database } from '#lib/supabase/database.types.ts';

type Client = SupabaseClient<Database>;

const TASKS =
	'id, kind, title, due_on, at_time, assignee_id, home_of, note, done_at, contact_id, contact:move_contact (id, name, phone, email, role)';

/**
 * Moving day as the household has planned it (spec 7.19), with the member's own
 * client: row-level security keeps it to the household. Null without a plan,
 * undefined when it could not be read.
 */
export async function loadDay(
	supabase: Client,
	listingId: string
): Promise<DayState | null | undefined> {
	const plan = await supabase
		.from('move_plan')
		.select('id, move_in_on, new_address')
		.eq('listing_id', listingId)
		.maybeSingle();
	// An invalid id is no listing, and so has no plan.
	if (plan.error?.code === '22P02') return null;
	if (plan.error) {
		console.error('Loading a move for its day failed', plan.error.message);
		return undefined;
	}
	if (!plan.data) return null;
	const { id, move_in_on: moveOn, new_address: newAddress } = plan.data;
	const [tasks, parts, people, boxes, inspection, sources, jobs, invite, weather] =
		await Promise.all([
			supabase.from('move_task').select(TASKS).eq('plan_id', id).order('created_at').order('id'),
			supabase
				.from('move_part')
				.select(
					'id, kind, name, day, starts_at, ends_at, town, street, parking, floor, lift, needed'
				)
				.eq('plan_id', id)
				.order('created_at')
				.order('id'),
			supabase
				.from('move_helper')
				.select(
					'id, name, move_helper_part (part_id, day, stays_from, stays_until, here_at, late_to)'
				)
				.eq('plan_id', id)
				.eq('declined', false)
				.order('created_at'),
			supabase.from('moving_box').select('out_at, in_at, done_as').eq('plan_id', id),
			supabase
				.from('move_in_inspection')
				.select('inspection_room (condition)')
				.eq('listing_id', listingId)
				.maybeSingle(),
			supabase
				.from('listing_source')
				.select('floor_plans:raw_payload->floorPlans')
				.eq('listing_id', listingId),
			supabase
				.from('move_job')
				.select('id, part_id, name, needed, move_helper_job (helper_id)')
				.eq('plan_id', id)
				.order('created_at')
				.order('id'),
			supabase.from('move_invite').select('van_url').eq('plan_id', id).maybeSingle(),
			supabase.rpc('move_forecasts', { p_listing_id: listingId })
		]);
	// A day without its times or people would look as if there were none.
	const failed = tasks.error ?? parts.error ?? people.error;
	if (failed || !tasks.data || !parts.data || !people.data) {
		console.error('Loading moving day failed', failed?.code, failed?.message);
		return undefined;
	}
	for (const { error } of [boxes, inspection, sources, jobs, invite, weather])
		if (error) console.error('Loading a part of moving day failed', error.code, error.message);

	const contacts = new Map<string, DayContact>();
	for (const { contact, kind, title, home_of } of tasks.data)
		if (contact && !contacts.has(contact.id))
			contacts.set(contact.id, { ...contact, about: { kind, title, home_of } });
	return {
		moveOn,
		newAddress,
		tasks: tasks.data.map(({ contact, ...task }) => ({ ...task, contact_id: contact?.id ?? null })),
		parts: withRoute(parts.data).map((part) => {
			const coming = people.data.flatMap(({ id, name, move_helper_part }) =>
				move_helper_part
					// A yes to another day is no yes to this one.
					.filter(({ part_id, day }) => part_id === part.id && day === part.day)
					.map(({ stays_from: from, stays_until: until, here_at, late_to }) => ({
						id,
						name,
						stay: { from, until },
						here_at,
						late_to
					}))
					// They can come only when it is not on, since it was moved.
					.filter(({ stay }) => !notThen(part, stay))
			);
			return {
				...part,
				coming,
				forecast: weather.data?.[part.id] ?? null,
				jobs: jobs.data
					?.filter(({ part_id }) => part_id === part.id)
					.map(({ id, name, needed, move_helper_job }) => ({
						id,
						name,
						needed,
						who: coming
							.filter((one) => move_helper_job.some(({ helper_id }) => helper_id === one.id))
							.map((one) => one.name)
					}))
			};
		}),
		contacts: [...contacts.values()],
		boxes: boxes.data && {
			count: boxes.data.length,
			out: boxes.data.filter((box) => box.out_at).length,
			in: boxes.data.filter((box) => box.in_at).length,
			done: boxes.data.filter((box) => box.done_as).length
		},
		inspection: inspection.data && progress(inspection.data.inspection_room),
		print: (await loadFurnishingState(supabase, listingId, sources.data ?? [])).state === 'ready',
		van: invite.data?.van_url ?? null
	};
}
