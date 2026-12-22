import { describe, expect, it } from 'vitest';
import { arrangePlaces, type TagBox } from './place-marks.ts';

/** A home's tag above its spot, as the map draws it. */
const tag = (x: number, y: number): TagBox => ({
	left: x - 23,
	right: x + 23,
	top: y - 37,
	bottom: y - 11
});

describe('own places on the map', () => {
	it('stay on their spot when nothing is in the way', () => {
		const [mark] = arrangePlaces([{ id: 'work', x: 100, y: 100 }], [tag(300, 300)]);
		expect(mark).toEqual({ ids: ['work'], at: { x: 100, y: 100 }, disc: { x: 100, y: 100 } });
	});

	it('move out from under a home, close to their spot', () => {
		const home = tag(100, 120);
		const [mark] = arrangePlaces([{ id: 'work', x: 100, y: 96 }], [home]);
		expect(mark.at).toEqual({ x: 100, y: 96 });
		expect(mark.disc.y).toBeGreaterThan(home.bottom);
		expect(mark.disc.y - mark.at.y).toBeLessThan(40);
	});

	it('share a disc when they would lie on each other', () => {
		const marks = arrangePlaces(
			[
				{ id: 'work', x: 100, y: 100 },
				{ id: 'school', x: 110, y: 104 },
				{ id: 'family', x: 200, y: 100 }
			],
			[]
		);
		expect(marks.map((mark) => mark.ids)).toEqual([['work', 'school'], ['family']]);
	});

	it('keeps a tapped place apart, first or last', () => {
		const points = [
			{ id: 'work', x: 100, y: 100 },
			{ id: 'school', x: 104, y: 100 }
		];
		for (const alone of ['work', 'school']) {
			const marks = arrangePlaces(points, [], alone);
			expect(marks.map((mark) => mark.ids)).toEqual([['work'], ['school']]);
			const [a, b] = marks.map((mark) => mark.disc);
			expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThanOrEqual(26);
		}
	});

	it('stays on its spot when there is no room anywhere near', () => {
		const wall: TagBox = { left: 0, right: 500, top: 0, bottom: 500 };
		const [mark] = arrangePlaces([{ id: 'work', x: 250, y: 250 }], [wall]);
		expect(mark.disc).toEqual(mark.at);
	});
});
