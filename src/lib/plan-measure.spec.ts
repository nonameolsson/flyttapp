import { describe, expect, it } from 'vitest';
import { roomCm, type Room } from './furniture.ts';
import { homeModel } from './plan-model.ts';
import {
	correctPlan,
	isDoor,
	measuredCm,
	measuredCount,
	measureKey,
	measureKeys,
	measureNext,
	measuresOf,
	parseMeasureChange,
	percentLonger,
	pointOf,
	roomLabels,
	typedUnit,
	unseen,
	withChanges,
	type Measure
} from './plan-measure.ts';

// A drawing that its line says is 10 m wide, and as high.
const line = { ax: 0, ay: 0, bx: 0.5, by: 0, length_cm: 500 };
const room = (name: string, x1: number, y1: number, x2: number, y2: number): Room => ({
	name,
	x1: x1 / 10,
	y1: y1 / 10,
	x2: x2 / 10,
	y2: y2 / 10
});
/** Living room and bedroom side by side, and a kitchen under the living room. */
const living = room('Vardagsrum', 1, 1, 5, 4);
const bedroom = room('Sovrum', 5.1, 1, 8, 4);
const kitchen = room('Kök', 1, 4.1, 4, 7);
const rooms = [living, bedroom, kitchen];

const measure = (
	area: Room,
	width_cm: number | null,
	length_cm: number | null = null,
	more: Partial<Measure> = {}
): Measure => ({
	plan_url: 'p',
	room: area.name,
	...pointOf(area),
	width_cm,
	length_cm,
	height_cm: null,
	width_ok: false,
	length_ok: false,
	...more
});
const correct = (measures: Measure[], scale: typeof line | null = line, areas = rooms) =>
	correctPlan(areas, measures, scale, 1);
const sizeOf = (plan: ReturnType<typeof correct>, i: number) =>
	roomCm(plan.rooms[i], plan.drawingCm!, 1);
const gap = (plan: ReturnType<typeof correct>, a: number, b: number) =>
	(plan.rooms[b].x1 - plan.rooms[a].x2) * plan.drawingCm!;

describe('measuredCm', () => {
	it('reads metres and centimetres as they are typed', () => {
		expect(measuredCm('3,42', 'width_cm')).toBe(342);
		expect(measuredCm('342', 'width_cm')).toBe(342);
		expect(measuredCm('3.42 m', 'width_cm')).toBe(342);
		expect(measuredCm('342 cm', 'length_cm')).toBe(342);
		expect(measuredCm('12', 'width_cm')).toBe(1200);
		expect(measuredCm('2,5', 'height_cm')).toBe(250);
	});
	it('refuses what no room measures', () => {
		for (const raw of ['', 'bred', '0', '0,1', '20 cm', '99999'])
			expect(measuredCm(raw, 'width_cm')).toBeNull();
		expect(measuredCm('9', 'height_cm')).toBeNull();
	});
});

describe('which room a measurement belongs to', () => {
	it('numbers rooms that share a name', () => {
		expect(roomLabels([bedroom, living, { ...kitchen, name: 'sovrum' }, bedroom])).toEqual([
			'Sovrum',
			'Vardagsrum',
			'sovrum 2',
			'Sovrum 3'
		]);
	});
	it('follows a room that has been renamed, and leaves the rest alone', () => {
		const one = measure(living, 410);
		const gone = measure(room('Balkong', 9, 9, 9.5, 9.5), 200);
		const renamed = [{ ...living, name: 'Allrum' }, bedroom];
		const { of, loose } = measuresOf(renamed, [one, gone]);
		expect(of).toEqual([one, null]);
		expect(loose).toEqual([gone]);
		expect(measureKeys(renamed, [one, gone])).toEqual(['Vardagsrum', 'Sovrum']);
	});
	it('never gives two rooms the same key', () => {
		const one = measure(living, 410);
		const swapped = [
			{ ...living, name: 'Allrum' },
			{ ...bedroom, name: 'Vardagsrum' }
		];
		expect(measureKeys(swapped, [one])).toEqual(['Vardagsrum', 'Vardagsrum 2']);
	});
});

describe('typedUnit', () => {
	it.each([
		['', 'm'],
		['3,42', 'm'],
		['342', 'cm'],
		['3 m', ''],
		['abc', '']
	])('reads %j as %j', (raw, unit) => expect(typedUnit(raw)).toBe(unit));
});

