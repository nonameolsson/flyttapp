import { describe, expect, it } from 'vitest';
import type { Furniture, Place, Room } from '#lib/furniture.ts';
import {
	commonFrame,
	floorSum,
	footprint,
	isLargerThanAd,
	isMeasured,
	kindsOf,
	lackOf,
	pairToShow,
	plansToShow,
	roomRows,
	scaledPlan,
	type PlanToCompare,
	type RoomCell,
	type ScaledPlan
} from './compare-plans.ts';

const room = (name: string, x1: number, y1: number, x2: number, y2: number): Room => ({
	name,
	x1,
	y1,
	x2,
	y2
});
const piece = (id: string, name: string, width_cm: number, depth_cm: number): Furniture => ({
	id,
	name,
	width_cm,
	depth_cm
});
const at = (x: number, y: number, turn = 0): Place => ({ x, y, turn });

/** A square drawing that is 10 m wide, unless its line says something else. */
const plan = (more: Partial<PlanToCompare> = {}): PlanToCompare => ({
	url: 'https://example.com/plan.png',
	drawing: 1,
	picture: 'https://example.com/plan.png',
	scale: { ax: 0, ay: 0, bx: 1, by: 0, length_cm: 1000 },
	rooms: [room('Vardagsrum', 0.1, 0.1, 0.5, 0.5), room('Sovrum', 0.5, 0.1, 0.8, 0.5)],
	guessed: false,
	measures: [],
	tilted: false,
	ratio: 1,
	mirrored: false,
	drawn: [],
	places: {},
	...more
});
const scaled = (more: Partial<PlanToCompare> = {}, furniture: Furniture[] = []): ScaledPlan =>
	scaledPlan(plan(more), 1, furniture)!;

const sofa = piece('s', 'Soffa', 200, 100);
const rug = piece('r', 'Matta', 300, 200);
const bed = piece('b', 'Säng', 160, 200);

describe('lackOf', () => {
	it('says what a drawing lacks', () => {
		expect(lackOf(plan())).toBeNull();
		expect(lackOf(plan({ scale: null }))).toBe('scale');
		expect(lackOf(plan({ rooms: [] }))).toBe('rooms');
		expect(lackOf(plan({ tilted: true }))).toBe('tilted');
		expect(isMeasured({ plans: [plan({ rooms: [] })] })).toBe(false);
	});
});

describe('plansToShow', () => {
	const upstairs = plan({ url: 'up', drawing: 2, rooms: [room('Sovrum', 0, 0, 1, 1)] });

	it('shows both floors', () => {
		expect(plansToShow([plan(), upstairs]).shown).toHaveLength(2);
	});

	it('shows a floor that is drawn twice once, where the furniture stands', () => {
		const again = plan({ url: 'again', drawing: 2, places: { s: at(0.3, 0.3) } });
		expect(plansToShow([plan(), again]).shown.map(({ url }) => url)).toEqual(['again']);
		expect(plansToShow([plan(), plan({ url: 'again' })]).shown).toHaveLength(1);
	});

	it('names a drawing that is left out, unless the same rooms are shown', () => {
		const { shown, left } = plansToShow([plan(), { ...upstairs, scale: null }]);
		expect([shown.length, left.length]).toEqual([1, 1]);
		expect(plansToShow([plan(), plan({ url: 'again', scale: null })]).left).toEqual([]);
	});

	it('shows the first drawing of a home that has no scale', () => {
		expect(plansToShow([plan({ scale: null }), upstairs]).shown).toEqual([upstairs]);
		expect(plansToShow([plan({ scale: null })]).shown).toHaveLength(1);
	});
});

describe('scaledPlan', () => {
	it('shows the rooms and what stands on the drawing, not the page around them', () => {
		const { part, widthCm, heightCm } = scaled();
		expect(part.x1).toBeCloseTo(0.04);
		expect(part.x2).toBeCloseTo(0.86);
		expect(widthCm).toBeCloseTo(820);
		expect(heightCm).toBeCloseTo(520);
		const beside = scaled({ places: { s: at(0.9, 0.3) } }, [sofa]);
		expect(beside.part.x2).toBe(1);
	});

	it('shows a balcony that is outside the picture, and no more paper than it needs', () => {
		const balcony = room('Balkong', -0.2, 0.1, 0, 0.5);
		expect(scaled({ rooms: [...plan().rooms, balcony] }).part.x1).toBe(-0.2);
	});

	it('is null until the shape and the scale are known', () => {
		expect(scaledPlan(plan(), null, [])).toBeNull();
		expect(scaledPlan(plan({ scale: null }), 1, [])).toBeNull();
	});

	it('gives a centimetre the same length in both drawings', () => {
		const small = scaled({ scale: { ax: 0, ay: 0, bx: 1, by: 0, length_cm: 600 } });
		const large = scaled();
		const frame = commonFrame([small, large]);
		const pxPerCm = (one: ScaledPlan) =>
			(400 * (one.widthCm / frame.widthCm)) / (one.part.x2 - one.part.x1) / one.drawingCm;
		expect(pxPerCm(small)).toBeCloseTo(pxPerCm(large));
	});
});

describe('kindsOf', () => {
	it.each([
		['Vardagsrum', ['living']],
		['V.rum', ['living']],
		['Kök/vardagsrum', ['living', 'kitchen']],
		['Gäst-WC', ['toilet']],
		['WC/dusch', ['bath']],
		['Badrum', ['bath']],
		['Tvättstuga', ['laundry']],
		['Klädkammare', ['storage']],
		['Inglasad balkong', ['outside']],
		['Rum 2', []]
	])('%s', (name, kinds) => {
		expect(kindsOf(name)).toEqual(kinds);
	});
});

