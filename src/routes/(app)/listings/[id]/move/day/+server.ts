import { createHash } from 'node:crypto';
import { error, json } from '@sveltejs/kit';
import { parseTick, tickedAt } from '#lib/day-screen.ts';
import { loadDay } from '#lib/server/day-screen.ts';
import { planOf } from '#lib/server/moving-boxes.ts';
import type { RequestHandler } from './$types';

/**
 * Moving day as it is now, for the page to follow the other member's phone, and
 * one tick at a time from the page's queue (issue #360, spec 7.19).
 */
export const GET: RequestHandler = async ({ locals, params, request }) => {
	const day = await loadDay(locals.supabase, params.id);
	if (day === undefined) error(500, 'failed');
	if (!day) error(404, 'Not found');
	const body = JSON.stringify({ day });
	const etag = `"${createHash('sha256').update(body).digest('base64url')}"`;
	const headers = { 'cache-control': 'private, no-store', etag };
	// A server on the way may mark it as weak when it compresses the answer.
	if (request.headers.get('if-none-match')?.replace(/^W\//, '') === etag)
		return new Response(null, { status: 304, headers });
	return new Response(body, { headers: { ...headers, 'content-type': 'application/json' } });
};

export const POST: RequestHandler = async ({ request, locals, params }) => {
	if (!locals.user) error(401, 'Not signed in');
	const tick = parseTick(await request.json().catch(() => null));
	if (!tick) return json({ problem: 'invalid' }, { status: 422 });
	const plan = await planOf(locals.supabase, params.id);
	if (plan === undefined) error(500, 'failed');
	if (!plan) error(404, 'Not found');
	// Sent again after a lost answer, or ticked by both: the database keeps the first.
	const at = tick.done ? tickedAt(tick.at, Date.now()) : null;
	const { error: saveError } =
		'task' in tick
			? await locals.supabase
					.from('move_task')
					.update({ done_at: at })
					.eq('id', tick.task)
					.eq('plan_id', plan)
			: await locals.supabase.rpc('set_move_helper_here', {
					p_helper_id: tick.helper,
					p_part_id: tick.part,
					p_here_at: at
				});
	if (saveError) {
		console.error('Saving a tick on moving day failed', saveError.code, saveError.message);
		error(500, 'failed');
	}
	// A task or a friend that is gone is nothing to try again for. Null when only the reading failed.
	return json({ day: (await loadDay(locals.supabase, params.id)) ?? null });
};
