import { describe, expect, it } from 'vitest';
import {
	pictureInfo,
	readingFrom,
	savedReading,
	seenSize,
	type PlanAnswer
} from './plan-reading.ts';

const size = { width: 1000, height: 500 };
const answer: PlanAnswer = {
	kind: 'flat',
	scale: { x1: 100, y1: 450, x2: 600, y2: 450, metres: 5 },
	rooms: [{ name: ' Kök ', x1: 100, y1: 50, x2: 400, y2: 250 }],
	doors: [{ x: 250, y: 250 }],
	furniture: [{ name: 'Tv', x1: 200, y1: 100, x2: 300, y2: 102 }],
	windows: [{ x1: 200, y1: 50, x2: 300, y2: 50 }],
	north: { x1: 900, y1: 100, x2: 950, y2: 100 },
	wardrobes: [{ room: 'Kök', x1: 100, y1: 250, x2: 200, y2: 300 }]
};

describe('readingFrom', () => {
	it('turns pixels into shares of the drawing', () => {
		expect(readingFrom(answer, size)).toEqual({
			kind: 'flat',
			windows: [{ x1: 0.2, y1: 0.1, x2: 0.3, y2: 0.1 }],
			// The arrow points to the right.
			north: 90,
			ratio: 2,
			scale: { ax: 0.1, ay: 0.9, bx: 0.6, by: 0.9, length_cm: 500 },
			rooms: [{ name: 'Kök', x1: 0.1, y1: 0.1, x2: 0.4, y2: 0.5 }],
			doors: [{ x: 0.25, y: 0.5 }],
			// Two pixels high, so made just thick enough to be kept.
			furniture: [
				{
					name: 'Tv',
					x1: 0.2,
					y1: expect.closeTo(0.1965, 4) as number,
					x2: 0.3,
					y2: expect.closeTo(0.2075, 4) as number
				}
			],
			wardrobes: [{ name: 'Kök', x1: 0.1, y1: 0.5, x2: 0.2, y2: 0.6 }]
		});
	});

	it('has north by the way the arrow points, and none for a speck', () => {
		const north = (x1: number, y1: number, x2: number, y2: number) =>
			readingFrom({ ...answer, north: { x1, y1, x2, y2 } }, size)?.north;
		expect(north(100, 100, 100, 50)).toBe(0);
		expect(north(160, 40, 92, 85)).toBe(237);
		expect(north(100, 100, 102, 100)).toBeNull();
		expect(readingFrom({ ...answer, north: null }, size)?.north).toBeNull();
	});

	it('drops a scale that cannot be right and keeps the rooms', () => {
		const scaled = (scale: PlanAnswer['scale']) => readingFrom({ ...answer, scale }, size)?.scale;
		expect(scaled({ x1: 100, y1: 450, x2: 110, y2: 450, metres: 5 })).toBeNull();
		expect(scaled({ x1: 100, y1: 450, x2: 600, y2: 450, metres: 500 })).toBeNull();
		expect(scaled({ x1: 0, y1: 450, x2: 1000, y2: 450, metres: 1 })).toBeNull();
		expect(scaled(null)).toBeNull();
	});

	it('puts corners in order, keeps them on the drawing and drops specks', () => {
		const rooms = [
			{ name: '', x1: 1200, y1: 600, x2: 500, y2: 250 },
			{ name: 'Prick', x1: 10, y1: 10, x2: 11, y2: 11 }
		];
		expect(readingFrom({ ...answer, rooms }, size)?.rooms).toEqual([
			{ name: 'Rum', x1: 0.5, y1: 0.5, x2: 1, y2: 1 }
		]);
	});

	it('has nothing to measure on a tilted picture, and nothing at all on another one', () => {
		expect(readingFrom({ ...answer, kind: 'tilted' }, size)).toEqual({
			kind: 'tilted',
			windows: [],
			north: null,
			ratio: size.width / size.height,
			scale: null,
			rooms: [],
			doors: [],
			furniture: [],
			wardrobes: []
		});
		expect(readingFrom({ ...answer, kind: 'not_a_plan' }, size)).toBeNull();
	});

	it('survives being saved', () => {
		const reading = readingFrom(answer, size);
		expect(savedReading(JSON.parse(JSON.stringify(reading)))).toEqual(reading);
		expect(savedReading(null)).toBeNull();
		// Read before AI looked for them, which is not the same as finding none.
		expect(savedReading({ ...reading, wardrobes: undefined })?.wardrobes).toBeNull();
		expect(savedReading({ ...reading, furniture: undefined })?.furniture).toBeNull();
	});
});

describe('seenSize', () => {
	it('leaves a picture that fits and shrinks a larger one with its shape kept', () => {
		expect(seenSize({ width: 424, height: 339 })).toEqual({ width: 424, height: 339 });
		const { width, height } = seenSize({ width: 6000, height: 4000 });
		expect(Math.ceil(width / 28) * Math.ceil(height / 28)).toBeLessThanOrEqual(4784);
		expect(width / height).toBeCloseTo(1.5, 2);
		expect(seenSize({ width: 4000, height: 6000 })).toEqual({ width: height, height: width });
	});
});

describe('pictureInfo', () => {
	const bytes = (start: number[], more: Record<number, number[]> = {}) => {
		const all = new Uint8Array(60);
		all.set(start);
		for (const [at, values] of Object.entries(more)) all.set(values, Number(at));
		return all;
	};
	const ascii = (text: string) => [...text].map((letter) => letter.charCodeAt(0));

	it('reads the type and size of each kind of picture', () => {
		expect(pictureInfo(bytes([0x89, ...ascii('PNG')], { 16: [0, 0, 4, 0, 0, 0, 3, 0] }))).toEqual({
			mediaType: 'image/png',
			width: 1024,
			height: 768
		});
		expect(pictureInfo(bytes(ascii('GIF89a'), { 6: [0xa8, 1, 0x53, 1] }))).toEqual({
			mediaType: 'image/gif',
			width: 424,
			height: 339
		});
		const jpeg = [0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc2, 0, 17, 8, 1, 0x53, 1, 0xa8];
		expect(pictureInfo(bytes(jpeg))).toEqual({ mediaType: 'image/jpeg', width: 424, height: 339 });
		const webp = bytes(ascii('RIFF'), { 8: ascii('WEBPVP8X'), 24: [0xa7, 1, 0, 0x52, 1, 0] });
		expect(pictureInfo(webp)).toEqual({ mediaType: 'image/webp', width: 424, height: 339 });
	});

	it('refuses anything else', () => {
		expect(pictureInfo(bytes(ascii('<html>')))).toBeNull();
		expect(pictureInfo(bytes([0xff, 0xd8, 1, 2]))).toBeNull();
		expect(pictureInfo(new Uint8Array(3))).toBeNull();
	});
});
