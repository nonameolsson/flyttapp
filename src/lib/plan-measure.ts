import {
	DOOR_CM,
	drawingWidthCm,
	gapsTo,
	lengthInCm,
	roomAt,
	roomCm,
	type Furniture,
	type Place,
	type PlanScale,
	type Point,
	type Room
} from '#lib/furniture.ts';
import { m } from '#lib/paraglide/messages.js';
import { getLocale } from '#lib/paraglide/runtime.js';

/**
 * Measurements taken in the home (issue #346, spec 7.15, 7.21) and how they correct a floor
 * plan. Nothing that was read or drawn is written over: the corrected plan is worked out each
 * time, so a measurement that is taken away leaves everything as it was. Only arithmetic.
 */

/**
 * What was measured in one room, of one door, or in the whole home. `room` is empty for the last
 * two, and a door is known by its point (`doorKey()`).
 */
export type Measure = {
	/** The plan's address in the ad; empty for a room that is on no plan. */
	plan_url: string;
	/** The room's name, numbered when several share it. */
	room: string;
	/** A point in the room on the drawing, so that it is found again under another name. */
	x: number | null;
	y: number | null;
	width_cm: number | null;
	length_cm: number | null;
	/** Of the ceiling; only for the whole home. */
	height_cm: number | null;
	/** The opening of a door; only for a door, and saved in `plan_door`. */
	door_cm?: number | null;
	/** A member has said that the side is right although the drawing says something else. */
	width_ok: boolean;
	length_ok: boolean;
	/** Who measured last, and when, as the server has it. */
	updated_by?: string | null;
	updated_at?: string;
};

export const okOf = { width_cm: 'width_ok', length_cm: 'length_ok' } as const;

export const MEASURED_SIDES = ['width_cm', 'length_cm', 'height_cm', 'door_cm'] as const;
export type MeasuredSide = (typeof MEASURED_SIDES)[number];

/** How many lengths have been taken: a room can have two. */
export const measuredCount = (measures: readonly Measure[]): number =>
	measures.reduce(
		(count, measure) => count + MEASURED_SIDES.filter((side) => measure[side] != null).length,
		0
	);

export const SIDE_CM = { min: 30, max: 3000 };
export const CEILING_CM = { min: 150, max: 600 };
export const MAX_MEASURED_ROOM = 48;

const RANGES = { width_cm: SIDE_CM, length_cm: SIDE_CM, height_cm: CEILING_CM, door_cm: DOOR_CM };
const rangeOf = (side: MeasuredSide) => RANGES[side];

/** It is about a door, and not a room or the whole home. */
export const isDoor = ({ room, x }: Pick<Measure, 'room' | 'x'>) => room === '' && x !== null;

/** No room or ceiling has this many metres, so a number without a unit is centimetres. */
const METRES_BELOW = 25;

/** A length as it is typed at a viewing: "3,42", "342", "3,42 m", "342 cm"; null when it is none. */
export function measuredCm(raw: string, side: MeasuredSide): number | null {
	const { min, max } = rangeOf(side);
	const bare = lengthInCm(raw, 'cm');
	const hasUnit = /m\s*$/i.test(raw);
	const cm = !hasUnit && bare !== null && bare < METRES_BELOW ? lengthInCm(raw, 'm') : bare;
	return cm !== null && cm >= min && cm <= max ? cm : null;
}

/** The unit a number is taken for while it is typed; empty when it says so itself, or is none. */
export function typedUnit(raw: string): 'm' | 'cm' | '' {
	if (raw.trim() === '') return 'm';
	const bare = lengthInCm(raw, 'cm');
	if (bare === null || /m\s*$/i.test(raw)) return '';
	return bare < METRES_BELOW ? 'm' : 'cm';
}

export const isMeasurable = (value: unknown, side: MeasuredSide): value is number =>
	Number.isInteger(value) &&
	(value as number) >= rangeOf(side).min &&
	(value as number) <= rangeOf(side).max;

const same = (a: string, b: string) => a.toLocaleLowerCase() === b.toLocaleLowerCase();

