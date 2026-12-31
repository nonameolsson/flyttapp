import { describe, expect, it } from 'vitest';
import type { Room } from './furniture.ts';
import { coverDrawn, newDrawn, withinRoom, type Pixels } from './plan-clear.ts';

const SIZE = 400;
const FLOOR = [230, 220, 200];
const share = (x1: number, y1: number, x2: number, y2: number): Room => ({
	name: 'x',
	x1: x1 / SIZE,
	y1: y1 / SIZE,
	x2: x2 / SIZE,
	y2: y2 / SIZE
});

/** A room with 8 px walls around a beige floor. */
const room = share(8, 8, 392, 392);
function drawing(...lines: [number, number, number, number][]): Pixels {
	const data = new Uint8ClampedArray(SIZE * SIZE * 4).fill(255);
	const fill = ([x1, y1, x2, y2]: number[], colour: number[]) => {
		for (let y = y1; y < y2; y++)
			for (let x = x1; x < x2; x++) data.set(colour, (y * SIZE + x) * 4);
	};
	fill([0, 0, SIZE, SIZE], [0, 0, 0]);
	fill([8, 8, 392, 392], FLOOR);
	for (const line of lines) fill(line, [40, 40, 40]);
	return { width: SIZE, height: SIZE, data };
}
const outline = (x1: number, y1: number, x2: number, y2: number) =>
	[
		[x1, y1, x2, y1 + 1],
		[x1, y2 - 1, x2, y2],
		[x1, y1, x1 + 1, y2],
		[x2 - 1, y1, x2, y2]
	] as [number, number, number, number][];
const at = (cover: Uint8ClampedArray, x: number, y: number) => [
	...cover.subarray((y * SIZE + x) * 4, (y * SIZE + x) * 4 + 4)
];
const HIDDEN = [...FLOOR, 255];
const CLEAR = [0, 0, 0, 0];

describe('coverDrawn', () => {
	it('covers a piece with the colour of the floor and leaves the rest', () => {
		const cover = coverDrawn(
			drawing(...outline(100, 100, 180, 160)),
			[share(100, 100, 180, 160)],
			[room]
		);
		expect(at(cover, 100, 100)).toEqual(HIDDEN);
		expect(at(cover, 140, 130)).toEqual(HIDDEN);
		expect(at(cover, 90, 130)).toEqual(CLEAR);
	});

	it('takes the lines that stick out of a box that is a little too small', () => {
		const cover = coverDrawn(
			drawing(...outline(100, 100, 180, 160)),
			[share(102, 102, 178, 158)],
			[room]
		);
		expect(at(cover, 100, 130)).toEqual(HIDDEN);
		expect(at(cover, 179, 159)).toEqual(HIDDEN);
	});

	it('never covers the wall, or a line that goes on past the piece', () => {
		const door: [number, number, number, number] = [184, 20, 185, 300];
		const cover = coverDrawn(
			drawing(...outline(8, 100, 180, 160), door),
			[share(2, 98, 183, 162)],
			[room]
		);
		expect(at(cover, 5, 130)).toEqual(CLEAR);
		expect(at(cover, 8, 130)).toEqual(HIDDEN);
		expect(at(cover, 184, 130)).toEqual(CLEAR);
	});

	it('leaves small signs beside the piece, such as the letters of a room name', () => {
		const cover = coverDrawn(
			drawing(...outline(100, 100, 180, 160), [120, 162, 122, 163]),
			[share(100, 100, 180, 160)],
			[room]
		);
		expect(at(cover, 121, 162)).toEqual(CLEAR);
	});
});

describe('withinRoom', () => {
	it('keeps a box as it is when it is mostly outside, or in no room', () => {
		const box = share(300, 100, 390, 200);
		expect(withinRoom(box, [share(8, 8, 350, 392)])).toEqual({ ...box, x2: 350 / SIZE });
		expect(withinRoom(box, [share(340, 140, 350, 160)])).toEqual(box);
		expect(withinRoom(box, [])).toEqual(box);
	});
});

describe('newDrawn', () => {
	it('puts a small box in the largest room', () => {
		const box = newDrawn('Möbel', [], [share(0, 0, 40, 40), room]);
		expect(box.x1).toBeGreaterThan(room.x1);
		expect(box.x2).toBeLessThan(room.x2);
		expect(newDrawn('Möbel', [box], [])).toMatchObject({ name: 'Möbel' });
	});
});
