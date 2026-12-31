import type { Furniture, PlanScale, Room } from '#lib/furniture.ts';
import { correctPlan, type Measure } from '#lib/plan-measure.ts';
import { isOutside, isWetRoom, shapeOf } from '#lib/plan-model.ts';
import type { ReadingState } from '#lib/plan-reading.ts';

/**
 * Whether the household's furniture seems to have room in a home (spec 7.21, 7.2). It tries to
 * put every piece on free floor, straight or a quarter turn, and says which had none. The rooms
 * are rectangles that may be wrong and not every arrangement is tried, so the answer is an
 * estimate both ways: no text may say that something fits.
 */

export type Piece = Pick<Furniture, 'id' | 'name' | 'width_cm' | 'depth_cm'>;

/** A rectangle inside a room, in cm from its top left corner. */
type Box = { x1: number; y1: number; x2: number; y2: number };

/** A room in cm, with the floor that is taken before any furniture comes. */
export type Space = { name: string; width: number; depth: number; taken: Box[] };

/** Rounding of shares must not turn away a piece that is exactly as long as the wall. */
const SLACK_CM = 1;
/** Floor kept free in front of a door: its width, and a step in. */
const DOOR_CM = 80;
const DOOR_STEP_CM = 60;
/** A door this far from a room's side is in that wall. */
const DOOR_REACH_CM = 40;

const BEDROOM = /sov|bedroom|alkov|gäst|barn/i;
const LIVING = /vardag|allrum|living|\bv\.?rum|storstuga|sällskap/i;
/** Named for something else than sleeping or sitting in, which a sofa or a bed is not put in. */
const OTHER =
	/kök|kitchen|pentry|matrum|matplats|dining|hall|entré|entre|passage|korridor|kapprum|klädk|klk|förråd|frd|closet|storage|garderob/i;

type Kind = 'bedroom' | 'living' | 'other' | 'unknown';
/** What a room is for; one with two names, such as "Kök/vardagsrum", can be two. */
function kindsOf(name: string): Kind[] {
	const kinds: Kind[] = [];
	if (BEDROOM.test(name)) kinds.push('bedroom');
	if (LIVING.test(name)) kinds.push('living');
	if (kinds.length === 0) kinds.push(OTHER.test(name) ? 'other' : 'unknown');
	return kinds;
}

/** The rooms a piece may stand in, by its name (never a bathroom or a balcony, which are left out). */
function spacesFor(piece: Piece, spaces: Space[]): Space[] {
	const shape = shapeOf(piece.name)[0];
	const wanted: Kind | null =
		shape === 'bed' ? 'bedroom' : shape === 'sofa' && !isArmchair(piece.name) ? 'living' : null;
	if (!wanted) return spaces;
	const having = (...kinds: Kind[]) =>
		spaces.filter(({ name }) => kindsOf(name).some((kind) => kinds.includes(kind)));
	const own = having(wanted, 'unknown');
	if (own.length > 0) return own;
	// A one-room home has its bed in the living room; one without either has what it has.
	const lived = having('bedroom', 'living');
	return lived.length > 0 ? lived : spaces;
}

const isArmchair = (name: string) => /fåtölj|armchair/i.test(name);

/** A rug takes no floor from others, so it is only as large as a room allows: never in the way. */
const isRug = (name: string) => shapeOf(name)[0] === 'rug';

const overlap = (a: Box, b: Box) =>
	a.x1 < b.x2 - SLACK_CM &&
	b.x1 < a.x2 - SLACK_CM &&
	a.y1 < b.y2 - SLACK_CM &&
	b.y1 < a.y2 - SLACK_CM;

/**
 * A corner for a piece of this size: by a wall or against what stands there already, since any
 * arrangement can be pushed together that way. The one nearest the room's corners comes first,
 * which keeps the floor that is left in one part.
 */
function corner({ width, depth, taken }: Space, w: number, d: number): Box | null {
	if (w > width + SLACK_CM || d > depth + SLACK_CM) return null;
	/** Where it can start along one side of the room, and how far that is from the nearest wall. */
	const spots = (size: number, whole: number, edges: number[]) =>
		[...new Set([0, Math.max(0, whole - size), ...edges])]
			.filter((at) => at >= -SLACK_CM && at + size <= whole + SLACK_CM)
			.map((at) => ({ at, off: Math.min(at, whole - size - at) }))
			.sort((a, b) => a.off - b.off);
	const xs = spots(
		w,
		width,
		taken.flatMap((box) => [box.x2, box.x1 - w])
	);
	const ys = spots(
		d,
		depth,
		taken.flatMap((box) => [box.y2, box.y1 - d])
	);
	let best: { off: number; box: Box } | null = null;
	for (const x of xs) {
		if (best && x.off >= best.off) break;
		for (const y of ys) {
			// Both are sorted, so nothing after this is nearer a corner.
			if (best && x.off + y.off >= best.off) break;
			const box = { x1: x.at, y1: y.at, x2: x.at + w, y2: y.at + d };
			if (taken.some((other) => overlap(other, box))) continue;
			best = { off: x.off + y.off, box };
			break;
		}
	}
	return best && best.box;
}

