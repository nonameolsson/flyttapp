import type { SupabaseClient } from '@supabase/supabase-js';
import type { ItemChange, MoveItem } from '#lib/move-lists.ts';
import type { Database } from '#lib/supabase/database.types.ts';

/**
 * The shared lists for a move (issue #394, spec 7.19), always with the member's
 * own client: RLS keeps the rows to the household, and the database says who
 * ticked what.
 */

type Client = SupabaseClient<Database>;

const COLUMNS =
	'id, list, name, quantity, price, sold_for, link, room, needed, how, assignee_id, note, created_at, done_at, done_by, furniture_id, from_friends, brought_by, furniture (width_cm, depth_cm), bringer:move_helper (name)';

export async function loadItems(supabase: Client, planId: string): Promise<MoveItem[] | null> {
	const { data, error } = await supabase
		.from('move_item')
		.select(COLUMNS)
		.eq('plan_id', planId)
		.order('created_at')
		.order('id');
	if (error) console.error('Loading the lists for a move failed', error.code, error.message);
	return data;
}

/** How many pieces of furniture nobody has decided about; null when it could not be read. */
export async function loadUndecided(supabase: Client): Promise<number | null> {
	const { count, error } = await supabase
		.from('furniture')
		.select('id', { count: 'exact', head: true })
		.is('choice', null);
	if (error) console.error('Counting undecided furniture failed', error.code, error.message);
	return error ? null : (count ?? 0);
}

/**
 * Saves one change, which carries only what the member changed. Sending the same
 * change again changes nothing, so an answer that was lost does no harm. A
 * change to a thing the other member has removed has nothing to change.
 */
export async function saveItemChange(
	supabase: Client,
	planId: string,
	change: ItemChange
): Promise<'saved' | 'full' | 'failed'> {
	const failed = (what: string, error: { code?: string; message: string }) => {
		console.error(`${what} failed`, error.code, error.message);
		return 'failed' as const;
	};
	const { id, list, name, tick, remove, ...details } = change;
	const row = () => supabase.from('move_item');

	if (remove) {
		const { error } = await row().delete().eq('id', id).eq('plan_id', planId);
		return error ? failed('Removing a thing from a list', error) : 'saved';
	}

	let isNew = false;
	if (list && name) {
		const { data, error } = await row()
			.upsert(
				{ id, plan_id: planId, list, name, ...details },
				{ onConflict: 'id', ignoreDuplicates: true }
			)
			.select('id');
		if (error?.message.includes('too_many_items')) return 'full';
		if (error) return failed('Adding a thing to a list', error);
		// Otherwise it was added before, by a request whose answer was lost.
		isNew = data.length > 0;
	}

	const fields = { ...(name ? { name } : {}), ...details };
	if (!isNew && Object.keys(fields).length > 0) {
		const { error } = await row().update(fields).eq('id', id).eq('plan_id', planId);
		if (error) return failed('Saving a thing on a list', error);
	}

	if (tick) {
		const ticked = row().update({ done_at: tick.at }).eq('id', id).eq('plan_id', planId);
		// The first tick counts, and taking one back spares a newer one.
		const { error } = await (tick.at
			? ticked.is('done_at', null)
			: tick.was
				? ticked.lte('done_at', tick.was)
				: ticked);
		if (error) return failed('Ticking a thing on a list', error);
	}
	return 'saved';
}