/** The rooms' names, numbered from the second that shares one: "Sovrum", "Sovrum 2". */
export function roomLabels(rooms: Pick<Room, 'name'>[]): string[] {
	const labels: string[] = [];
	for (const { name } of rooms) {
		let label = name;
		for (let n = 2; labels.some((other) => same(other, label)); n++) label = `${name} ${n}`;
		labels.push(label);
	}
	return labels;
}

const middleOf = ({ x1, y1, x2, y2 }: Room): Point => ({ x: (x1 + x2) / 2, y: (y1 + y2) / 2 });

/** How high the home's ceiling is, in cm; null when it is not measured. */
export const ceilingOf = (measures: Pick<Measure, 'height_cm'>[]): number | null =>
	measures.find(({ height_cm }) => height_cm !== null)?.height_cm ?? null;

const hasSize = ({ width_cm, length_cm }: Measure) => width_cm !== null || length_cm !== null;

/**
 * Which room each measurement belongs to: the one with its point in it, else the one with its
 * name. The rooms may have been corrected since it was measured. One room has one at most.
 */
export function measuresOf<M extends Measure>(
	rooms: Room[],
	measures: M[]
): { of: (M | null)[]; loose: M[] } {
	const of: (M | null)[] = rooms.map(() => null);
	const labels = roomLabels(rooms);
	const loose: M[] = [];
	for (const measure of measures) {
		if (isDoor(measure)) continue;
		const { x, y, room } = measure;
		const there = x !== null && y !== null ? roomAt({ x, y }, rooms) : null;
		const named = labels.findIndex((label) => same(label, room));
		const at = there ? rooms.indexOf(there) : named;
		if (at >= 0 && of[at] === null) of[at] = measure;
		else loose.push(measure);
	}
	return { of, loose };
}

/** What a room is measured under: its measurement's own name, or one that no other has taken. */
export function measureKeys(rooms: Room[], measures: Measure[]): string[] {
	const { of } = measuresOf(rooms, measures);
	const taken = measures.map(({ room }) => room);
	return roomLabels(rooms).map((label, i) => {
		const measure = of[i];
		if (measure) return measure.room;
		let key = label;
		for (let n = 2; taken.some((other) => same(other, key)); n++) key = `${label} ${n}`;
		taken.push(key);
		return key;
	});
}

/** The point that a room on the drawing is known by. */
export const pointOf = (room: Room): Point => {
	const { x, y } = middleOf(room);
	const rounded = (value: number) => Math.round(value * 1e4) / 1e4;
	return { x: rounded(x), y: rounded(y) };
};

/** A measured side that is not believed until a member says that it is right. */
export type Doubt = {
	side: 'width_cm' | 'length_cm';
	/** What was typed, and what was to be expected. */
	cm: number;
	expected: number;
	/** What it was expected by: the drawing's line, what else is measured, or the room's other side. */
	by: 'line' | 'measures' | 'other_side';
	/** It agrees when it changes places with the other side, or is that side. */
	swapped: boolean;
};

export type CorrectedPlan = {
	/** How wide the whole drawing is in reality; null while nothing says so. */
	drawingCm: number | null;
	/** The same by the line on the drawing alone, whatever has been measured since. */
	lineCm: number | null;
	/** Whether `drawingCm` comes from measurements, and not from the line. */
	byMeasure: boolean;
	/** In the same order; a measured one has exactly its measured size. */
	rooms: Room[];
	/** Which sides of each room are measured and used. */
	measured: { width: boolean; length: boolean }[];
	/** The measurements that wait for a member to say that they are right, by room. */
	doubts: (Doubt | null)[];
};

type Measured = CorrectedPlan['measured'][number];

/** What says that a room's size can be trusted, and how much of it; empty when none of it is. */
export function measuredText({ width, length }: Measured): string {
	if (width && length) return m.measure_done();
	return width ? m.measure_done_width() : length ? m.measure_done_length() : '';
}