describe('correctPlan', () => {
	it('leaves the plan as it is without measurements', () => {
		expect(correct([])).toMatchObject({ drawingCm: 1000, byMeasure: false, rooms });
		expect(correct([], null).drawingCm).toBeNull();
	});
	it('lets one wall correct the scale for the whole home', () => {
		const plan = correct([measure(living, 440)]);
		expect(plan.drawingCm).toBeCloseTo(1100);
		expect(sizeOf(plan, 0).width).toBeCloseTo(440);
		expect(sizeOf(plan, 1).width).toBeCloseTo(319);
		expect(plan.measured[0]).toEqual({ width: true, length: false });
	});
	it("keeps the line's own scale, and says how much longer the walls became", () => {
		const plan = correct([measure(living, 440)]);
		expect(plan.lineCm).toBeCloseTo(1000);
		expect(percentLonger(plan)).toBe(10);
		expect(percentLonger(correct([measure(living, 360)]))).toBe(-10);
		expect(percentLonger(correct([]))).toBe(0);
		expect(percentLonger(correct([measure(living, 440)], null))).toBe(0);
	});
	it('gives a scale to a drawing that had none', () => {
		expect(correct([measure(living, 400)], null).drawingCm).toBeCloseTo(1000);
	});
	it('gives every measured room exactly its size, and keeps the walls between them', () => {
		const plan = correct([
			measure(living, 415, 310),
			measure(bedroom, 280, 296),
			measure(kitchen, 305)
		]);
		expect(plan.doubts).toEqual([null, null, null]);
		expect(sizeOf(plan, 0).width).toBeCloseTo(415, 6);
		expect(sizeOf(plan, 0).depth).toBeCloseTo(310, 6);
		expect(sizeOf(plan, 1).width).toBeCloseTo(280, 6);
		expect(sizeOf(plan, 1).depth).toBeCloseTo(296, 6);
		expect(sizeOf(plan, 2).width).toBeCloseTo(305, 6);
		expect(gap(plan, 0, 1)).toBeCloseTo(0.01 * plan.drawingCm!, 1);
	});
	it('moves the wall of a room that is not measured, so that no wall goes missing in 3D', () => {
		const wide = { ...bedroom, x2: 0.6 };
		const plan = correct([measure(kitchen, 300, 290), measure(living, 425)], line, [
			living,
			wide,
			kitchen
		]);
		expect(sizeOf(plan, 0).width).toBeCloseTo(425, 6);
		expect(gap(plan, 0, 1)).toBeGreaterThan(9);
		const { ways } = homeModel(plan.rooms, [], plan.drawingCm!, 1)!;
		expect(ways).toEqual([]);
	});
	it('keeps rooms open to each other that have no wall between them', () => {
		const open = [living, { ...bedroom, x1: living.x2 }];
		const plan = correct([measure(open[1], 300, 300), measure(open[0], 420)], line, open);
		const { ways } = homeModel(plan.rooms, [], plan.drawingCm!, 1)!;
		expect(ways).toHaveLength(1);
	});
	it('asks about one that is far from the others, and uses nothing of it', () => {
		const first = measure(living, 400, 300);
		const alone = correct([first]);
		const plan = correct([first, measure(bedroom, 350, 300)]);
		expect(plan.doubts[1]).toEqual({
			side: 'width_cm',
			cm: 350,
			expected: 290,
			by: 'measures',
			swapped: false
		});
		expect(plan.rooms).toEqual(alone.rooms);
		expect(plan.drawingCm).toBe(alone.drawingCm);
		expect(plan.measured[1]).toEqual({ width: false, length: false });
	});
	it('uses it once a member says that it is right, without changing the other rooms', () => {
		const plan = correct([
			measure(living, 400, 300),
			measure(bedroom, 350, 300, { width_ok: true, length_ok: true })
		]);
		expect(plan.doubts[1]).toBeNull();
		expect(plan.drawingCm).toBeCloseTo(1000);
		expect(sizeOf(plan, 1).width).toBeCloseTo(350, 6);
		expect(sizeOf(plan, 0).width).toBeCloseTo(400, 6);
	});
	it('asks about a first one that would change the whole home a lot', () => {
		const plan = correct([measure(living, 700)]);
		expect(plan.doubts[0]).toMatchObject({ side: 'width_cm', cm: 700, expected: 400, by: 'line' });
		expect(plan).toMatchObject({ drawingCm: 1000, byMeasure: false });
		expect(
			correct([measure(living, 700, null, { width_ok: true, length_ok: true })]).drawingCm
		).toBeCloseTo(1750);
	});
	it('sees that width and length have changed places', () => {
		expect(correct([measure(living, 300, 400)]).doubts[0]?.swapped).toBe(true);
		expect(correct([measure(living, 300, 400)], null).doubts[0]?.swapped).toBe(true);
		expect(correct([measure(living, 700, 300)]).doubts[0]?.swapped).toBe(false);
	});
	it('sees that a single number is the other side of the room, before it changes the home', () => {
		const plan = correct([measure(living, 302)]);
		expect(plan.doubts[0]).toMatchObject({ side: 'width_cm', cm: 302, swapped: true });
		expect(plan.byMeasure).toBe(false);
		expect(correct([measure(living, 302, null, { width_ok: true })]).doubts[0]).toBeNull();
		expect(correct([measure(living, 340)]).doubts[0]).toBeNull();
	});
	it('keeps a yes to one side when the other is added, and asks only about the new one', () => {
		const wide = { width_ok: true };
		expect(correct([measure(living, 700, 300, wide)]).doubts[0]).toBeNull();
		const first = measure(living, 400, 300);
		const both = (length: number) =>
			correct([first, measure(bedroom, 500, length, wide)]).doubts[1];
		expect(both(300)).toBeNull();
		expect(both(150)).toMatchObject({ side: 'length_cm', cm: 150, expected: 300 });
	});
	it('goes by the measurements that agree when the first was wrong', () => {
		const plan = correct([
			measure(living, 470),
			measure(bedroom, 290, 300, { width_ok: true, length_ok: true }),
			measure(kitchen, 300, 290, { width_ok: true, length_ok: true })
		]);
		expect(plan.drawingCm).toBeCloseTo(1000, 0);
	});
	it('ignores a ceiling height and an empty row', () => {
		const none = measure(living, null);
		expect(correct([none]).byMeasure).toBe(false);
	});
});

