import { describe, expect, it } from 'vitest';
import {
	dropKeptOpenings,
	openingsKey,
	parseKeptOpenings,
	type KeptOpenings
} from '#lib/kept-openings.ts';

const kept: KeptOpenings = {
	began: '{}',
	draft: {
		windows: [{ id: 'window-0', line: { x1: 0.1, y1: 0.2, x2: 0.3, y2: 0.2 }, cm: 120 }],
		doors: [{ id: 'door-1', at: { x: 0.5, y: 0.5 }, was: null, cm: null, isFront: false }],
		rooms: [{ name: 'Kök', x1: 0, y1: 0, x2: 0.5, y2: 0.5 }]
	},
	count: 2
};

describe('parseKeptOpenings', () => {
	it('gives back what was written', () => {
		expect(parseKeptOpenings(JSON.stringify(kept))).toEqual(kept);
	});
	it('is nothing for anything else', () => {
		for (const raw of [null, '', '{', '[]', JSON.stringify({ ...kept, draft: {} })])
			expect(parseKeptOpenings(raw)).toBeNull();
	});
});

it('is removed when signed out, and nothing else is', () => {
	const all = new Map([
		[openingsKey('a', 'b'), ''],
		['layout:a', '']
	]);
	dropKeptOpenings({
		length: all.size,
		key: (i) => [...all.keys()][i] ?? null,
		removeItem: (key) => all.delete(key)
	});
	expect([...all.keys()]).toEqual(['layout:a']);
});
