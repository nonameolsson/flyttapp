import { timingSafeEqual } from 'node:crypto';
import { error, json } from '@sveltejs/kit';
import { FETCH_SECRET } from '$app/env/private';
import { createAdminClient } from '#lib/server/supabase.ts';
import { runSources } from '#lib/server/sources/index.ts';
import type { RequestHandler } from './$types';

/**
 * Fetches listings from every source (spec 5). Called hourly by a Supabase
 * scheduled job (pg_cron + pg_net, see supabase/README.md) with
 * `Authorization: Bearer <FETCH_SECRET>`. Kept behind this one endpoint so the
 * trigger can move to Vercel cron later without code changes.
 */

function authorized(header: string | null, secret: string): boolean {
	const expected = Buffer.from(`Bearer ${secret}`);
	const given = Buffer.from(header ?? '');
	return given.length === expected.length && timingSafeEqual(given, expected);
}

export const POST: RequestHandler = async ({ request }) => {
	if (!FETCH_SECRET || FETCH_SECRET.length < 32) {
		error(503, 'Fetching is not set up (FETCH_SECRET is missing or shorter than 32 characters).');
	}
	if (!authorized(request.headers.get('authorization'), FETCH_SECRET)) {
		error(401, 'Unauthorized');
	}

	const results = await runSources(createAdminClient());
	const failed = results.filter((result) => result.error);
	for (const result of failed) console.error(`Fetching ${result.source} failed: ${result.error}`);

	return json({ results }, { status: failed.length === results.length ? 502 : 200 });
};