describe('measureNext', () => {
	const sofa = { piece: { width_cm: 200, depth_cm: 90 }, place: { x: 0.65, y: 0.25, turn: 0 } };
	it('begins with the longest wall', () => {
		expect(measureNext(correct([]), [sofa], 1)).toEqual({
			room: 0,
			side: 'width_cm',
			why: 'scale'
		});
		expect(measureNext(correct([], line, []), [], 1)).toBeNull();
	});
	it('goes on to where the furniture is tight', () => {
		const wide = { ...sofa, piece: { width_cm: 250, depth_cm: 90 } };
		expect(measureNext(correct([measure(living, 400)]), [sofa, wide], 1)).toEqual({
			room: 1,
			side: 'width_cm',
			why: 'furniture'
		});
	});
	it('has nothing to say when it is measured, or roomy', () => {
		const small = { ...sofa, piece: { width_cm: 50, depth_cm: 50 } };
		expect(measureNext(correct([measure(living, 400)]), [small], 1)).toEqual({ why: 'enough' });
		const all = [measure(living, 400), measure(bedroom, 290, 300)];
		expect(
			measureNext(correct(all), [{ ...sofa, piece: { width_cm: 280, depth_cm: 90 } }], 1)
		).toEqual({ why: 'enough' });
	});
	it('waits for an answer about the first', () => {
		expect(measureNext(correct([measure(living, 700)]), [], 1)).toEqual({ why: 'answer', room: 0 });
	});
});

