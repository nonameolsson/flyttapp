import { error, json } from '@sveltejs/kit';
import { parseBoxChange } from '#lib/moving-boxes.ts';
import { loadBoxes, planOf, saveBoxChange } from '#lib/server/moving-boxes.ts';
import type { RequestHandler } from './$types';

/**
 * The boxes as they are now, for the page to follow the other member's phone,
 * and one change at a time from the page's queue (issue #354, spec 7.19). Not a
 * form action: the page saves again by itself when the connection is back.
 */

async function plan(locals: App.Locals, listingId: string): Promise<string> {
	const id = await planOf(locals.supabase, listingId);
	if (id === undefined) error(500, 'failed');
	if (!id) error(404, 'Not found');
	return id;
}

export const GET: RequestHandler = async ({ locals, params }) => {
	const state = await loadBoxes(locals.supabase, await plan(locals, params.id));
	if (!state) error(500, 'failed');
	return json(state, { headers: { 'cache-control': 'private, no-store' } });
};

export const POST: RequestHandler = async ({ request, locals, params }) => {
	if (!locals.user) error(401, 'Not signed in');
	const parsed = parseBoxChange(await request.json().catch(() => null));
	// The page shows why, and keeps the text for the member to change.
	if (!parsed.ok) return json({ problem: parsed.problem }, { status: 422 });
	const planId = await plan(locals, params.id);
	const saved = await saveBoxChange(locals.supabase, planId, parsed.change);
	if (saved === 'failed') error(500, 'failed');
	if (saved === 'full') return json({ problem: 'full' }, { status: 422 });
	if (typeof saved === 'object') return json({ theirs: saved.theirs }, { status: 409 });
	// Null when only the reading failed: the page keeps what it shows.
	const state = await loadBoxes(locals.supabase, planId);
	// The page keeps the text once it sees that the box is not in the state.
	if (saved === 'gone' && !state) error(500, 'failed');
	// The page gives the box a new number, past those it has not sent yet.
	if (saved === 'taken') return json({ taken: true, state }, { status: 409 });
	return json({ state });
};
