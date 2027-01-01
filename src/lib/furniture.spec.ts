import { describe, expect, it } from 'vitest';
import {
	drawingWidthCm,
	alikeNames,
	firstPlace,
	gapsTo,
	lengthInCm,
	movedRoom,
	newRoom,
	onDrawing,
	OUTSIDE,
	parseCount,
	parseDoorPlace,
	parseDoorWidth,
	parseHeight,
	parseFurnitureForm,
	parsePlaceChange,
	parseRooms,
	parseScaleForm,
	resizedRoom,
	roomAt,
	roomCm,
	turned,
	unlikelyWidth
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
	it('takes a name and two measurements, and needs no height', () => {
		expect(parseFurnitureForm(form({ name: ' Soffa ', width: '220', depth: '0,95 m' }))).toEqual({
			ok: true,
			value: { name: 'Soffa', width_cm: 220, depth_cm: 95, height_cm: null, in_parts: false }
		});
	});

	it('takes a height and that a piece comes in parts', () => {
		const typed = { name: 'Säng', width: '180', depth: '200', height: '1,1 m', in_parts: 'on' };
		expect(parseFurnitureForm(form(typed))).toMatchObject({
			value: { height_cm: 110, in_parts: true }
		});
		expect(parseFurnitureForm(form({ ...typed, height: 'hög' }))).toEqual({
			ok: false,
			errors: { height: true }
		});
	});

	it('names each field that is wrong', () => {
		expect(parseFurnitureForm(form({ name: '', width: '2', depth: '95' }))).toEqual({
			ok: false,
			errors: { name: true, width: true }
		});
	});
});

