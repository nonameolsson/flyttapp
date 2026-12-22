import { OVERPASS_URL } from '$app/env/private';
import type { OverpassElement } from '#lib/places.ts';
import { USER_AGENT } from './sources/types.ts';

/**
 * OpenStreetMap's Overpass API, for default places (spec 7.8) and what is
 * around a home (spec 7.18). The public server is shared by everyone, so the
 * answers are saved and few are asked for at a time.
 */

const PUBLIC_SERVER = 'https://overpass-api.de/api/interpreter';

/** A request's time limit: `max`, or less so that it ends by `deadline`. */
export function timeLimit(max: number, deadline?: number): AbortSignal {
	const left = deadline === undefined ? max : deadline - Date.now();
	return AbortSignal.timeout(Math.max(1_000, Math.min(max, left)));
}

export async function queryOverpass<T extends OverpassElement>(
	query: string,
	options: { deadline?: number; fetcher?: typeof fetch } = {}
): Promise<T[]> {
	const { deadline, fetcher = fetch } = options;
	const response = await fetcher(OVERPASS_URL ?? PUBLIC_SERVER, {
		method: 'POST',
		headers: {
			'content-type': 'application/x-www-form-urlencoded',
			accept: 'application/json',
			'user-agent': USER_AGENT
		},
		body: new URLSearchParams({ data: query }),
		signal: timeLimit(30_000, deadline)
	});
	if (!response.ok) throw new Error(`Overpass answered HTTP ${response.status}`);
	const body = (await response.json()) as { elements?: T[]; remark?: string };
	// A query that ran out of time or memory answers 200 with what it had so far.
	if (body.remark?.includes('error'))
		throw new Error(`Overpass stopped early: ${body.remark.slice(0, 200)}`);
	return body.elements ?? [];
}
