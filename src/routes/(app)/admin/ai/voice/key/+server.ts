import { json } from '@sveltejs/kit';
import { requireAdmin } from '#lib/server/admin.ts';
import { temporaryVoiceKey } from '#lib/server/soniox.ts';
import type { RequestHandler } from './$types';

/** A key for one connection from the voice test page straight to Soniox. */
export const POST: RequestHandler = async ({ locals }) => {
	await requireAdmin(locals);
	const result = await temporaryVoiceKey();
	const headers = { 'cache-control': 'no-store' };
	if (!result.ok) return json({ problem: result.reason }, { status: 503, headers });
	return json({ key: result.key }, { headers });
};
