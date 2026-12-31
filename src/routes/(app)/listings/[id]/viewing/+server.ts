import { error, json } from '@sveltejs/kit';
import { tellOtherMember } from '#lib/server/status-notices.ts';
import { loadRatings, loadViewingState, saveViewingChange } from '#lib/server/viewing.ts';
import { parseViewingChange } from '#lib/viewing.ts';
import type { RequestHandler } from './$types';

/**
 * The checklist and notes, or the ratings, as they are now, for the page to follow the other member's phone,
 * and one change at a time from the page's queue (issue #193, spec 7.15). Not
 * a form action: the page saves again by itself when the connection is back.
 */
export const GET: RequestHandler = async ({ locals, params, url }) => {
	// `?ratings`: asked for on the page's last step only.
	const state = url.searchParams.has('ratings')
		? await loadRatings(locals.supabase, params.id)
		: await loadViewingState(locals.supabase, params.id);
	if (!state) error(500, 'failed');
	return json(state, { headers: { 'cache-control': 'private, no-store' } });
};

/** The member left the checklist: what they noted there is told now, as one (spec 7.4). */
export const PUT: RequestHandler = ({ locals, params, url }) => {
	if (!locals.user) error(401, 'Not signed in');
	tellOtherMember(url.origin, params.id, { done: true });
	return new Response(null, { status: 204 });
};

export const POST: RequestHandler = async ({ request, locals, params, url }) => {
	if (!locals.user) error(401, 'Not signed in');
	const parsed = parseViewingChange(await request.json().catch(() => null));
	// The page shows why, and keeps the text for the member to change.
	if (!parsed.ok) return json({ problem: parsed.problem }, { status: 422 });
	const saved = await saveViewingChange(
		locals.supabase,
		{ userId: locals.user.id },
		params.id,
		parsed.change
	);
	if (saved === 'failed') error(500, 'failed');
	if (saved !== 'saved') return json({ theirs: saved.theirs }, { status: 409 });
	if (parsed.change.type === 'note') tellOtherMember(url.origin, params.id);
	// Null when only the reading failed: the page keeps what it shows.
	return json({ state: await loadViewingState(locals.supabase, params.id) });
};
