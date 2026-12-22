import { describe, expect, it } from 'vitest';
import { asSmall, overlap } from './photo-flight.ts';

describe('overlap', () => {
	it('is the shared part', () => {
		expect(
			overlap(
				{ left: 0, top: 0, width: 100, height: 100 },
				{ left: 60, top: 20, width: 100, height: 30 }
			)
		).toEqual({ left: 60, top: 20, width: 40, height: 30 });
	});

	it('is nothing when the boxes only touch or are apart', () => {
		const box = { left: 0, top: 0, width: 10, height: 10 };
		expect(overlap(box, { ...box, left: 10 })).toBeNull();
		expect(overlap(box, { ...box, top: 50 })).toBeNull();
	});
});

describe('asSmall', () => {
	const full = { left: 10, top: 100, width: 400, height: 200 };

	it('only moves and shrinks when the shapes agree', () => {
		expect(asSmall(full, { left: 30, top: 50, width: 200, height: 100 })).toEqual({
			transform: 'translate(20px, -50px) scale(0.5)',
			clipPath: 'inset(0px 0px 0px 0px round 6px)'
		});
	});

	it('crops the middle of a wide photo into a square', () => {
		// Scaled to 200x100 and centred on the square: 50px too much on each side.
		expect(asSmall(full, { left: 60, top: 0, width: 100, height: 100 })).toEqual({
			transform: 'translate(0px, -100px) scale(0.5)',
			clipPath: 'inset(0px 100px 0px 100px round 6px)'
		});
	});

	it('leaves out what the strip or a bar hides', () => {
		const small = { left: 30, top: 50, width: 200, height: 100 };
		expect(asSmall(full, small, { left: 30, top: 60, width: 150, height: 90 }).clipPath).toBe(
			'inset(20px 100px 0px 0px round 6px)'
		);
	});
});
