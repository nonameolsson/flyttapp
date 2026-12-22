import { error, json } from '@sveltejs/kit';
import { newestSeen } from '#lib/changelog/entries.ts';
import { SHIPPED_ANCHORS } from '#lib/changelog/shipped.ts';
import type { RequestHandler } from './$types';

/** The newest changelog entry the signed-in member has seen, on any device (spec 7.16). */
async function seenBy(locals: App.Locals, userId: string): Promise<string | null> {
	const { data, error: readError } = await locals.supabase
		.from('profile')
		.select('changelog_seen')
		.eq('id', userId)
		.single();
	if (readError) {
		console.error('Reading the seen changelog entry failed', readError.message);
		error(500, 'Could not read what was seen');
	}
	return data.changelog_seen;
}

/** Asked when the app comes back on screen with something marked as new. */
export const GET: RequestHandler = async ({ locals }) => {
	if (!locals.user) error(401, 'Not signed in');
	const seen = await seenBy(locals, locals.user.id);
	return json({ anchors: SHIPPED_ANCHORS, seen }, { headers: { 'cache-control': 'no-store' } });
};

/**
 * Body: { anchor }, the newest entry a device has seen. It only moves the
 * account's mark forward: a device that was away, or runs an older version of
 * the app, never brings back what was read elsewhere.
 */
export const POST: RequestHandler = async ({ request, locals }) => {
	if (!locals.user) error(401, 'Not signed in');
	const data = (await request.json().catch(() => null)) as { anchor?: unknown } | null;
	const anchor = data?.anchor;
	if (typeof anchor !== 'string' || !SHIPPED_ANCHORS.includes(anchor)) {
		error(400, 'Expected the address of a changelog entry');
	}

	const seen = await seenBy(locals, locals.user.id);
	if (newestSeen(SHIPPED_ANCHORS, [seen, anchor]) !== seen) {
		const { error: updateError } = await locals.supabase
			.from('profile')
			.update({ changelog_seen: anchor })
			.eq('id', locals.user.id);
		if (updateError) {
			console.error('Saving the seen changelog entry failed', updateError.message);
			error(500, 'Could not save what was seen');
		}
	}
	return new Response(null, { status: 204 });
};
