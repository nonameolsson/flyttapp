import { error, json } from '@sveltejs/kit';
import { parseInspectionChange } from '#lib/inspection.ts';
import { loadInspection, saveInspectionChange } from '#lib/server/inspection.ts';
import type { RequestHandler } from './$types';

/**
 * The inspection as it is now, for the page to follow the other member's phone,
 * and one change at a time from the page's queue (issue #224, spec 7.19). Not a
 * form action: the page saves again by itself when the connection is back.
 */
export const GET: RequestHandler = async ({ locals, params }) => {
	const state = await loadInspection(locals.supabase, params.id);
	if (state === 'failed') error(500, 'failed');
	if (!state) error(404, 'Not found');
	return json(state, { headers: { 'cache-control': 'private, no-store' } });
};

export const POST: RequestHandler = async ({ request, locals, params }) => {
	if (!locals.user) error(401, 'Not signed in');
	const parsed = parseInspectionChange(await request.json().catch(() => null));
	// The page shows why, and keeps the text for the member to change.
	if (!parsed.ok) return json({ problem: parsed.problem }, { status: 422 });
	const saved = await saveInspectionChange(locals.supabase, params.id, parsed.change);
	if (saved === 'failed') error(500, 'failed');
	if (saved === 'full') return json({ problem: 'full' }, { status: 422 });
	if (saved !== 'saved') return json({ theirs: saved.theirs }, { status: 409 });
	// Null when only the reading failed: the page keeps what it shows.
	const state = await loadInspection(locals.supabase, params.id);
	return json({ state: state === 'failed' ? null : state });
};