describe('a door', () => {
	it('reads its width, and an empty field takes it back', () => {
		expect(parseDoorWidth('73 cm')).toBe(73);
		expect(parseDoorWidth('0,73 m')).toBe(73);
		expect(parseDoorWidth(' ')).toBeNull();
		expect(parseDoorWidth('7')).toBeUndefined();
		expect(parseDoorWidth('bred')).toBeUndefined();
	});

	it('reads a height, which can be taken back', () => {
		expect(parseHeight('0,8 m')).toBe(80);
		expect(parseHeight('')).toBeNull();
		expect(parseHeight('400')).toBeUndefined();
	});

	it('is known by its place on the drawing', () => {
		expect(parseDoorPlace(form({ x: '0.4321', y: '0.5' }))).toEqual({ x: 0.4321, y: 0.5 });
		expect(parseDoorPlace(form({ x: '1.6', y: '0.5' }))).toBeNull();
		expect(parseDoorPlace(form({ x: '0.4' }))).toBeNull();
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

	const furniture = '11111111-1111-4111-8111-111111111111';

	it('reads a move, and a piece taken away', () => {
		const place = { x: 0.5, y: 0.25, turn: 90 };
		expect(parsePlaceChange({ plan: 'https://a', furniture, place })).toEqual({
			plan: 'https://a',
			furniture,
			place,
			mirrored: false
		});
		expect(
			parsePlaceChange({ plan: 'https://a', furniture, place, mirrored: true })?.mirrored
		).toBe(true);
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
			[{ ...room, x2: 1.6 }],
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

describe('new furniture and rooms', () => {
	const bed = { width_cm: 180, depth_cm: 200 };
	const small = { name: 'Bad', x1: 0, y1: 0, x2: 0.2, y2: 0.2 };
	const large = { name: 'Vardagsrum', x1: 0.5, y1: 0, x2: 1, y2: 1 };

	it('starts in the middle of the largest room', () => {
		expect(firstPlace(bed, [], [small, large], 1000, 1)).toEqual({ x: 0.75, y: 0.5, turn: 0 });
	});

	it('does not put a piece on another one', () => {
		const first = { piece: bed, place: firstPlace(bed, [], [large], 1000, 1) };
		const { x, y } = firstPlace(bed, [first], [large], 1000, 1);
		expect(Math.abs(x - 0.75) >= 0.18 || Math.abs(y - 0.5) >= 0.2).toBe(true);
	});

	it('still finds a place without rooms, or when nothing is free', () => {
		expect(firstPlace(bed, [], [], 1000, 1)).toEqual({ x: 0.5, y: 0.5, turn: 0 });
		expect(firstPlace({ width_cm: 600, depth_cm: 600 }, [], [], 500, 1).turn).toBe(0);
	});

	it('puts a new room beside the others', () => {
		const first = newRoom('Rum', []);
		const second = newRoom('Rum', [first]);
		expect(
			second.x1 >= first.x2 ||
				second.x2 <= first.x1 ||
				second.y1 >= first.y2 ||
				second.y2 <= first.y1
		).toBe(true);
		expect(second.x2 - second.x1).toBeCloseTo(0.2);
	});

	it('measures to the sides of the room, turned or not', () => {
		const at = { x: 0.75, y: 0.5 };
		expect(gapsTo(large, bed, { ...at, turn: 0 }, 1000, 1)).toEqual({
			left: 160,
			right: 160,
			up: 400,
			down: 400
		});
		expect(gapsTo(large, bed, { ...at, turn: 90 }, 1000, 1)).toEqual({
			left: 150,
			right: 150,
			up: 410,
			down: 410
		});
		expect(gapsTo(large, bed, { x: 0.55, y: 0.5, turn: 0 }, 1000, 1).left).toBe(-40);
		// Twice as wide as high: half as many centimetres down.
		expect(gapsTo(large, bed, { ...at, turn: 0 }, 1000, 2).up).toBe(150);
	});

	it('reads how many, and numbers them', () => {
		expect([
			parseCount(''),
			parseCount(' 4 '),
			parseCount('0'),
			parseCount('13'),
			parseCount('fyra')
		]).toEqual([1, 4, null, null, null]);
		expect(alikeNames('Stol', 1)).toEqual(['Stol']);
		expect(alikeNames('Stol', 2)).toEqual(['Stol 1', 'Stol 2']);
		expect(alikeNames('x'.repeat(40), 12).every((name) => name.length <= 40)).toBe(true);
	});

	it('warns about a scale that does not suit the home', () => {
		expect(unlikelyWidth(875, 1.1, 74)).toBeNull();
		expect(unlikelyWidth(8750, 1.1, 74)).toBe('large');
		expect(unlikelyWidth(3000, 1.1, 40)).toBe('large');
		expect(unlikelyWidth(400, 1.1, 74)).toBe('small');
		expect(unlikelyWidth(400, 1.1, null)).toBeNull();
		expect(unlikelyWidth(100, 1.1, null)).toBe('small');
	});
});

describe('outside the drawing', () => {
	const balcony = { name: 'Balkong', x1: -0.3, y1: 0.2, x2: -0.05, y2: 0.5 };
	it('keeps a balcony on the paper around the picture', () => {
		expect(parseRooms([balcony])).toEqual([balcony]);
		expect(parseRooms([{ ...balcony, x1: -0.6 }])).toBeNull();
	});
	it('moves a room past the edge only when it may be there', () => {
		expect(movedRoom(balcony, { x: -0.4, y: 0.2 }, OUTSIDE).x1).toBe(-0.4);
		expect(movedRoom(balcony, { x: -0.4, y: 0.2 }).x1).toBe(0);
		expect(resizedRoom(balcony, 0, { x: -0.9, y: 0.2 }, OUTSIDE).x1).toBe(-0.5);
	});
	it('keeps furniture that stands on it', () => {
		const sent = {
			plan: 'p',
			furniture: '11111111-1111-1111-1111-111111111111',
			place: { x: -0.2, y: 0.3, turn: 0 }
		};
		expect(parsePlaceChange(sent)?.place).toEqual(sent.place);
		expect(parsePlaceChange({ ...sent, place: { x: -0.7, y: 0.3, turn: 0 } })).toBeNull();
	});
});