/** A room's size as text: to the centimetre where it is measured, and roughly otherwise. */
export function sizeText(
	room: Room,
	drawingCm: number,
	ratio: number,
	measured: Measured = { width: false, length: false }
): string {
	const { width, depth } = roomCm(room, drawingCm, ratio);
	const metres = (cm: number, isMeasured: boolean) => {
		const digits = isMeasured ? 2 : 1;
		return (cm / 100).toLocaleString(getLocale(), {
			minimumFractionDigits: digits,
			maximumFractionDigits: digits
		});
	};
	return m.fit_room_size({
		width: metres(width, measured.width),
		depth: metres(depth, measured.length)
	});
}

/** How many percent longer (above zero) or shorter the measurements make every wall; 0 without a line. */
export const percentLonger = ({ drawingCm, lineCm }: CorrectedPlan): number =>
	drawingCm && lineCm ? Math.round((drawingCm / lineCm - 1) * 100) : 0;

type Side = { share: number; cm: number };
const ROOM_SIDES = ['width_cm', 'length_cm'] as const;

/** AI's walls are within 30 cm of the truth, and rooms on a drawing are as a rule closer. */
const APART = { cm: 30, share: 0.08 };
/** The first measurement is there to correct the scale, so only a slip is asked about. */
const FIRST_APART = { cm: 50, share: 0.25 };
/** This close to the room's other side, a number is likely to be that side. */
const LIKE_CM = 10;
const LIKE_SHARE = 0.03;
const isFar = (off: number, expected: number, { cm, share } = APART) =>
	Math.abs(off) > Math.max(cm, expected * share);

/** The scale that suits the sides best: least squares, so a long wall says more than a short one. */
const fitted = (sides: Side[]) =>
	sides.reduce((sum, { share, cm }) => sum + share * cm, 0) /
	sides.reduce((sum, { share }) => sum + share * share, 0);

/**
 * The same, by the sides that agree: a room that is drawn wrong must not change the others.
 * With as many on each side, the first that was measured decides.
 */
function scaleOf(sides: Side[]): number {
	let best: Side[] = [];
	for (const one of sides) {
		const cm = one.cm / one.share;
		const agree = sides.filter((side) => !isFar(side.cm - side.share * cm, side.share * cm));
		if (agree.length > best.length) best = agree;
	}
	return fitted(best);
}

/** The plan as the household's measurements make it. `measures` come in the order they were taken. */
export function correctPlan(
	rooms: Room[],
	measures: Measure[],
	line: PlanScale | null,
	ratio: number
): CorrectedPlan {
	const lineCm = line && drawingWidthCm(line, ratio);
	const { of } = measuresOf(rooms, measures);
	const doubts: (Doubt | null)[] = rooms.map(() => null);
	const used = new Set<number>();
	const sides: Side[] = [];

	const order = measures.flatMap((measure) => {
		const at = of.indexOf(measure);
		return at >= 0 && hasSize(measure) ? [at] : [];
	});
	for (const at of order) {
		const measure = of[at]!;
		const shares = {
			width_cm: rooms[at].x2 - rooms[at].x1,
			length_cm: (rooms[at].y2 - rooms[at].y1) / ratio
		};
		const own = ROOM_SIDES.flatMap((side) => {
			const cm = measure[side];
			return cm === null ? [] : [{ side, share: shares[side], cm, ok: measure[okOf[side]] }];
		});
		const isFirst = sides.length === 0;
		const expected = isFirst ? lineCm : scaleOf(sides);
		// Without a scale the two sides of the first room can still be held against each other.
		const scale = expected ?? fitted(own);
		const isOff = ({ cm, share }: Side, by: number, limit?: typeof APART) =>
			isFar(cm - share * by, share * by, limit);
		/** The sides that nobody has said yes to and that are far from what was expected. */
		const wrongOf = (all: typeof own) => {
			const settled = all.filter(({ ok }) => ok);
			return all.filter((side) => {
				if (side.ok) return false;
				if (!isFirst) return isOff(side, scale);
				// Beside a side that is odd but right, either scale will do.
				if (settled.length > 0)
					return isOff(side, scale, FIRST_APART) && isOff(side, fitted(settled));
				return isOff(side, scale, FIRST_APART) || isOff(side, fitted(all));
			});
		};
		const wrong = wrongOf(own);
		const [first] = own;
		const other = shares[first.side === 'width_cm' ? 'length_cm' : 'width_cm'] * scale;
		const swapped =
			own.length === 2
				? wrong.length > 0 &&
					wrongOf([
						{ ...own[0], cm: own[1].cm, ok: false },
						{ ...own[1], cm: own[0].cm, ok: false }
					]).length === 0
				: // One number that is the room's other side changes the whole home when it is the first.
					expected !== null &&
					!first.ok &&
					isOff(first, scale) &&
					Math.abs(first.cm - other) <= Math.max(LIKE_CM, other * LIKE_SHARE);
		if (wrong.length > 0 || swapped) {
			const off = ({ cm, share }: Side) => Math.abs(cm - share * scale);
			const [most] = (wrong.length > 0 ? wrong : own).toSorted((a, b) => off(b) - off(a));
			doubts[at] = {
				side: most.side,
				cm: most.cm,
				expected: Math.round(most.share * scale),
				by: !isFirst ? 'measures' : lineCm ? 'line' : 'other_side',
				swapped
			};
			continue;
		}
		used.add(at);
		sides.push(...own);
	}

	const drawingCm = sides.length > 0 ? scaleOf(sides) : lineCm;
	const sizes = rooms.map((_, i) => ({
		width: used.has(i) ? (of[i]?.width_cm ?? null) : null,
		length: used.has(i) ? (of[i]?.length_cm ?? null) : null
	}));
	return {
		drawingCm,
		lineCm,
		byMeasure: sides.length > 0,
		rooms: drawingCm && used.size > 0 ? resized(rooms, sizes, drawingCm, ratio) : rooms,
		measured: sizes.map(({ width, length }) => ({
			width: width !== null,
			length: length !== null
		})),
		doubts
	};
}