describe('changes on their way', () => {
	const hall = { plan_url: 'p', room: 'Hall', x: 0.5, y: 0.5 };
	it("tells the other member's newer length from one that was seen", () => {
		const mine = (width_cm: number | null, was: number | null) => ({
			...hall,
			width_cm,
			was: { width_cm: was }
		});
		expect(unseen({ width_cm: 440 }, mine(460, null))).toEqual({ width_cm: 440 });
		expect(unseen({ width_cm: 440 }, mine(null, 300))).toEqual({ width_cm: 440 });
		expect(unseen({ width_cm: 440 }, mine(460, 440))).toEqual({});
		expect(unseen({ width_cm: 440 }, mine(442, null))).toEqual({});
		expect(unseen({ width_cm: null, length_cm: 300 }, mine(460, 440))).toEqual({});
		expect(parseMeasureChange(mine(460, null))).toEqual(mine(460, null));
	});
	it('accepts only what a room or a ceiling can measure', () => {
		expect(parseMeasureChange({ ...hall, width_cm: 180, width_ok: false, more: 1 })).toEqual({
			...hall,
			width_cm: 180,
			width_ok: false
		});
		expect(parseMeasureChange({ ...hall, length_cm: null })).toEqual({ ...hall, length_cm: null });
		const home = { plan_url: '', room: '', x: null, y: null };
		expect(parseMeasureChange({ ...home, height_cm: 250 })).toEqual({ ...home, height_cm: 250 });
		for (const wrong of [
			null,
			'x',
			{ ...hall, width_cm: 10 },
			{ ...hall, width_cm: '180' },
			{ ...hall, height_cm: 250 },
			{ ...home, width_cm: 250 },
			{ ...home, plan_url: 'p', height_cm: 250 },
			{ ...hall, x: null },
			{ ...hall, room: ' Hall' }
		])
			expect(parseMeasureChange(wrong)).toBeNull();
	});
	it('lie over what is saved until they are saved too', () => {
		const saved = measure(living, 400, 300);
		const key = `p\n${living.name}`;
		const { plan_url, room: name, x, y } = saved;
		const base = { plan_url, room: name, x, y };
		expect(withChanges([saved], {})).toEqual([{ ...saved, unsaved: false }]);
		expect(withChanges([saved], { [key]: { ...base, width_cm: 410 } })).toEqual([
			{ ...saved, width_cm: 410, unsaved: true }
		]);
		expect(withChanges([saved], { [key]: { ...base, remove: true } })).toEqual([]);
		expect(withChanges([saved], { [key]: { ...base, width_cm: null, length_cm: null } })).toEqual(
			[]
		);
		const added = withChanges([saved], { 'p\nHall': { ...hall, width_cm: 180 } });
		expect(added.map(({ room }) => room)).toEqual([living.name, 'Hall']);
		expect(added[1]).toMatchObject({ width_cm: 180, length_cm: null, width_ok: false });
	});
});

describe('a measured door', () => {
	const at = { plan_url: 'p', room: '', x: 0.505, y: 0.2 };
	const door: Measure = {
		...at,
		width_cm: null,
		length_cm: null,
		height_cm: null,
		door_cm: 73,
		width_ok: false,
		length_ok: false
	};

	it('is told from a room and from the ceiling', () => {
		expect(isDoor(door)).toBe(true);
		expect(isDoor({ room: '', x: null })).toBe(false);
		expect(isDoor({ room: 'Kök', x: 0.2 })).toBe(false);
		expect(measureKey(door)).not.toBe(measureKey({ ...door, x: 0.6 }));
	});

	it('is read as it is typed', () => {
		expect(measuredCm('73', 'door_cm')).toBe(73);
		expect(measuredCm('0,73', 'door_cm')).toBe(73);
		expect(measuredCm('30', 'door_cm')).toBeNull();
	});

	it('takes only its own width', () => {
		expect(parseMeasureChange({ ...at, door_cm: 73, was: { door_cm: null } })).toEqual({
			...at,
			door_cm: 73,
			was: { door_cm: null }
		});
		expect(parseMeasureChange({ ...at, remove: true })).toEqual({ ...at, remove: true });
		expect(parseMeasureChange({ ...at, width_cm: 300 })).toBeNull();
		expect(parseMeasureChange({ ...at, height_cm: 240 })).toBeNull();
		expect(parseMeasureChange({ ...at, plan_url: '', door_cm: 73 })).toBeNull();
		expect(parseMeasureChange({ ...at, room: 'Kök', door_cm: 73 })).toBeNull();
	});

	it('does not correct the drawing', () => {
		const inRoom = { ...door, x: 0.2, y: 0.2 };
		const own = measure(living, 420);
		expect(correctPlan(rooms, [inRoom, own], line, 1)).toEqual(correctPlan(rooms, [own], line, 1));
	});

	it('is kept while it waits, and asked about when the other member measured it', () => {
		const change = { ...at, door_cm: 80, was: { door_cm: null } };
		expect(withChanges([], { [measureKey(at)]: change })).toMatchObject([{ door_cm: 80 }]);
		expect(withChanges([door], { [measureKey(at)]: { ...at, remove: true } })).toEqual([]);
		expect(unseen({ door_cm: 73 }, change)).toEqual({ door_cm: 73 });
		expect(unseen({ door_cm: 78 }, change)).toEqual({});
	});
});

describe('measuredCount', () => {
	it('counts lengths, not rooms', () => {
		expect(measuredCount([])).toBe(0);
		expect(
			measuredCount([measure(living, 400, 300), measure(kitchen, 300), measure(bedroom, null)])
		).toBe(3);
	});
});
