import { doorKey, type PlanDoor, type Point, type Room } from '#lib/furniture.ts';
import { m } from '#lib/paraglide/messages.js';
import { homeModel, type HomeModel, type Passage } from '#lib/plan-model.ts';
import { comesIn, likelyFront } from '#lib/plan-way.ts';

/** What the doors on a floor plan are called, by the rooms they lead between (spec 7.15, 7.21). */
export function doorName(
	passages: Passage[],
	passage: Passage,
	rooms: Pick<Room, 'name'>[],
	/** The front door's place in the list of doors. */
	front: number | null = null,
	short = false
): string {
	if (!short && passage.door === front) return m.way_front();
	const names = passage.rooms.flatMap((room) => (room === null ? [] : [rooms[room].name]));
	const name =
		names.length === 2
			? (short ? m.way_door_short : m.way_door_between)({ one: names[0], other: names[1] })
			: m.way_door_out({ room: names[0] ?? '' });
	// Two doors between the same rooms are told apart by number.
	const alike = passages.filter(({ rooms: [a, b] }) => {
		const [c, d] = passage.rooms;
		return a === c && b === d;
	});
	return alike.length > 1 ? `${name} (${alike.indexOf(passage) + 1})` : name;
}

/** The front door's place in the list of doors: the one a member chose, else the likely one. */
export function frontDoor(
	home: HomeModel,
	doors: Pick<PlanDoor, 'is_front'>[]
): { door: number | null; chosen: boolean } {
	const chosen = doors.findIndex(({ is_front }) => is_front);
	if (home.passages.some(({ door }) => door === chosen)) return { door: chosen, chosen: true };
	return { door: likelyFront(home), chosen: false };
}

/** Before anything says how large the home is, its doors are found as in one this wide. */
const GUESSED_CM = 1000;

/** The doors to measure, the front door first; one that is in no wall has no place in a way in. */
export function doorsToMeasure(
	rooms: Room[],
	doors: Point[],
	front: Point | null,
	drawingCm: number | null,
	ratio: number,
	wardrobes: Room[]
): { at: Point; name: string }[] {
	const home = homeModel(rooms, doors, drawingCm ?? GUESSED_CM, ratio, wardrobes);
	if (!home) return [];
	const known = doors.map((at) => ({
		is_front: front !== null && doorKey(at) === doorKey(front)
	}));
	const first = frontDoor(home, known).door;
	const rank = (passage: Passage) => (passage.door === first ? 0 : comesIn(home, passage) ? 2 : 1);
	return home.passages
		.toSorted((a, b) => rank(a) - rank(b))
		.map((passage) => ({
			at: doors[passage.door],
			name: doorName(home.passages, passage, rooms, first)
		}));
}