/** Rooms no further apart than this have only a wall between them. */
const WALL_CM = 50;
const ROUNDS = 400;
const STILL_CM = 1e-4;
/** What a room that is not measured keeps when its neighbours grow. */
const LEAST_CM = 40;

type Span = { from: number; to: number; size: number | null };

/**
 * Rooms along one direction, moved as little as gives every measured one its size while the walls
 * between them stay as thick as they are drawn. A room that is not measured gives way: the wall
 * was somewhere else than on the drawing. `beside` says which rooms face each other.
 */
function settle(spans: Span[], beside: (a: number, b: number) => boolean): void {
	const walls: { before: number; after: number; gap: number; atLeast: boolean }[] = [];
	for (const [before, a] of spans.entries()) {
		for (const [after, b] of spans.entries()) {
			const gap = b.from - a.to;
			if (before === after || gap < -1 || !beside(before, after)) continue;
			// What is further away must only not be run into.
			walls.push({ before, after, gap: Math.min(gap, WALL_CM), atLeast: gap > WALL_CM });
		}
	}
	const keepSize = (span: Span) => {
		const least = span.size ?? Math.max(span.to - span.from, LEAST_CM);
		const change = (least - (span.to - span.from)) / 2;
		span.from -= change;
		span.to += change;
		return Math.abs(change);
	};
	for (let round = 0; round < ROUNDS; round++) {
		let moved = 0;
		for (const span of spans) if (span.size !== null) moved = Math.max(moved, keepSize(span));
		for (const { before, after, gap, atLeast } of walls) {
			const [a, b] = [spans[before], spans[after]];
			const off = gap - (b.from - a.to);
			if (atLeast && off <= 0) continue;
			// One that is not measured gives way with its wall; two alike share it.
			const [fixedA, fixedB] = [a.size !== null, b.size !== null];
			const shareB = fixedA === fixedB ? 0.5 : fixedA ? 1 : 0;
			a.to -= off * (1 - shareB);
			if (fixedA) a.from -= off * (1 - shareB);
			b.from += off * shareB;
			if (fixedB) b.to += off * shareB;
			moved = Math.max(moved, Math.abs(off));
		}
		if (moved < STILL_CM) break;
	}
	// The measured size is what a member knows, so it is right to the last.
	for (const span of spans) keepSize(span);
}

