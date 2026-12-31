import { describe, expect, it } from 'vitest';
import {
	bestColumns,
	parseCompareIds,
	parsePickedIds,
	PICK_MAX,
	togglePicked,
	COMPARE_PARAM,
	comparePicksToUrl
} from './compare.ts';

const a = '11111111-1111-4111-8111-111111111111';
const b = '22222222-2222-4222-8222-222222222222';
const c = '33333333-3333-4333-8333-333333333333';
const d = '44444444-4444-4444-8444-444444444444';

describe('parseCompareIds', () => {
	it('keeps valid, unique ids in order, at most three', () => {
		expect(parseCompareIds(`${b},nope,${a},${b},${c},${d}`)).toEqual([b, a, c]);
	});
	it('handles a missing value', () => {
		expect(parseCompareIds(null)).toEqual([]);
	});
});

describe('parsePickedIds', () => {
	it('keeps more than a comparison takes', () => {
		expect(parsePickedIds(`${a},${b},${c},${d},nope`)).toEqual([a, b, c, d]);
	});
});

describe('togglePicked', () => {
	it('adds and removes', () => {
		expect(togglePicked([a], b)).toEqual([a, b]);
		expect(togglePicked([a, b], a)).toEqual([b]);
	});
	it('goes past three, for a shared list, and stops at its limit', () => {
		expect(togglePicked([a, b, c], d)).toEqual([a, b, c, d]);
		const full = Array.from({ length: PICK_MAX }, (_, i) => String(i));
		expect(togglePicked(full, a)).toEqual(full);
	});
});

describe('bestColumns', () => {
	it('marks the lowest or highest', () => {
		expect([...bestColumns([9000, 7500, null], 'low')]).toEqual([1]);
		expect([...bestColumns([60, 72, 72], 'high')]).toEqual([1, 2]);
	});
	it('marks nothing when values tie or are unknown', () => {
		expect(bestColumns([5, 5], 'low').size).toBe(0);
		expect(bestColumns([5, null], 'low').size).toBe(0);
	});
});

describe('comparePicksToUrl', () => {
	const A = '11111111-1111-4111-8111-111111111111';
	const B = '22222222-2222-4222-8222-222222222222';

	it('keeps the picked listings beside the other filters, and reads them back', () => {
		const url = comparePicksToUrl(new URLSearchParams('view=saved'), [A, B]);
		expect(url.get('view')).toBe('saved');
		expect(parseCompareIds(url.get(COMPARE_PARAM))).toEqual([A, B]);
		expect(comparePicksToUrl(url, []).toString()).toBe('view=saved');
	});
});
