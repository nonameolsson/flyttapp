import { describe, expect, it } from 'vitest';
import type { Point, Room } from '#lib/furniture.ts';
import { homeModel, type Line } from './plan-model.ts';
import {
	balconyWay,
	compassWay,
	disagree,
	isLit,
	northFromBalcony,
	sunInHome
} from './plan-sun.ts';

// A drawing 10 m wide and 10 m high: a living room with a balcony above it, and a bedroom below.
const tenth = <T extends object>(value: T) =>
	Object.fromEntries(
		Object.entries(value).map(([key, one]) => [key, typeof one === 'number' ? one / 10 : one])
	) as T;
const ROOMS: Room[] = [
	{ name: 'Vardagsrum', x1: 2, y1: 3, x2: 7, y2: 6 },
	{ name: 'Sovrum', x1: 2, y1: 6.2, x2: 7, y2: 9 },
	{ name: 'Balkong', x1: 2, y1: 1, x2: 7, y2: 2.8 }
];
const WINDOW: Line = { x1: 3, y1: 9.07, x2: 5, y2: 9.07 };
const build = (rooms = ROOMS, doors: Point[] = [{ x: 6, y: 2.9 }], windows = [WINDOW]) =>
	homeModel(rooms.map(tenth), doors.map(tenth), 1000, 1, [], windows.map(tenth))!;
const sun = (azimuth: number, elevation = 30) => ({ azimuth, elevation });
const [LIVING, BED, BALCONY] = [0, 1, 2];

describe('the light in a home', () => {
	it('comes through windows and balcony doors, not through other doors', () => {
		const { lights } = build(ROOMS, [
			{ x: 6, y: 2.9 },
			{ x: 4, y: 6.1 },
			{ x: 1.9, y: 5 }
		]);
		expect(lights.map(({ into, to }) => ({ into, to }))).toEqual([
			{ into: [{ room: BED, out: 1 }], to: null },
			{ into: [{ room: LIVING, out: -1 }], to: BALCONY }
		]);
	});

	it('leaves out glass between two rooms, and keeps the wall below and above a window', () => {
		const { lights, windows, walls } = build(
			ROOMS,
			[],
			[WINDOW, { x1: 3, y1: 6.1, x2: 5, y2: 6.1 }]
		);
		expect(lights).toHaveLength(1);
		expect(windows).toHaveLength(1);
		expect(windows[0]).toMatchObject({ across: 'z' });
		expect(windows[0].x2 - windows[0].x1).toBeCloseTo(2);
		expect(walls.some((wall) => wall.z1 > 8.9 && wall.x1 < 4 && wall.x2 > 4)).toBe(false);
	});

	it('reaches a room from the side its window is on', () => {
		const home = build();
		// North is up: the bedroom looks south and the living room north.
		expect(isLit(home, BED, sun(180), 0)).toBe(true);
		expect(isLit(home, BED, sun(0), 0)).toBe(false);
		expect(isLit(home, LIVING, sun(180), 0)).toBe(false);
		expect(isLit(home, LIVING, sun(0), 0)).toBe(true);
		// North is to the right, so down is east.
		expect(isLit(home, BED, sun(90), 90)).toBe(true);
		expect(isLit(home, BED, sun(180), 90)).toBe(false);
	});

	it('is stopped on the balcony by the home behind it', () => {
		const home = build();
		expect(isLit(home, BALCONY, sun(180), 0)).toBe(false);
		expect(isLit(home, BALCONY, sun(270), 0)).toBe(true);
		expect(isLit(home, BALCONY, sun(180), 180)).toBe(true);
	});

	it('is stopped by another part of the home', () => {
		// A room that stands out below, right beside the bedroom's window.
		const rooms = [...ROOMS, { name: 'Kök', x1: 7.2, y1: 6.2, x2: 9, y2: 9.95 }];
		const window = [{ x1: 6, y1: 9.07, x2: 6.9, y2: 9.07 }];
		expect(isLit(build(rooms, [], window), BED, sun(115), 0)).toBe(false);
		expect(isLit(build(rooms, [], window), BED, sun(200), 0)).toBe(true);
		expect(isLit(build(ROOMS, [], window), BED, sun(115), 0)).toBe(true);
	});

	it('goes through a glazed balcony to the room behind it', () => {
		const glazed = ROOMS.map((room) => ({
			...room,
			name: room.name.replace('Balkong', 'Inglasad balkong')
		}));
		const home = build(glazed);
		expect(home.windows.length).toBeGreaterThan(1);
		expect(isLit(home, LIVING, sun(0), 0)).toBe(true);
		expect(isLit(home, BALCONY, sun(0), 0)).toBe(true);
	});
});

describe('sunInHome', () => {
	it('gives the times on a day, and says which rooms have no window', () => {
		const rooms = [...ROOMS, { name: 'Bad', x1: 7.2, y1: 3, x2: 9, y2: 5 }];
		const [living, bed, , bath] = sunInHome(build(rooms), 0, { lat: 59.3, lng: 18 }, '2026-03-21');
		expect(living.minutes).toBe(0);
		// Due south at the equinox: within 75° of noon, from about 7 to 5.
		expect(bed.windows).toHaveLength(1);
		expect(bed.minutes).toBeGreaterThan(8 * 60);
		expect(bath).toMatchObject({ open: false, windows: [] });
	});
});

describe('north', () => {
	it('follows from the way the balcony faces', () => {
		const way = balconyWay(build());
		expect(way).toBe(0);
		expect(northFromBalcony(0, 'sw')).toBe(135);
		expect(compassWay(0, 135)).toBe('sw');
		expect(compassWay(0, 237)).toBe('se');
		expect(balconyWay(build(ROOMS.slice(0, 2), []))).toBeNull();
	});

	it('is only doubted when it is far off', () => {
		expect(disagree(350, 20)).toBe(false);
		expect(disagree(0, 180)).toBe(true);
		expect(disagree(10, 290)).toBe(true);
	});
});
