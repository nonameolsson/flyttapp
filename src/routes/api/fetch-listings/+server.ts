import { timingSafeEqual } from 'node:crypto';
import { error, json } from '@sveltejs/kit';
import { FETCH_SECRET } from '$app/env/private';
import { createAdminClient } from '#lib/server/supabase.ts';
import { sendAlerts, type AlertRunResult } from '#lib/server/alerts.ts';
import { vapidDetails, webPushSender } from '#lib/server/push.ts';
import { runSources } from '#lib/server/sources/index.ts';
import type { RequestHandler } from './$types';

/**
 * Fetches listings from every source (spec 5). Called hourly by a Supabase
 * scheduled job (pg_cron + pg_net, see supabase/README.md) with
 * `Authorization: Bearer <FETCH_SECRET>`. Kept behind this one endpoint so the
 * trigger can move to Vercel cron later without code changes.
 *
 * After fetching it sends push alerts for new listings (spec 7.4); this also
 * sends alerts held during quiet hours, so it runs even if every source failed.
 */

// Every source runs in one call, with pauses between requests (Boio): allow
// up to a minute, the most Vercel's Hobby plan allows without fluid compute.
export const config = { maxDuration: 60 };

function authorized(header: string | null, secret: string): boolean {
	const expected = Buffer.from(`Bearer ${secret}`);
	const given = Buffer.from(header ?? '');
	return given.length === expected.length && timingSafeEqual(given, expected);
}

export const POST: RequestHandler = async ({ request, url }) => {
	if (!FETCH_SECRET || FETCH_SECRET.length < 32) {
		error(503, 'Fetching is not set up (FETCH_SECRET is missing or shorter than 32 characters).');
	}
	if (!authorized(request.headers.get('authorization'), FETCH_SECRET)) {
		error(401, 'Unauthorized');
	}

	const admin = createAdminClient();
	const results = await runSources(admin);
	const failed = results.filter((result) => result.error);
	for (const result of failed) console.error(`Fetching ${result.source} failed: ${result.error}`);

	let alerts: AlertRunResult | { error: string } | null = null;
	const vapid = vapidDetails(url.origin);
	if (vapid) {
		try {
			alerts = await sendAlerts(admin, webPushSender(vapid));
		} catch (err) {
			const message = err instanceof Error ? err.message : String(err);
			console.error('Sending alerts failed', message);
			alerts = { error: message.slice(0, 1000) };
		}
	}

	return json(
		{ results, alerts },
		{ status: results.length > 0 && failed.length === results.length ? 502 : 200 }
	);
};
