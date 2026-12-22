import { OVERPASS_URL } from '$app/env/private';
import type { OverpassElement } from '#lib/places.ts';
import { USER_AGENT } from './sources/types.ts';

/**
 * OpenStreetMap's Overpass API, for default places (spec 7.8) and what is
 * around a home (spec 7.18). The public servers are shared by everyone, so the
 * answers are saved and few are asked for at a time.
 */

/** Asked in order: the next one only when the one before did not answer. */
const PUBLIC_SERVERS = [
	// Open to any project, without a key.
	'https://overpass.private.coffee/api/interpreter',
	// Open to any project too, on one small machine; at most four questions at
	// a time, and never the same one twice in a row.
	'https://ovp.dresel.systems/api/interpreter',
	// Meant for the OpenStreetMap community, and often overloaded.
	'https://overpass-api.de/api/interpreter'
];
/** Too little time to be worth asking another server. */
const MIN_ATTEMPT_MS = 2_000;

/** A request's time limit: `max`, or less so that it ends by `deadline`. */
export function timeLimit(max: number, deadline?: number): AbortSignal {
	const left = deadline === undefined ? max : deadline - Date.now();
	return AbortSignal.timeout(Math.max(1_000, Math.min(max, left)));
}

type OverpassAnswer<T> = { elements?: T[]; remark?: string };

async function ask<T extends OverpassElement>(
	server: string,
	query: string,
	signal: AbortSignal,
	fetcher: typeof fetch
): Promise<T[]> {
	const response = await fetcher(server, {
		method: 'POST',
		headers: {
			'content-type': 'application/x-www-form-urlencoded',
			accept: 'application/json',
			'user-agent': USER_AGENT
		},
		body: new URLSearchParams({ data: query }),
		signal
	});
	if (!response.ok) throw new Error(`answered HTTP ${response.status}`);
	const text = await response.text();
	let body: OverpassAnswer<T>;
	try {
		body = JSON.parse(text) as OverpassAnswer<T>;
	} catch {
		// A broken or overloaded server can answer 200 with an error page.
		const reason = /<strong[^>]*>Error<\/strong>:\s*([^<]+)/.exec(text)?.[1].trim();
		throw new Error(
			`answered with something other than JSON${reason ? ` (${reason.slice(0, 200)})` : ''}`
		);
	}
	// A query that ran out of time or memory answers 200 with what it had so far.
	if (body.remark?.includes('error'))
		throw new Error(`stopped early: ${body.remark.slice(0, 200)}`);
	return body.elements ?? [];
}

/**
 * Asks OVERPASS_URL when it is set, otherwise the public servers in turn.
 * Fails only when none answered, with what each of them said.
 */
export async function queryOverpass<T extends OverpassElement>(
	query: string,
	options: { deadline?: number; fetcher?: typeof fetch } = {}
): Promise<T[]> {
	const { deadline, fetcher = fetch } = options;
	const servers = OVERPASS_URL ? [OVERPASS_URL] : PUBLIC_SERVERS;
	const failures: string[] = [];
	for (const [i, server] of servers.entries()) {
		const left = deadline === undefined ? Infinity : deadline - Date.now();
		if (i > 0 && left < MIN_ATTEMPT_MS) break;
		// A server that hangs leaves the ones after it their share of the time.
		// Whole milliseconds: AbortSignal.timeout() refuses a fraction.
		const share = Math.floor(left / (servers.length - i));
		try {
			return await ask<T>(server, query, timeLimit(Math.min(30_000, share), deadline), fetcher);
		} catch (err) {
			const message = err instanceof Error ? err.message : String(err);
			failures.push(`Overpass (${new URL(server).host}) ${message}`);
		}
	}
	throw new Error(failures.join('; '));
}