/** Puts the pieces down in the order given, and gives back those that had no room. */
function placeAll(
	pieces: Piece[],
	spaces: Space[],
	choices: Map<Piece, number[]>,
	longWayFirst: boolean
): Piece[] {
	const rooms = spaces.map((space) => ({ ...space, taken: [...space.taken] }));
	return pieces.filter((piece) => {
		const [long, short] = [
			Math.max(piece.width_cm, piece.depth_cm),
			Math.min(piece.width_cm, piece.depth_cm)
		];
		for (const at of choices.get(piece)!) {
			const room = rooms[at];
			// Along the room's longer side first, or across it.
			const along = room.width >= room.depth === longWayFirst;
			const turns = along
				? ([
						[long, short],
						[short, long]
					] as const)
				: ([
						[short, long],
						[long, short]
					] as const);
			for (const [w, d] of turns) {
				const box = corner(room, w, d);
				if (!box) continue;
				if (!isRug(piece.name)) room.taken.push(box);
				return false;
			}
		}
		return true;
	});
}

const areaOf = (piece: Piece) => piece.width_cm * piece.depth_cm;
const longestOf = (piece: Piece) => Math.max(piece.width_cm, piece.depth_cm);

/**
 * The pieces that found no free floor; empty when all did. A few orders are tried, as the first
 * one may paint itself into a corner, and the one that leaves least counts.
 */
export function withoutRoom(pieces: Piece[], spaces: Space[]): Piece[] {
	// Smallest room first, so that a small piece does not take the floor a large one needs.
	const usable = spaces
		.filter(({ name }) => !isWetRoom(name) && !isOutside(name))
		.sort((a, b) => a.width * a.depth - b.width * b.depth);
	// What may stand in few rooms goes before what may stand in any.
	const choices = new Map(
		pieces.map((piece) => [piece, spacesFor(piece, usable).map((space) => usable.indexOf(space))])
	);
	const orders: ((a: Piece, b: Piece) => number)[] = [
		(a, b) => choices.get(a)!.length - choices.get(b)!.length || areaOf(b) - areaOf(a),
		(a, b) => areaOf(b) - areaOf(a),
		(a, b) => longestOf(b) - longestOf(a) || areaOf(b) - areaOf(a)
	];
	let best = pieces;
	for (const order of orders) {
		const sorted = pieces.toSorted(order);
		for (const longWayFirst of [true, false]) {
			const left = placeAll(sorted, usable, choices, longWayFirst);
			if (left.length === 0) return [];
			const less = left.length - best.length || sum(left.map(areaOf)) - sum(best.map(areaOf));
			if (less < 0) best = left;
		}
	}
	// In the household's own order, so that the answer reads the same each time.
	return pieces.filter((piece) => best.includes(piece));
}

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

/** What is known about one of a home's floor plans. */
export type PlanFacts = {
	/** The household's own scale and rooms, which count before AI's. */
	scale: (PlanScale & { ratio: number | null }) | null;
	rooms: Room[] | null;
	/** What the household has measured in its rooms, which counts before both (issue #346). */
	measures: Measure[];
	reading: ReadingState;
};

/** Why there is no answer. */
export type NoEstimate =
	/** AI has not read the plan yet, but will or can. */
	| 'unread'
	/** Seen at an angle, so it cannot be measured. */
	| 'tilted'
	| 'no_scale'
	| 'no_rooms'
	/** The drawing's shape is not known yet. */
	| 'no_shape';

export type Estimate = { left: string[] } | { reason: NoEstimate };

