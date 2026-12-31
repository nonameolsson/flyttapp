import { describe, expect, it } from 'vitest';
import { armAt, cornerParts, cornerPath, isCornerSofa } from '#lib/corner-sofa.ts';

const sofa = (name: string, width_cm: number, depth_cm: number) => ({ name, width_cm, depth_cm });
const CORNER = sofa('Hörnsoffa', 300, 200);

describe('isCornerSofa', () => {
	it.each([
		['Hörnsoffa', 320, 250, true],
		['Soffa med divan', 280, 160, true],
		['Soffa', 280, 160, true],
		['Soffa', 220, 95, false],
		['Hörnsoffa', 220, 95, false],
		['Bäddsoffa', 200, 150, false],
		['Hörnbäddsoffa', 250, 200, true],
		['Matbord', 200, 200, false]
	])('%s %i × %i: %s', (name, w, d, is) => expect(isCornerSofa(sofa(name, w, d))).toBe(is));
});

describe('a corner sofa', () => {
	it('is two parts that touch and fill its width and depth', () => {
		for (const arm of [-1, 1] as const) {
			const { long, short } = cornerParts(CORNER, arm);
			expect(long.d + short.d).toBe(200);
			expect(long.y + long.d / 2).toBe(short.y - short.d / 2);
			expect(short.x + (arm * short.w) / 2).toBe(arm * 150);
		}
		expect(cornerPath(CORNER, -1)).toBe('M0 0L300 0L300 95L95 95L95 200L0 200Z');
	});

	it('has its short part by the nearest wall, however it is turned', () => {
		const room = { name: 'Vardagsrum', x1: 0, y1: 0, x2: 0.5, y2: 0.5 };
		const at = (x: number, y: number, turn: number) => armAt(CORNER, { x, y, turn }, room, 1000, 1);
		expect(at(0.15, 0.1, 0)).toBe(-1);
		expect(at(0.35, 0.1, 0)).toBe(1);
		// Its back to the right: its left end is up.
		expect(at(0.4, 0.15, 90)).toBe(-1);
		expect(at(0.4, 0.35, 90)).toBe(1);
		expect(at(0.35, 0.4, 180)).toBe(-1);
	});
});
