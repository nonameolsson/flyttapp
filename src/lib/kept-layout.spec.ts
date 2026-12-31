import { describe, expect, it } from 'vitest';
import { dropKeptLayouts, layoutKey, parseKeptLayout, type KeptLayout } from '#lib/kept-layout.ts';

const kept: KeptLayout = {
	rooms: '[]',
	room: 1,
	ticks: { 1: ['a'] },
	aside: [],
	all: [{ a: { x: 0.1, y: 0.2, turn: 90 }, b: null }],
	shown: 0
};

describe('a kept layout', () => {
	it('comes back in the same rooms only', () => {
		expect(parseKeptLayout(JSON.stringify(kept), '[]')).toEqual(kept);
		expect(parseKeptLayout(JSON.stringify(kept), '[1]')).toBeNull();
		expect(parseKeptLayout('{"room":', '[]')).toBeNull();
		expect(parseKeptLayout(null, '[]')).toBeNull();
	});

	it('is removed without the rest', () => {
		const all = new Map([
			[layoutKey('x', 'plan'), '1'],
			['other', '2']
		]);
		dropKeptLayouts({
			length: all.size,
			key: (i) => [...all.keys()][i],
			removeItem: (key) => void all.delete(key)
		});
		expect([...all.keys()]).toEqual(['other']);
	});
});
