import { createHash } from 'node:crypto';
import { error, json } from '@sveltejs/kit';
import { parseItemChange } from '#lib/move-lists.ts';
import { loadItems, loadUndecided, saveItemChange } from '#lib/server/move-lists.ts';
import { planOf } from '#lib/server/moving-boxes.ts';
import type { RequestHandler } from './$types';

/**
 * The lists as they are now, for the page to follow the other member's phone,
 * and one change at a time from the page's queue (issue #394, spec 7.19), as the
 * moving boxes do it.
 */

async function plan(locals: App.Locals, listingId: string): Promise<string> {
	const id = await planOf(locals.supabase, listingId);
	if (id === undefined) error(500, 'failed');
	if (!id) error(404, 'Not found');
	return id;
}

/** Asked every few seconds: a page that has it all already gets no body. */
export const GET: RequestHandler = async ({ locals, params, request }) => {
	const planId = await plan(locals, params.id);
	const [items, undecided] = await Promise.all([
		loadItems(locals.supabase, planId),
		loadUndecided(locals.supabase)
	]);
	if (!items) error(500, 'failed');
	const body = JSON.stringify({ items, undecided });
	const etag = `"${createHash('sha256').update(body).digest('base64url')}"`;
	const headers = { 'cache-control': 'private, no-store', etag };
	// A server on the way may mark it as weak when it compresses the answer.
	if (request.headers.get('if-none-match')?.replace(/^W\//, '') === etag)
		return new Response(null, { status: 304, headers });
	return new Response(body, { headers: { ...headers, 'content-type': 'application/json' } });
};

export const POST: RequestHandler = async ({ request, locals, params }) => {
	if (!locals.user) error(401, 'Not signed in');
	const parsed = parseItemChange(await request.json().catch(() => null));
	if (!parsed.ok) return json({ problem: parsed.problem }, { status: 422 });
	const planId = await plan(locals, params.id);
	const saved = await saveItemChange(locals.supabase, planId, parsed.change);
	if (saved === 'failed') error(500, 'failed');
	if (saved === 'full') return json({ problem: 'full' }, { status: 422 });
	// Null when only the reading failed: the page then asks again.
	const [items, undecided] = await Promise.all([
		loadItems(locals.supabase, planId),
		loadUndecided(locals.supabase)
	]);
	return json({ items, undecided });
};
