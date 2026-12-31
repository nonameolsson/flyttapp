import { describe, expect, it } from 'vitest';
import type { Room } from '#lib/furniture.ts';
import {
	COLOURS,
	looksOf,
	materialsFrom,
	materialsPrompt,
	mergeMaterials,
	parseMaterials,
	type Materials,
	type MaterialsAnswer
} from './plan-materials.ts';

const rooms: Room[] = [
	{ name: 'Kök', x1: 0, y1: 0, x2: 0.4, y2: 0.5 },
	{ name: 'Sovrum', x1: 0.5, y1: 0, x2: 1, y2: 0.5 }
];
const size = { width: 1000, height: 500 };
const oak = { kind: 'wood' as const, colour: '#C9A273' };
const white = { kind: 'paint' as const, colour: '#ffffff' };
const answer = (more: Partial<MaterialsAnswer> = {}): MaterialsAnswer => ({
	rooms: [{ room: 2, floor: oak, walls: white }],
	kitchen: null,
	...more
});

describe('materialsPrompt', () => {
	it('numbers the rooms with their pixels and the photos', () => {
		const text = JSON.stringify(
			materialsPrompt({ picture: new Uint8Array(1), mediaType: 'image/png', size }, rooms, [
				'https://example.com/1.jpg'
			])
		);
		expect(text).toContain('2. Sovrum (500,0 to 1000,250)');
		expect(text).toContain('Photo 1:');
	});
});

describe('materialsFrom', () => {
	it('puts each look in the middle of its room', () => {
		expect(materialsFrom(answer(), rooms, size).rooms).toEqual([
			{ x: 0.75, y: 0.25, floor: { kind: 'wood', colour: '#c9a273' }, wall: white }
		]);
	});

	it('leaves out unknown rooms, a room named twice and colours that are none', () => {
		const wrong = { kind: 'wood' as const, colour: 'light oak' };
		const read = materialsFrom(
			answer({
				rooms: [
					{ room: 0, floor: oak, walls: null },
					{ room: 3, floor: oak, walls: null },
					{ room: 1, floor: wrong, walls: null },
					{ room: 2, floor: wrong, walls: white },
					{ room: 2, floor: oak, walls: null }
				]
			}),
			rooms,
			size
		);
		expect(read.rooms).toEqual([{ x: 0.75, y: 0.25, floor: null, wall: white }]);
	});

	it('gives the worktops as shares of the drawing, turned the right way', () => {
		const units = [
			{ x1: 400, y1: 50, x2: 0, y2: 0 },
			{ x1: 5, y1: 5, x2: 5, y2: 9 }
		];
		const kitchen = { fronts: '#FFFFFF', worktop: '#333333', units };
		expect(materialsFrom(answer({ kitchen }), rooms, size).kitchen).toEqual({
			fronts: '#ffffff',
			top: '#333333',
			units: [{ x1: 0, y1: 0, x2: 0.4, y2: 0.1 }]
		});
		expect(
			materialsFrom(answer({ kitchen: { ...kitchen, fronts: 'white' } }), rooms, size).kitchen
		).toBeNull();
	});
});

describe('parseMaterials', () => {
	const kept: Materials = {
		rooms: [{ x: 0.75, y: 0.25, floor: null, wall: white }],
		kitchen: { fronts: '#ffffff', top: '#333333', units: [{ x1: 0, y1: 0, x2: 0.4, y2: 0.1 }] }
	};
	it('takes what it gave', () => {
		expect(parseMaterials(JSON.parse(JSON.stringify(kept)))).toEqual(kept);
	});
	it.each([
		null,
		{},
		{ rooms: [1], kitchen: null },
		{ rooms: [{ x: 2, y: 0, floor: null, wall: null }], kitchen: null },
		{ rooms: [{ x: 0, y: 0, floor: { kind: 'lava', colour: '#ffffff' }, wall: null }] },
		{ rooms: [], kitchen: { fronts: '#ffffff', top: 'red', units: [] } },
		{ rooms: [], kitchen: { ...kept.kitchen, units: [{ x1: 1, y1: 0, x2: 0, y2: 1 }] } }
	])('refuses %j', (value) => {
		expect(parseMaterials(value)).toBeNull();
	});
});

describe('looksOf', () => {
	it('follows a room that is moved, renamed or listed elsewhere', () => {
		const materials = materialsFrom(answer(), rooms, size);
		const corrected = [{ ...rooms[1], name: 'Kontor', x1: 0.45 }, rooms[0]];
		const looks = looksOf(corrected, materials);
		expect(looks[0].floor?.kind).toBe('wood');
		expect(looks[1]).toEqual({ floor: null, wall: null });
	});
});

describe('mergeMaterials', () => {
	const look = (x: number, colour: string) => ({
		x,
		y: 0.25,
		floor: null,
		wall: { kind: 'paint' as const, colour }
	});
	const kitchen = { fronts: '#ffffff', top: '#333333', units: [] };
	const saved: Materials = { rooms: [look(0.2, '#111111'), look(0.7, '#222222')], kitchen };

	it('replaces only the rooms that were changed, by where they are', () => {
		const merged = mergeMaterials(saved, { rooms: [look(0.75, '#333333')], kitchen: null }, rooms);
		expect(merged).toEqual({ rooms: [look(0.75, '#333333'), look(0.2, '#111111')], kitchen });
	});
	it('keeps a room that is set to unknown, or the AI would fill it in again', () => {
		const unknown = { x: 0.2, y: 0.25, floor: null, wall: null };
		const merged = mergeMaterials(null, { rooms: [unknown], kitchen: null }, rooms);
		expect(parseMaterials(JSON.parse(JSON.stringify(merged)))).toEqual(merged);
	});
	it('takes the new kitchen, also without worktops', () => {
		const none = { ...kitchen, top: '#444444' };
		expect(mergeMaterials(saved, { rooms: [], kitchen: none }, rooms).kitchen).toEqual(none);
	});
});

describe('COLOURS', () => {
	it('are written as they are kept', () => {
		for (const colour of Object.values(COLOURS)) expect(colour).toMatch(/^#[0-9a-f]{6}$/);
	});
});
