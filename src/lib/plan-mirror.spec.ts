import { describe, expect, it } from 'vitest';
import { homeModel } from '#lib/plan-model.ts';
import type { PlanReading } from '#lib/plan-reading.ts';
import {
	mirrorMaterials,
	mirrorMeasure,
	mirrorPlace,
	mirrorReading,
	mirrorTurn,
	turnIf
} from './plan-mirror.ts';

const reading: PlanReading = {
	kind: 'flat',
	scale: { ax: 0.1003, ay: 0.9, bx: 0.3337, by: 0.9, length_cm: 300 },
	rooms: [
		{ name: 'Kök', x1: 0.1234, y1: 0.1, x2: 0.4567, y2: 0.5 },
		{ name: 'Balkong', x1: 0.4667, y1: 0.1, x2: 0.5891, y2: 0.4 }
	],
	doors: [{ x: 0.4617, y: 0.2 }],
	furniture: null,
	wardrobes: [{ name: 'Kök', x1: 0.13, y1: 0.11, x2: 0.19, y2: 0.2 }],
	windows: [{ x1: 0.2001, y1: 0.1, x2: 0.3019, y2: 0.1 }],
	north: 90,
	ratio: 1.5
};

describe('a mirrored plan', () => {
	it('is exactly as it was when it is mirrored again', () => {
		expect(mirrorReading(mirrorReading(reading))).toEqual(reading);
		for (const turn of [0, 1, 90, 359]) expect(mirrorTurn(mirrorTurn(turn))).toBe(turn);
		for (let i = 0; i <= 10_000; i += 7) {
			const place = { x: i / 10_000, y: 0.25, turn: i % 360 };
			expect(mirrorPlace(mirrorPlace(place))).toEqual(place);
		}
		const measure = { room: 'Kök', x: 0.2901, y: 0.3, width_cm: 300 };
		expect(mirrorMeasure(mirrorMeasure(measure))).toEqual(measure);
		expect(mirrorMeasure({ room: 'Kök', x: null })).toEqual({ room: 'Kök', x: null });
		const materials = {
			rooms: [{ x: 0.2901, y: 0.3, floor: null, wall: null }],
			kitchen: {
				fronts: '#ffffff',
				top: '#000000',
				units: [{ x1: 0.13, y1: 0.1, x2: 0.3, y2: 0.2 }]
			}
		};
		expect(mirrorMaterials(mirrorMaterials(materials))).toEqual(materials);
	});

	it('has left where right was, with its rooms the right way round', () => {
		const { rooms, doors, north } = mirrorReading(reading);
		expect(rooms[0]).toEqual({ name: 'Kök', x1: 0.5433, y1: 0.1, x2: 0.8766, y2: 0.5 });
		expect(doors[0].x).toBe(0.5383);
		expect(north).toBe(270);
	});

	it('is the same home in 3D, seen in a mirror', () => {
		const made = ({ rooms, doors, wardrobes, windows }: PlanReading) =>
			homeModel(rooms, doors, 1500, 1.5, wardrobes ?? [], windows ?? [])!;
		const [one, other] = [made(reading), made(mirrorReading(reading))];
		expect(other.passages.length).toBe(one.passages.length);
		expect(other.panes.length).toBe(one.panes.length);
		const [hole, flipped] = [one.passages[0], other.passages[0]];
		expect(flipped.x1).toBeCloseTo(15 - hole.x2, 3);
		expect(flipped.rooms).toEqual([...hole.rooms].reverse());
	});
});

describe('turnIf', () => {
	it('turns only a mirrored drawing, and leaves nothing as nothing', () => {
		expect(turnIf(true)<number | null>(90, mirrorTurn)).toBe(270);
		expect(turnIf(false)<number | null>(90, mirrorTurn)).toBe(90);
		expect(turnIf(true)<number | null>(null, mirrorTurn)).toBeNull();
	});
});