describe('roomRows', () => {
	it('puts rooms of the same kind on the same row, the largest first', () => {
		const rows = roomRows([
			[
				scaled({
					rooms: [
						room('Sovrum 1', 0, 0, 0.2, 0.2),
						room('Sovrum 2', 0.2, 0, 0.6, 0.4),
						room('Kök', 0, 0.5, 0.3, 0.8)
					]
				})
			],
			[scaled({ rooms: [room('Sovrum', 0, 0, 0.3, 0.3), room('Kitchen', 0.5, 0, 0.8, 0.4)] })]
		]);
		expect(rows.map(({ label }) => label)).toEqual(['Kök', 'Sovrum 1', 'Sovrum 2']);
		expect(rows[1].cells.map((cell) => (cell as RoomCell).area.toFixed(1))).toEqual([
			'16.0',
			'9.0'
		]);
		expect(rows[1].cells[0]).toMatchObject({ name: null, size: '4,0 × 4,0 m' });
		expect(rows[0].cells[1]).toMatchObject({ name: 'Kitchen' });
		expect(rows[2].cells[1]).toBeNull();
	});

	it('says that an open kitchen is in the living room, not that it is missing', () => {
		const rows = roomRows([
			[scaled({ rooms: [room('Kök/vardagsrum', 0, 0, 0.5, 0.5)] })],
			[scaled({ rooms: [room('Vardagsrum', 0, 0, 0.5, 0.5), room('Kök', 0.5, 0, 0.8, 0.3)] })]
		]);
		expect(rows.map(({ label }) => label)).toEqual(['Vardagsrum', 'Kök']);
		expect(rows[1].cells[0]).toEqual({ within: 'Kök/vardagsrum' });
	});

	it('matches a room without a known use by its name', () => {
		const rows = roomRows([
			[scaled({ rooms: [room('Ateljé', 0, 0, 0.5, 0.5)] })],
			[scaled({ rooms: [room('ateljé', 0, 0, 0.4, 0.4), room('Rum', 0.5, 0, 0.8, 0.3)] })]
		]);
		expect(rows).toHaveLength(2);
		expect(rows[0].cells).not.toContain(null);
		expect(rows[1].cells[0]).toBeNull();
	});

	it('names what stands in each room', () => {
		const [living] = roomRows([[scaled({ places: { s: at(0.3, 0.3) } }, [sofa, bed])], []]);
		expect(living.cells).toEqual([expect.objectContaining({ pieces: ['Soffa'] }), null]);
	});
});

describe('floorSum', () => {
	it('takes all that comes along away, also what is not placed yet, but no rug', () => {
		const furniture = [sofa, rug, bed];
		const places = { s: at(0.3, 0.3), r: at(0.3, 0.3) };
		const sum = floorSum([scaled({ places }, furniture)], furniture);
		expect(sum.floor).toBeCloseTo(28);
		expect(sum.free).toBeCloseTo(28 - footprint(sofa) - footprint(bed));
		expect(sum.unplaced).toEqual(['Säng']);
	});

	it('counts a piece that stands on two drawings once', () => {
		const one = scaled({ places: { s: at(0.3, 0.3) } }, [sofa]);
		expect(floorSum([one, one], [sofa]).free).toBeCloseTo(54);
	});

	it('counts neither a balcony nor what stands there', () => {
		const rooms = [room('Kök', 0, 0, 0.5, 0.5), room('Balkong', 0.5, 0, 0.8, 0.5)];
		const sum = floorSum([scaled({ rooms, places: { s: at(0.65, 0.2) } }, [sofa])], [sofa]);
		expect(sum.floor).toBeCloseTo(25);
		expect(sum.free).toBeCloseTo(25);
		expect(sum.unplaced).toEqual([]);
	});

	it('is the same however much is placed, and null without a scale', () => {
		const placed = floorSum([scaled({ places: { s: at(0.3, 0.3) } }, [sofa])], [sofa]);
		expect(floorSum([scaled()], [sofa])).toMatchObject({ free: placed.free, furnished: false });
		expect(floorSum([], [sofa])).toMatchObject({ floor: null, free: null });
	});

	it('counts a corner sofa as the L it is', () => {
		expect(footprint(piece('c', 'Hörnsoffa', 250, 200))).toBeLessThan(5);
		expect(footprint(piece('c', 'Hörnsoffa', 250, 200))).toBeGreaterThan(2.5);
	});
});

it('doubts a scale that gives more floor than the ad says', () => {
	expect(isLargerThanAd(74.8, 65)).toBe(true);
	expect(isLargerThanAd(66, 65)).toBe(false);
	expect(isLargerThanAd(40, 65)).toBe(false);
	expect(isLargerThanAd(74.8, null)).toBe(false);
	expect(isLargerThanAd(null, 65)).toBe(false);
});

describe('pairToShow', () => {
	const home = (id: string, plans = [plan()]) => ({ id, plans });

	it('shows the two in the address, else the first two with a scale', () => {
		const homes = [home('a', [plan({ scale: null })]), home('b'), home('c')];
		expect(pairToShow('a,c', homes)).toEqual(['a', 'c']);
		expect(pairToShow(null, homes)).toEqual(['b', 'c']);
		expect(pairToShow('x,y', homes)).toEqual(['b', 'c']);
		expect(pairToShow(null, [homes[0], homes[1]])).toEqual(['a', 'b']);
		expect(pairToShow(null, [homes[0]])).toBeNull();
	});
});
