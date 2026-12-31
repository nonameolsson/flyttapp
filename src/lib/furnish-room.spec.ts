import { describe, expect, it } from 'vitest';
import {
	furnish,
	inTurns,
	onPlan,
	spaceOf,
	type Furnished,
	type PieceIn,
	type RoomIn,
	type Suggestion
} from '#lib/furnish-room.ts';
import { reach, type Place, type Room } from '#lib/furniture.ts';
import { homeModel } from '#lib/plan-model.ts';

/** A made-up home of 7 × 8 m on a drawing where one share is 10 m. */
const CM = 1000;
const RATIO = 1;
const room = (name: string, x1: number, y1: number, x2: number, y2: number): Room => ({
	name,
	x1: x1 / CM,
	y1: y1 / CM,
	x2: x2 / CM,
	y2: y2 / CM
});
const ROOMS = [
	room('Vardagsrum', 100, 100, 560, 480),
	room('Sovrum', 100, 490, 460, 850),
	room('Hall', 570, 100, 720, 480)
];
const DOORS = [
	{ x: 565 / CM, y: 300 / CM },
	{ x: 200 / CM, y: 485 / CM },
	{ x: 725 / CM, y: 200 / CM }
];
/** One in the living room's upper wall and one in the bedroom's lower. */
const WINDOWS = [
	{ x1: 0.2, y1: 0.095, x2: 0.4, y2: 0.095 },
	{ x1: 0.2, y1: 0.855, x2: 0.36, y2: 0.855 }
];
const home = homeModel(ROOMS, DOORS, CM, RATIO, [], WINDOWS)!;

const pieces = (...list: [string, number, number][]): PieceIn[] =>
	list.map(([name, width_cm, depth_cm], i) => ({ id: `p${i}`, name, width_cm, depth_cm }));

const LIVING = pieces(
	['Soffa', 220, 95],
	['Soffbord', 110, 60],
	['Tv-bänk', 160, 40],
	['Bokhylla', 80, 30],
	['Fåtölj', 75, 80],
	['Matta', 200, 140]
);
const BEDROOM = pieces(
	['Dubbelsäng', 160, 200],
	['Nattduksbord 1', 40, 40],
	['Nattduksbord 2', 40, 40],
	['Garderob', 100, 60]
);
const DINING = pieces(
	['Matbord', 140, 80],
	['Stol 1', 45, 45],
	['Stol 2', 45, 45],
	['Stol 3', 45, 45],
	['Stol 4', 45, 45]
);

function run(chosen: PieceIn[], at = 0, staying: RoomIn['staying'] = []): Furnished {
	const input = { home, rooms: ROOMS, room: at, drawingCm: CM, ratio: RATIO, staying };
	const steps = furnish(chosen, spaceOf(input), onPlan(input));
	for (;;) {
		const { done, value } = steps.next();
		if (done) return value;
	}
}
function suggested(chosen: PieceIn[], at = 0, staying: RoomIn['staying'] = []): Suggestion[] {
	const found = run(chosen, at, staying);
	if (!('suggestions' in found)) throw new Error(`blocked by ${JSON.stringify(found)}`);
	return found.suggestions;
}

/** In whole cm on the drawing, which is as exact as a saved place. */
function boxOf(piece: PieceIn, place: Place) {
	const half = reach(piece, place.turn, CM, RATIO);
	return {
		x1: (place.x - half.x) * CM,
		x2: (place.x + half.x) * CM,
		y1: (place.y - half.y) * CM,
		y2: (place.y + half.y) * CM
	};
}
type Box = ReturnType<typeof boxOf>;
const ROUNDED = 0.01;
const overlap = (a: Box, b: Box) =>
	a.x1 < b.x2 - ROUNDED && b.x1 < a.x2 - ROUNDED && a.y1 < b.y2 - ROUNDED && b.y1 < a.y2 - ROUNDED;
const isRug = ({ name }: PieceIn) => name === 'Matta';