/** The rooms with their measured sizes, still as shares of the drawing. */
function resized(
	rooms: Room[],
	sizes: { width: number | null; length: number | null }[],
	drawingCm: number,
	ratio: number
): Room[] {
	const down = drawingCm / ratio;
	const facing =
		(from: 'x1' | 'y1', to: 'x2' | 'y2', cm: number) =>
		(a: number, b: number): boolean =>
			(Math.min(rooms[a][to], rooms[b][to]) - Math.max(rooms[a][from], rooms[b][from])) * cm > 5;
	const across = rooms.map(({ x1, x2 }, i) => ({
		from: x1 * drawingCm,
		to: x2 * drawingCm,
		size: sizes[i].width
	}));
	const along = rooms.map(({ y1, y2 }, i) => ({
		from: y1 * down,
		to: y2 * down,
		size: sizes[i].length
	}));
	settle(across, facing('y1', 'y2', down));
	settle(along, facing('x1', 'x2', drawingCm));
	return rooms.map(({ name }, i) => ({
		name,
		x1: across[i].from / drawingCm,
		x2: across[i].to / drawingCm,
		y1: along[i].from / down,
		y2: along[i].to / down
	}));
}

/** What is worth doing next, and why. */
export type Next =
	| { why: 'scale' | 'furniture'; room: number; side: 'width_cm' | 'length_cm' }
	/** A room's measurements wait for a yes. */
	| { why: 'answer'; room: number }
	/** The scale is right, and no furniture is known to stand tight. */
	| { why: 'enough' };

/** Furniture with more room than this to every wall is in no doubt. */
const TIGHT_CM = 40;

/**
 * One long wall first, since it corrects the scale for the whole home. Then the rooms where the
 * furniture is closest to the walls, or past them. Null without rooms.
 */
export function measureNext(
	{ rooms, measured, doubts, drawingCm, byMeasure }: CorrectedPlan,
	pieces: { piece: Pick<Furniture, 'width_cm' | 'depth_cm'>; place: Place }[],
	ratio: number
): Next | null {
	if (rooms.length === 0) return null;
	const asked = doubts.findIndex(Boolean);
	if (!byMeasure) {
		// One that is asked about must be answered before another helps.
		if (asked >= 0) return { why: 'answer', room: asked };
		const [longest] = rooms
			.flatMap((area, room) => {
				const { width, depth } = roomCm(area, 1, ratio);
				return [
					{ room, side: 'width_cm' as const, long: width },
					{ room, side: 'length_cm' as const, long: depth }
				];
			})
			.sort((a, b) => b.long - a.long);
		return { room: longest.room, side: longest.side, why: 'scale' };
	}
	if (!drawingCm) return null;
	const [tightest] = pieces
		.flatMap(({ piece, place }) => {
			const area = roomAt(place, rooms);
			if (!area) return [];
			const room = rooms.indexOf(area);
			if (doubts[room]) return [];
			const { left, right, up, down } = gapsTo(area, piece, place, drawingCm, ratio);
			return [
				...(measured[room].width
					? []
					: [{ room, side: 'width_cm' as const, left: Math.min(left, right) }]),
				...(measured[room].length
					? []
					: [{ room, side: 'length_cm' as const, left: Math.min(up, down) }])
			];
		})
		.filter(({ left }) => left < TIGHT_CM)
		.sort((a, b) => a.left - b.left);
	if (tightest) return { why: 'furniture', room: tightest.room, side: tightest.side };
	return asked >= 0 ? { why: 'answer', room: asked } : { why: 'enough' };
}

// ---------------------------------------------------------------------------
// On its way from the viewing page (viewing-sync.svelte.ts)
// ---------------------------------------------------------------------------

/** One room's change: only the sides the member changed, or all of it taken away. */
export type MeasureChange = Pick<Measure, 'plan_url' | 'room' | 'x' | 'y'> &
	Partial<Record<MeasuredSide, number | null>> & {
		width_ok?: boolean;
		length_ok?: boolean;
		remove?: true;
		/** The saved lengths this member saw, so that the other's newer one is not replaced unseen. */
		was?: Lengths;
	};

type Lengths = Partial<Record<MeasuredSide, number | null>>;

