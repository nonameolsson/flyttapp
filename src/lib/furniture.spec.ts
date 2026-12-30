import { describe, expect, it } from 'vitest';
import {
	drawingWidthCm,
	firstPlace,
	lengthInCm,
	movedRoom,
	onDrawing,
	parseFurnitureForm,
	parsePlaceChange,
	parseRooms,
	parseScaleForm,
	resizedRoom,
	roomAt,
	roomCm,
	turned
} from './furniture.ts';

function form(fields: Record<string, string>): FormData {
	const data = new FormData();
	for (const [name, value] of Object.entries(fields)) data.set(name, value);
	return data;
}

describe('lengthInCm', () => {
	it('reads lengths as people type them', () => {
		expect(lengthInCm('140', 'cm')).toBe(140);
		expect(lengthInCm('140 cm', 'm')).toBe(140);
		expect(lengthInCm('1,4 m', 'cm')).toBe(140);
		expect(lengthInCm('0.9', 'm')).toBe(90);
		expect(lengthInCm('bred', 'cm')).toBeNull();
		expect(lengthInCm('', 'cm')).toBeNull();
	});
});

describe('parseFurnitureForm', () => {
	it('takes a name and two measurements', () => {
		expect(parseFurnitureForm(form({ name: ' Soffa ', width: '220', depth: '0,95 m' }))).toEqual({
			ok: true,
			value: { name: 'Soffa', width_cm: 220, depth_cm: 95 }
		});
	});

	it('names each field that is wrong', () => {
		expect(parseFurnitureForm(form({ name: '', width: '2', depth: '95' }))).toEqual({
			ok: false,
			errors: { name: true, width: true }
		});
	});
});

describe('the scale', () => {
	const line = { ax: '0.1', ay: '0.9', bx: '0.6', by: '0.9' };

	it('gives the width of the whole drawing', () => {
		const parsed = parseScaleForm(form({ ...line, length: '5' }));
		expect(parsed).toMatchObject({ ok: true, value: { length_cm: 500 } });
		if (parsed.ok) expect(drawingWidthCm(parsed.value, 1.5)).toBeCloseTo(1000);
	});

	it('measures an upright line by the drawing’s height', () => {
		// Twice as wide as high: half the height is a quarter of the width.
		const scale = { ax: 0.5, ay: 0.2, bx: 0.5, by: 0.7, length_cm: 200 };
		expect(drawingWidthCm(scale, 2)).toBeCloseTo(800);
	});

	it('says nothing from a line that is too short', () => {
		const scale = { ax: 0.5, ay: 0.5, bx: 0.51, by: 0.5, length_cm: 100 };
		expect(drawingWidthCm(scale, 1)).toBeNull();
	});

	it('refuses a missing line and a length that cannot be read', () => {
		expect(parseScaleForm(form({ ...line, ax: '', length: '5' }))).toEqual({
			ok: false,
			problem: 'line'
		});
		expect(parseScaleForm(form({ ...line, bx: '0.1', length: '5' }))).toEqual({
			ok: false,
			problem: 'line'
		});
		expect(parseScaleForm(form({ ...line, length: 'fem' }))).toEqual({
			ok: false,
			problem: 'length'
		});
	});
});

describe('placing', () => {
	it('keeps a piece on the drawing and its turn within a full turn', () => {
		expect(onDrawing({ x: -0.2, y: 1.7 })).toEqual({ x: 0, y: 1 });
		expect(turned(345, 15)).toBe(0);
		expect(turned(0, -15)).toBe(345);
	});

	it('does not put new pieces on top of each other', () => {
		expect(firstPlace(0)).not.toEqual(firstPlace(1));
	});

	const furniture = '11111111-1111-4111-8111-111111111111';

	it('reads a move, and a piece taken away', () => {
		const place = { x: 0.5, y: 0.25, turn: 90 };
		expect(parsePlaceChange({ plan: 'https://a', furniture, place })).toEqual({
			plan: 'https://a',
			furniture,
			place
		});
		expect(parsePlaceChange({ plan: 'https://a', furniture, place: null })?.place).toBeNull();
	});

	it('refuses anything else', () => {
		for (const body of [
			null,
			{ plan: 'a', furniture: 'x', place: null },
			{ plan: 'a', furniture },
			{ plan: 'a', furniture, place: { x: 2, y: 0, turn: 0 } },
			{ plan: 'a', furniture, place: { x: 0, y: 0, turn: 400 } }
		]) {
			expect(parsePlaceChange(body)).toBeNull();
		}
	});
});

describe('rooms', () => {
	const room = { name: 'Kök', x1: 0.1, y1: 0.2, x2: 0.4, y2: 0.6 };

	it('takes a list of rooms and refuses what is not one', () => {
		expect(parseRooms([{ ...room, name: ' Kök ' }])).toEqual([room]);
		expect(parseRooms([])).toEqual([]);
		for (const bad of [
			null,
			[1],
			[{ ...room, name: '' }],
			[{ ...room, x2: 1.1 }],
			[{ ...room, x2: 0.1 }],
			Array(41).fill(room)
		])
			expect(parseRooms(bad)).toBeNull();
	});

	it('measures a room on a drawing that is not square', () => {
		// 10 m wide and, at twice as wide as high, 5 m high.
		const { width, depth } = roomCm(room, 1000, 2);
		expect(width).toBeCloseTo(300);
		expect(depth).toBeCloseTo(200);
	});

	it('keeps the size when moved, also at the edge', () => {
		expect(movedRoom(room, { x: 0.95, y: -1 })).toEqual({
			name: 'Kök',
			x1: 0.7,
			y1: 0,
			x2: 1,
			y2: 0.4
		});
	});

	it('is never turned inside out by a corner', () => {
		expect(resizedRoom(room, 1, { x: 0.8, y: 0.9 })).toMatchObject({ x1: 0.1, x2: 0.8, y2: 0.9 });
		const small = resizedRoom(room, 0, { x: 1, y: 1 });
		expect(parseRooms([small])).not.toBeNull();
	});
});

describe('roomAt', () => {
	const hall = { name: 'Hall', x1: 0, y1: 0, x2: 0.5, y2: 0.5 };
	const closet = { name: 'Klädkammare', x1: 0.1, y1: 0.1, x2: 0.2, y2: 0.2 };

	it('names the smallest room around a point', () => {
		expect(roomAt({ x: 0.15, y: 0.15 }, [hall, closet])).toBe(closet);
		expect(roomAt({ x: 0.15, y: 0.15 }, [closet, hall])).toBe(closet);
		expect(roomAt({ x: 0.4, y: 0.4 }, [closet, hall])).toBe(hall);
	});

	it('is null outside every room', () => {
		expect(roomAt({ x: 0.9, y: 0.9 }, [hall, closet])).toBeNull();
	});
});
