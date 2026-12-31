import { describe, expect, it } from 'vitest';
import { closesOnRelease, isVerticalDrag, releaseSpeed, traced, wasTap } from './viewer.ts';

describe('isVerticalDrag', () => {
	it('is not a drag inside the tap slop', () => {
		expect(isVerticalDrag(0, 8)).toBe(false);
	});

	it('is vertical when it moved more down than across', () => {
		expect(isVerticalDrag(5, 30)).toBe(true);
		expect(isVerticalDrag(-5, -30)).toBe(true);
	});

	it('leaves a sideways swipe to the scroll snap', () => {
		expect(isVerticalDrag(60, 20)).toBe(false);
	});
});

describe('closesOnRelease', () => {
	it('closes past a sixth of the screen', () => {
		expect(closesOnRelease(150, 844)).toBe(true);
		expect(closesOnRelease(130, 844)).toBe(false);
	});

	it('needs at least 80px on a short screen', () => {
		expect(closesOnRelease(70, 390)).toBe(false);
		expect(closesOnRelease(81, 390)).toBe(true);
	});

	it('never closes on a drag up', () => {
		expect(closesOnRelease(-200, 844)).toBe(false);
	});

	it('closes on a short, quick flick', () => {
		expect(closesOnRelease(50, 844, 0.9)).toBe(true);
		expect(closesOnRelease(50, 844, 0.2)).toBe(false);
		expect(closesOnRelease(15, 844, 2)).toBe(false);
	});

	it('stays when the finger was on its way back up', () => {
		expect(closesOnRelease(200, 844, -0.9)).toBe(false);
	});
});

describe('releaseSpeed', () => {
	const flick = [0, 20, 40, 60].reduce(
		(trail, y, i) => traced(trail, { y, at: i * 16 }),
		[] as ReturnType<typeof traced>
	);

	it('is how fast the finger moved at the end', () => {
		expect(releaseSpeed(flick, 48)).toBeCloseTo(1.25);
	});

	it('is nothing when the finger rested before it let go', () => {
		expect(releaseSpeed(flick, 400)).toBe(0);
	});

	it('forgets a slow start', () => {
		const trail = traced(traced([{ y: 0, at: 0 }], { y: 10, at: 500 }), { y: 60, at: 550 });
		expect(releaseSpeed(trail, 550)).toBeCloseTo(1);
	});
});

describe('wasTap', () => {
	it('is a tap when one finger barely moved', () => {
		expect(wasTap(3, 4, 1)).toBe(true);
	});

	it('is not a tap after a drag or with two fingers', () => {
		expect(wasTap(0, 40, 1)).toBe(false);
		expect(wasTap(0, 0, 2)).toBe(false);
	});
});
