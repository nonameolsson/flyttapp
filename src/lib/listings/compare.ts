/** Side-by-side compare of saved listings (spec 7.3). Pure, so it is tested. */

/** At most this many listings fit side by side on a phone. */
export const COMPARE_MAX = 3;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** At most this many homes go into one shared list (spec 7.3). */
export const PICK_MAX = 20;

/** The listing ids in `?ids=a,b,c`: valid, unique, in order, at most three. */
export function parseCompareIds(value: string | null): string[] {
	return parseIds(value, COMPARE_MAX);
}

/** The homes picked in the saved view, to compare or to share as a list. */
export function parsePickedIds(value: string | null): string[] {
	return parseIds(value, PICK_MAX);
}

function parseIds(value: string | null, max: number): string[] {
	const ids: string[] = [];
	for (const part of (value ?? '').split(',')) {
		const id = part.trim().toLowerCase();
		if (UUID.test(id) && !ids.includes(id)) ids.push(id);
		if (ids.length === max) break;
	}
	return ids;
}

/** The feed's URL parameter with the listings picked to compare. */
export const COMPARE_PARAM = 'compare';

/** Writes the picked listings into a copy of the feed's query. */
export function comparePicksToUrl(
	params: Pick<URLSearchParams, 'toString'>,
	picked: readonly string[]
): URLSearchParams {
	const next = new URLSearchParams(params.toString());
	if (picked.length > 0) next.set(COMPARE_PARAM, picked.join(','));
	else next.delete(COMPARE_PARAM);
	return next;
}

/** Adds or removes an id from the picked set; adding past the limit does nothing. */
export function togglePicked(picked: readonly string[], id: string): string[] {
	if (picked.includes(id)) return picked.filter((p) => p !== id);
	return picked.length < PICK_MAX ? [...picked, id] : [...picked];
}

/**
 * Which columns hold the best value of a row, to mark them: the highest or
 * the lowest. None when fewer than two values are known or all are equal.
 */
export function bestColumns(
	values: readonly (number | null | undefined)[],
	better: 'high' | 'low'
): Set<number> {
	const known = values.filter((v): v is number => typeof v === 'number');
	if (known.length < 2 || known.every((v) => v === known[0])) return new Set();
	const best = better === 'high' ? Math.max(...known) : Math.min(...known);
	return new Set(values.flatMap((v, i) => (v === best ? [i] : [])));
}