describe('furnish', () => {
	it.each([
		['a living room', LIVING, 0],
		['a bedroom', BEDROOM, 1],
		['a dining table', DINING, 0],
		['a hall', pieces(['Byrå', 80, 35], ['Pall', 35, 35]), 2]
	])('breaks no rule in %s', (_, chosen, at) => {
		const { x1, y1, x2, y2 } = ROOMS[at];
		const { doors } = spaceOf({
			home,
			rooms: ROOMS,
			room: at,
			drawingCm: CM,
			ratio: RATIO,
			staying: []
		});
		expect(doors.length).toBeGreaterThan(0);
		const suggestions = suggested(chosen, at);
		expect(suggestions.length).toBeGreaterThan(0);
		for (const { places } of suggestions) {
			const stands = chosen.map((piece) => ({ piece, box: boxOf(piece, places[piece.id]) }));
			for (const [i, { piece, box }] of stands.entries()) {
				expect(box.x1).toBeGreaterThanOrEqual(x1 * CM - ROUNDED);
				expect(box.y1).toBeGreaterThanOrEqual(y1 * CM - ROUNDED);
				expect(box.x2).toBeLessThanOrEqual(x2 * CM + ROUNDED);
				expect(box.y2).toBeLessThanOrEqual(y2 * CM + ROUNDED);
				for (const door of doors) {
					const onDrawing = {
						x1: door.box.x1 + x1 * CM,
						x2: door.box.x2 + x1 * CM,
						y1: door.box.y1 + y1 * CM,
						y2: door.box.y2 + y1 * CM
					};
					expect(overlap(box, onDrawing), `${piece.name} by a door`).toBe(false);
				}
				for (const other of stands.slice(i + 1)) {
					if (isRug(piece) !== isRug(other.piece)) continue;
					expect(overlap(box, other.box), `${piece.name} on ${other.piece.name}`).toBe(false);
				}
			}
		}
	});

	it('gives suggestions that differ', () => {
		for (const [chosen, at] of [
			[LIVING, 0],
			[BEDROOM, 1],
			[DINING, 0]
		] as const) {
			const suggestions = suggested(chosen, at);
			expect(suggestions.length).toBeGreaterThanOrEqual(2);
			expect(suggestions.length).toBeLessThanOrEqual(3);
			const large = suggestions.map(({ places }) => places.p0);
			for (const [i, a] of large.entries()) {
				for (const b of large.slice(i + 1)) {
					expect(Math.hypot(a.x - b.x, a.y - b.y) * CM).toBeGreaterThanOrEqual(99);
				}
			}
		}
	});

	it('puts the bed by more than one wall when the room allows it', () => {
		const sides = suggested(BEDROOM, 1).map(({ main }) => JSON.stringify(main.at));
		expect(new Set(sides).size).toBeGreaterThan(1);
	});

	it('always gives the same, whatever order the pieces come in', () => {
		expect(suggested(LIVING.toReversed())).toEqual(suggested(LIVING));
		expect(suggested(BEDROOM.toReversed(), 1)).toEqual(suggested(BEDROOM, 1));
	});

	it('never puts something high in front of a window', () => {
		for (const { places } of suggested(BEDROOM, 1)) {
			const box = boxOf(BEDROOM[3], places.p3);
			expect(overlap(box, { x1: 200, x2: 360, y1: 820, y2: 850 })).toBe(false);
		}
	});

	it('sets the chairs at the table, facing it', () => {
		const [{ places }] = suggested(DINING);
		const table = boxOf(DINING[0], places.p0);
		for (const chair of DINING.slice(1)) {
			const { x, y, turn } = places[chair.id];
			const box = boxOf(chair, places[chair.id]);
			const near = { x1: table.x1 - 2, x2: table.x2 + 2, y1: table.y1 - 2, y2: table.y2 + 2 };
			expect(overlap(box, near)).toBe(true);
			// The back is up until it is turned, so a chair above the table has no turn.
			if (y * CM < table.y1) expect(turn).toBe(0);
			else if (y * CM > table.y2) expect(turn).toBe(180);
			else expect(turn).toBe(x * CM < table.x1 ? 270 : 90);
		}
	});

	it('works around what stays in the room', () => {
		const shelf = { id: 'stays', name: 'Byrå', width_cm: 80, depth_cm: 45 };
		const place = { x: 0.145, y: 0.7, turn: 270 };
		for (const { places } of suggested(BEDROOM, 1, [{ piece: shelf, place }])) {
			expect(places).not.toHaveProperty('stays');
			for (const piece of BEDROOM) {
				expect(overlap(boxOf(piece, places[piece.id]), boxOf(shelf, place))).toBe(false);
			}
		}
	});

	it('names the piece that is in the way', () => {
		const corner = { id: 'corner', name: 'Bäddsoffa', width_cm: 320, depth_cm: 260 };
		expect(run([...BEDROOM, corner], 1)).toEqual({
			blocked: [{ id: 'corner', name: 'Bäddsoffa' }]
		});
	});

	it('names a piece that is larger than the room', () => {
		expect(run(pieces(['Skåp', 500, 60]), 1)).toEqual({ blocked: [{ id: 'p0', name: 'Skåp' }] });
	});

	it('names a piece that stays and blocks a door', () => {
		const shelf = { id: 'stays', name: 'Bokhylla', width_cm: 200, depth_cm: 60 };
		// Right inside the bedroom's only door.
		const place = { x: 0.2, y: 0.53, turn: 0 };
		expect(run(pieces(['Säng', 90, 200]), 1, [{ piece: shelf, place }])).toEqual({
			blocked: [{ id: 'stays', name: 'Bokhylla' }]
		});
	});

	it('puts a corner sofa in a corner, with its table and TV where it is open', () => {
		const chosen = pieces(['Hörnsoffa', 280, 210], ['Soffbord', 90, 60], ['Tv-bänk', 160, 40]);
		const all = suggested(chosen);
		for (const { places, main, flaws } of all) {
			const { x1, x2, y1, y2 } = boxOf(chosen[0], places.p0);
			expect(Math.min(x1 - 100, 560 - x2)).toBeLessThan(1);
			expect(Math.min(y1 - 100, 480 - y2)).toBeLessThan(1);
			expect(main.at).toHaveProperty('corner');
			// The table stands in the bend, which a block would not let it.
			expect(overlap(boxOf(chosen[0], places.p0), boxOf(chosen[1], places.p1))).toBe(true);
			expect(flaws.map(({ kind }) => kind)).not.toContain('tv');
		}
	});

	it('turns the sofa to the TV, and says so when no layout does', () => {
		for (const { flaws } of suggested(LIVING)) {
			expect(flaws.map(({ kind }) => kind)).not.toContain('tv');
			expect(flaws.map(({ kind }) => kind)).not.toContain('sofa_front');
		}
		// The bed that stays leaves no wall for the TV in front of the sofa.
		const bed = { id: 'stays', name: 'Dubbelsäng', width_cm: 200, depth_cm: 200 };
		const found = run(pieces(['Soffa', 220, 95], ['Tv-bänk', 160, 40]), 1, [
			{ piece: bed, place: { x: 0.36, y: 0.75, turn: 180 } }
		]);
		if ('suggestions' in found) {
			for (const { flaws } of found.suggestions) expect(flaws.length).toBeGreaterThan(0);
		}
	});

	it('leaves the desk chair at its desk', () => {
		const chosen = [...LIVING, ...pieces(['Skrivbord', 120, 60], ['Kontorsstol', 60, 60])].map(
			(piece, i) => ({ ...piece, id: `p${i}` })
		);
		for (const { places, flaws } of suggested(chosen)) {
			const [desk, chair] = [boxOf(chosen[6], places.p6), boxOf(chosen[7], places.p7)];
			const near = { x1: desk.x1 - 2, x2: desk.x2 + 2, y1: desk.y1 - 2, y2: desk.y2 + 2 };
			expect(overlap(chair, near)).toBe(true);
			expect(flaws.map(({ kind }) => kind)).not.toContain('chair');
		}
	});

	it('names a nightstand that is not by the bed', () => {
		for (const { places, flaws } of suggested(BEDROOM, 1)) {
			const bed = boxOf(BEDROOM[0], places.p0);
			const near = { x1: bed.x1 - 2, x2: bed.x2 + 2, y1: bed.y1 - 2, y2: bed.y2 + 2 };
			const away = BEDROOM.slice(1, 3).filter(
				(piece) => !overlap(boxOf(piece, places[piece.id]), near)
			);
			expect(flaws.filter(({ kind }) => kind === 'nightstand').map(({ name }) => name)).toEqual(
				away.map(({ name }) => name)
			);
		}
	});

	it('says nothing of free floor where it does not know the fixtures', () => {
		const input = { home, rooms: ROOMS, room: 0, drawingCm: CM, ratio: RATIO, staying: [] };
		const steps = furnish(LIVING, spaceOf({ ...input, unknown: true }), onPlan(input));
		let step = steps.next();
		while (!step.done) step = steps.next();
		if (!('suggestions' in step.value)) throw new Error('blocked');
		for (const { merit } of step.value.suggestions) {
			expect(['wide_way', 'most_floor', 'reach']).not.toContain(merit);
		}
	});

	it('gives nothing for no pieces', () => {
		expect(run([])).toEqual({ suggestions: [] });
	});

	it('says only what is true of a suggestion', () => {
		const bed = suggested(BEDROOM, 1).find(({ merit }) => merit === 'bed_sides');
		if (bed) {
			const { x1, x2, y1, y2 } = boxOf(BEDROOM[0], bed.places.p0);
			const isUpright = bed.places.p0.turn % 180 === 0;
			const gaps = isUpright ? [x1 - 100, 460 - x2] : [y1 - 490, 850 - y2];
			for (const gap of gaps) expect(gap).toBeGreaterThan(60);
		}
		const tv = suggested(LIVING).find(({ merit }) => merit === 'sofa_tv');
		expect(tv).toBeDefined();
		expect(Math.abs(tv!.places.p0.turn - tv!.places.p2.turn)).toBe(180);
	});
});