/** What the other member measured in the meantime: only the sides that differ. */
export type OtherMeasure = { by: string | null; lengths: Lengths };

/** A change on its way, which waits for the member to say whose numbers are right. */
export type PendingMeasure = MeasureChange & { theirs?: OtherMeasure };

/** Two people hold a tape measure a little differently. */
const ALIKE_CM = 3;

/** The sides that the other member has measured since, and not as this change has them. */
export function unseen(saved: Lengths, change: MeasureChange): Lengths {
	const others: Lengths = {};
	for (const side of MEASURED_SIDES) {
		const [theirs, mine, was] = [saved[side] ?? null, change[side], change.was?.[side]];
		if (theirs === null || mine === undefined || was === undefined || theirs === was) continue;
		if (mine === null || Math.abs(theirs - mine) > ALIKE_CM) others[side] = theirs;
	}
	return others;
}

export const measureKey = (measure: Pick<Measure, 'plan_url' | 'room' | 'x' | 'y'>) => {
	const { plan_url, room, x, y } = measure;
	return isDoor(measure) ? `${plan_url}\n\n${x} ${y}` : `${plan_url}\n${room}`;
};

/** Checks a change that was posted, or kept on the device; null when it is not one. */
export function parseMeasureChange(raw: unknown): MeasureChange | null {
	if (typeof raw !== 'object' || raw === null) return null;
	const { plan_url, room, x, y, width_ok, length_ok, remove, was, ...rest } = raw as Record<
		string,
		unknown
	>;
	if (typeof plan_url !== 'string' || plan_url.length > 1000) return null;
	if (typeof room !== 'string' || room !== room.trim() || room.length > MAX_MEASURED_ROOM)
		return null;
	const isPoint = (value: unknown): value is number =>
		typeof value === 'number' && value >= 0 && value <= 1;
	const hasPoint = isPoint(x) && isPoint(y);
	if (!hasPoint && !(x === null && y === null)) return null;
	const base = { plan_url, room, x: hasPoint ? x : null, y: hasPoint ? y : null };
	// Only the whole home has neither a plan nor a point; a door has both.
	if (room === '' && (plan_url !== '') !== hasPoint) return null;
	if (remove === true) return { ...base, remove };
	const change: MeasureChange = base;
	const allowed: readonly MeasuredSide[] = isDoor(base)
		? ['door_cm']
		: room === ''
			? ['height_cm']
			: ['width_cm', 'length_cm'];
	for (const side of MEASURED_SIDES) {
		const value = rest[side];
		if (value === undefined) continue;
		if (!allowed.includes(side)) return null;
		if (value !== null && !isMeasurable(value, side)) return null;
		change[side] = value;
	}
	if (typeof width_ok === 'boolean') change.width_ok = width_ok;
	if (typeof length_ok === 'boolean') change.length_ok = length_ok;
	if (typeof was === 'object' && was !== null) {
		const seen: Lengths = {};
		for (const side of MEASURED_SIDES) {
			const value = (was as Record<string, unknown>)[side];
			if (value === null || isMeasurable(value, side)) seen[side] = value;
		}
		change.was = seen;
	}
	return change;
}

/** The saved measurements with what is not saved yet over them, in the order they were taken. */
export function withChanges(
	saved: Measure[],
	changes: Record<string, PendingMeasure>
): (Measure & { unsaved: boolean; theirs?: OtherMeasure })[] {
	const known = new Set(saved.map(measureKey));
	const added = Object.values(changes).filter((change) => !known.has(measureKey(change)));
	const nothing = {
		width_cm: null,
		length_cm: null,
		height_cm: null,
		width_ok: false,
		length_ok: false
	};
	return [...saved, ...added.map((change) => ({ ...nothing, ...change }))].flatMap((measure) => {
		const key = measureKey(measure);
		const change = Object.hasOwn(changes, key) ? changes[key] : undefined;
		if (change?.remove) return [];
		const now = { ...measure, ...change, unsaved: change !== undefined };
		return MEASURED_SIDES.some((side) => typeof now[side] === 'number') ? [now] : [];
	});
}