/** The rooms of one plan in cm, or why they cannot be known. */
function spacesOf(
	{ scale: own, rooms: corrected, measures, reading }: PlanFacts,
	canRead: boolean
) {
	const read = reading.status === 'done' ? reading.reading : null;
	const scale = own ?? read?.scale;
	const drawn = corrected ?? read?.rooms ?? [];
	const waiting = canRead && (reading.status === 'none' || reading.status === 'busy');
	// A member who has set both has said that it can be measured.
	if (read?.kind === 'tilted' && !(own && corrected)) return 'tilted';
	if (!scale && measures.length === 0) return waiting ? 'unread' : 'no_scale';
	if (drawn.length === 0) return waiting ? 'unread' : 'no_rooms';
	const ratio = own?.ratio ?? read?.ratio;
	if (!ratio) return 'no_shape';
	const { rooms, drawingCm: wide } = correctPlan(drawn, measures, scale ?? null, ratio);
	if (!wide) return 'no_scale';
	const high = wide / ratio;

	return rooms.map((room): Space => {
		const [width, depth] = [(room.x2 - room.x1) * wide, (room.y2 - room.y1) * high];
		const inRoom = (box: Box): Box => ({
			x1: Math.max(0, box.x1),
			y1: Math.max(0, box.y1),
			x2: Math.min(width, box.x2),
			y2: Math.min(depth, box.y2)
		});
		const wardrobes = (read?.wardrobes ?? []).map((row) => ({
			x1: (row.x1 - room.x1) * wide,
			y1: (row.y1 - room.y1) * high,
			x2: (row.x2 - room.x1) * wide,
			y2: (row.y2 - room.y1) * high
		}));
		const doors = (read?.doors ?? []).flatMap((door) =>
			doorway({ x: (door.x - room.x1) * wide, y: (door.y - room.y1) * high }, width, depth)
		);
		return {
			name: room.name,
			width,
			depth,
			taken: [...wardrobes, ...doors]
				.map(inRoom)
				.filter((box) => box.x2 - box.x1 > SLACK_CM && box.y2 - box.y1 > SLACK_CM)
		};
	});
}

/** The floor inside a room in front of a door in one of its walls. */
function doorway({ x, y }: { x: number; y: number }, width: number, depth: number): Box[] {
	const half = DOOR_CM / 2;
	const beside = { x: x > 0 && x < width, y: y > 0 && y < depth };
	const [walls] = [
		{
			off: Math.abs(x),
			at: beside.y,
			box: { x1: 0, y1: y - half, x2: DOOR_STEP_CM, y2: y + half }
		},
		{
			off: Math.abs(x - width),
			at: beside.y,
			box: { x1: width - DOOR_STEP_CM, y1: y - half, x2: width, y2: y + half }
		},
		{
			off: Math.abs(y),
			at: beside.x,
			box: { x1: x - half, y1: 0, x2: x + half, y2: DOOR_STEP_CM }
		},
		{
			off: Math.abs(y - depth),
			at: beside.x,
			box: { x1: x - half, y1: depth - DOOR_STEP_CM, x2: x + half, y2: depth }
		}
	]
		.filter(({ off, at }) => at && off <= DOOR_REACH_CM)
		.sort((a, b) => a.off - b.off);
	return walls ? [walls.box] : [];
}

/** The same rooms on two drawings are one home drawn twice, not two floors. */
const drawnAlike = (a: Space[], b: Space[]) => {
	const names = (spaces: Space[]) =>
		spaces
			.map(({ name }) => name.toLocaleLowerCase())
			.sort()
			.join('|');
	return names(a) === names(b);
};

/** The reason that helps most to know, when no plan could be measured. */
const REASONS: NoEstimate[] = ['unread', 'no_shape', 'no_scale', 'no_rooms', 'tilted'];

/**
 * The estimate for a home, from all of its plans: two floors count together. `canRead` is
 * whether AI can read a plan that it has not read yet. Null when there is nothing to answer: no
 * furniture that comes along, or no plan.
 */
export function estimateFor(
	pieces: Piece[],
	plans: PlanFacts[],
	canRead: boolean
): Estimate | null {
	if (pieces.length === 0 || plans.length === 0) return null;
	const measured = plans.map((plan) => spacesOf(plan, canRead));
	const known = measured
		.filter((spaces): spaces is Space[] => typeof spaces !== 'string')
		.filter((spaces, i, all) => !all.slice(0, i).some((before) => drawnAlike(before, spaces)));
	const reason = REASONS.find((one) => measured.includes(one));
	if (known.length === 0) return { reason: reason ?? 'no_rooms' };
	const left = withoutRoom(pieces, known.flat()).map(({ name }) => name);
	// What had no room here may have it on a plan that is still to be read.
	if (left.length > 0 && (reason === 'unread' || reason === 'no_shape')) return { reason };
	return { left };
}