describe('spaceOf', () => {
	const space = (at: number, more: Partial<RoomIn> = {}) =>
		spaceOf({ home, rooms: ROOMS, room: at, drawingCm: CM, ratio: RATIO, staying: [], ...more });

	it('knows the room, its doors and its windows', () => {
		const living = space(0);
		expect(living.width).toBeCloseTo(460);
		expect(living.depth).toBeCloseTo(380);
		expect(living.doors.map(({ side }) => side).sort()).toEqual([1, 2]);
		const [window] = living.walls.filter((wall) => wall.window);
		expect(window).toMatchObject({ side: 0 });
		expect([window.from, window.to].map(Math.round)).toEqual([100, 300]);
	});

	it('leaves out what stands in another room', () => {
		const piece = { id: 'a', name: 'Byrå', width_cm: 80, depth_cm: 40 };
		const staying = [{ piece, place: { x: 0.3, y: 0.6, turn: 0 } }];
		expect(space(0, { staying }).fixed).toEqual([]);
		expect(space(1, { staying }).fixed).toHaveLength(1);
	});

	it('keeps the floor by a built-in wardrobe', () => {
		const closets = [room('Sovrum', 340, 500, 455, 560)];
		const with3 = homeModel(ROOMS, DOORS, CM, RATIO, closets, WINDOWS)!;
		const { taken, fronts } = space(1, { home: with3 });
		expect(taken).toHaveLength(1);
		expect(fronts).toHaveLength(1);
	});
});

describe('names', () => {
	const words = ({ main, apart }: Suggestion) => JSON.stringify([main, apart]);

	it.each([
		['sofa', pieces(['Soffa', 180, 90]), 0],
		['living room', LIVING, 0],
		['bedroom', BEDROOM, 1],
		['dining table', DINING, 0],
		['shelf', pieces(['Bokhylla', 80, 30]), 0]
	])('are never the same for two suggestions: %s', (_, chosen, at) => {
		const all = suggested(chosen, at);
		expect(new Set(all.map(words)).size).toBe(all.length);
		// Only what the wall does not tell apart gets more words.
		for (const one of all) {
			const alike =
				all.filter(({ main }) => JSON.stringify(main) === JSON.stringify(one.main)).length > 1;
			expect(one.apart !== undefined).toBe(alike);
		}
	});
});

describe('inTurns', () => {
	it('lets go in between, and stops when asked to', async () => {
		let rests = 0;
		const forever = (function* (): Generator<void, string> {
			for (;;) yield;
		})();
		const answer = await inTurns(
			forever,
			() => rests >= 3,
			() => Promise.resolve(void rests++)
		);
		expect(answer).toBeNull();
		expect(rests).toBe(3);
	});
});
