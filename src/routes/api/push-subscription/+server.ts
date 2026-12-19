import { error } from '@sveltejs/kit';
import { isValidTimeZone } from '#lib/alerts.ts';
import type { RequestHandler } from './$types';

/**
 * Saves or removes the push subscription of the signed-in member's current
 * browser (spec 7.4). The settings page calls this after the browser
 * subscribes or unsubscribes.
 */

const text = (value: unknown, max: number): string | null =>
	typeof value === 'string' && value.length > 0 && value.length <= max ? value : null;

const httpsUrl = (value: unknown): string | null => {
	const url = text(value, 2000);
	return url?.startsWith('https://') ? url : null;
};

async function body(request: Request): Promise<Record<string, unknown>> {
	try {
		const data: unknown = await request.json();
		if (data && typeof data === 'object') return data as Record<string, unknown>;
	} catch {
		// Falls through to the error below.
	}
	error(400, 'Expected a JSON object');
}

/** Body: { endpoint, keys: { p256dh, auth }, timeZone? } (a PushSubscription's JSON). */
export const POST: RequestHandler = async ({ request, locals }) => {
	if (!locals.user) error(401, 'Not signed in');
	const data = await body(request);
	const keys = (data.keys ?? {}) as Record<string, unknown>;
	const endpoint = httpsUrl(data.endpoint);
	const p256dh = text(keys.p256dh, 200);
	const auth = text(keys.auth, 100);
	if (!endpoint || !p256dh || !auth) error(400, 'Invalid subscription');

	const { error: saveError } = await locals.supabase.rpc('save_push_subscription', {
		p_endpoint: endpoint,
		p_p256dh: p256dh,
		p_auth: auth
	});
	if (saveError) {
		console.error('Saving the push subscription failed', saveError);
		error(500, 'Saving failed');
	}

	// Quiet hours follow the member's own clock.
	const timeZone = text(data.timeZone, 100);
	if (timeZone && isValidTimeZone(timeZone)) {
		const { error: zoneError } = await locals.supabase
			.from('user_preferences')
			.update({ time_zone: timeZone })
			.eq('user_id', locals.user.id);
		if (zoneError) console.error('Saving the time zone failed', zoneError);
	}

	return new Response(null, { status: 204 });
};

/** Body: { endpoint }. */
export const DELETE: RequestHandler = async ({ request, locals }) => {
	if (!locals.user) error(401, 'Not signed in');
	const endpoint = httpsUrl((await body(request)).endpoint);
	if (!endpoint) error(400, 'Invalid endpoint');

	const { error: deleteError } = await locals.supabase
		.from('push_subscription')
		.delete()
		.eq('endpoint', endpoint);
	if (deleteError) {
		console.error('Removing the push subscription failed', deleteError);
		error(500, 'Removing failed');
	}
	return new Response(null, { status: 204 });
};
