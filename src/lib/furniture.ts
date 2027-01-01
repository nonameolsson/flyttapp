import { formText } from '#lib/form.ts';
import type { FurnitureChoice } from '#lib/furniture-choice.ts';
import { decimalNumber } from '#lib/typed-number.ts';

/**
 * "Does our furniture fit?" (spec 7.21): the household's furniture drawn to
 * scale on a home's floor plan. A member draws a line along something they know
 * the length of, or accepts the one AI found (plan-reading.ts), and everything
 * else follows from it. Positions are shares of the drawing's width and height.
 */

export type Furniture = {
	id: string;
	name: string;
	width_cm: number;
	depth_cm: number;
	/** Null until a member has written it; then guessed from the name (`heightOf()`). */
	height_cm?: number | null;
	/** Taken apart when it is moved, such as a bed frame. */
	in_parts?: boolean;
	/** False for a piece that is not carried along to the new home. */
	coming?: boolean;
	/** What becomes of it in the move (`furniture-choice.ts`); null while nobody has decided. */
	choice?: FurnitureChoice | null;
};

export type Point = { x: number; y: number };

/** A line on the drawing and its real length. */
export type PlanScale = {
	ax: number;
	ay: number;
	bx: number;
	by: number;
	length_cm: number;
};

/** What the household has said about a door; its place is exactly the one AI read. */
export type PlanDoor = Point & { width_cm: number | null; is_front: boolean };

/** The middle of a piece, and its turn in degrees clockwise. */
export type Place = Point & { turn: number };

/** A room as an upright rectangle inside its walls. */
export type Room = { name: string; x1: number; y1: number; x2: number; y2: number };

export const MAX_ROOMS = 40;
export const MAX_ROOM_NAME = 40;
/** The least a room's side may be, as a share of the drawing. */
export const MIN_ROOM = 0.01;

export const MAX_FURNITURE = 60;
export const MAX_FURNITURE_NAME = 40;
/** How many alike can be added at once, such as chairs. */
export const MAX_ALIKE = 12;
export const FURNITURE_CM = { min: 10, max: 600 };
export const HEIGHT_CM = { min: 1, max: 300 };
export const DOOR_CM = { min: 40, max: 300 };
export const LINE_CM = { min: 10, max: 5000 };
/** A line shorter than this share of the drawing's width gives too rough a scale. */
export const MIN_LINE = 0.03;

/**
 * A length as people type it: "140", "140 cm", "1,4 m". Without a unit it is
 * in the field's own.
 */
export function lengthInCm(raw: string, unit: 'cm' | 'm'): number | null {
	const text = raw.replace(/\s/g, '').toLowerCase();
	const stated = /(cm|m)$/.exec(text)?.[1] ?? unit;
	const number = decimalNumber(text.replace(/(cm|m)$/, ''));
	return number === null ? null : Math.round(stated === 'm' ? number * 100 : number);
}

const within = (cm: number | null, { min, max }: { min: number; max: number }): cm is number =>
	cm !== null && cm >= min && cm <= max;

export type FurnitureErrors = Partial<
	Record<'name' | 'width' | 'depth' | 'height' | 'count', true>
>;

export function parseFurnitureForm(
	form: FormData
): { ok: true; value: Omit<Furniture, 'id'> } | { ok: false; errors: FurnitureErrors } {
	const name = formText(form, 'name');
	const width = lengthInCm(formText(form, 'width'), 'cm');
	const depth = lengthInCm(formText(form, 'depth'), 'cm');
	const height = parseHeight(formText(form, 'height'));
	const errors: FurnitureErrors = {};
	if (!name || name.length > MAX_FURNITURE_NAME) errors.name = true;
	if (!within(width, FURNITURE_CM)) errors.width = true;
	if (!within(depth, FURNITURE_CM)) errors.depth = true;
	if (height === undefined) errors.height = true;
	if (
		errors.name ||
		height === undefined ||
		!within(width, FURNITURE_CM) ||
		!within(depth, FURNITURE_CM)
	) {
		return { ok: false, errors };
	}
	return {
		ok: true,
		value: {
			name,
			width_cm: width,
			depth_cm: depth,
			height_cm: height,
			in_parts: form.get('in_parts') !== null
		}
	};
}

/** A door is known by where AI saw it. */
export const doorKey = ({ x, y }: Point) => `${x} ${y}`;

/** A door's width as typed; empty takes it back. Undefined when it is no door's width. */
export function parseDoorWidth(raw: string): number | null | undefined {
	if (raw.trim() === '') return null;
	const cm = lengthInCm(raw, 'cm');
	return within(cm, DOOR_CM) ? cm : undefined;
}

/** A piece's height as typed; empty takes it back. Undefined when it is no height. */
export function parseHeight(raw: string): number | null | undefined {
	if (raw.trim() === '') return null;
	const cm = lengthInCm(raw, 'cm');
	return within(cm, HEIGHT_CM) ? cm : undefined;
}

/** Which door a form is about, or null. */
export function parseDoorPlace(form: FormData): Point | null {
	const [x, y] = ['x', 'y'].map((name) => {
		const text = formText(form, name);
		return text === '' ? NaN : Number(text);
	});
	return isByDrawing(x) && isByDrawing(y) ? { x, y } : null;
}

/** How many alike to add; 1 when the field is left empty, null when it is not a number of them. */
export function parseCount(raw: string): number | null {
	const text = raw.trim();
	if (text === '') return 1;
	const count = /^\d{1,3}$/.test(text) ? Number(text) : 0;
	return count >= 1 && count <= MAX_ALIKE ? count : null;
}

/** "Stol 1", "Stol 2" …, so that they can be told apart; a single one keeps its name. */
export function alikeNames(name: string, count: number): string[] {
	if (count === 1) return [name];
	return Array.from({ length: count }, (_, i) => {
		const number = ` ${i + 1}`;
		return name.slice(0, MAX_FURNITURE_NAME - number.length).trimEnd() + number;
	});
}

const isShare = (value: unknown): value is number =>
	typeof value === 'number' && value >= 0 && value <= 1;

/**
 * How far outside the drawing something of the home may be, as a share of it: a landlord's
 * picture often ends right at the walls, and a balcony is outside them. The database allows
 * the same (`private.valid_plan_rooms()` and the like): change both together.
 */
export const OUTSIDE = 0.5;
/** A place on the drawing or on the empty paper around it. */
export const isByDrawing = (value: unknown): value is number =>
	typeof value === 'number' && value >= -OUTSIDE && value <= 1 + OUTSIDE;

export type ScaleProblem = 'length' | 'line';

export function parseScaleForm(
	form: FormData
): { ok: true; value: PlanScale } | { ok: false; problem: ScaleProblem } {
	const [ax, ay, bx, by] = ['ax', 'ay', 'bx', 'by'].map((name) => {
		const text = formText(form, name);
		return text === '' ? NaN : Number(text);
	});
	if (![ax, ay, bx, by].every(isShare) || (ax === bx && ay === by)) {
		return { ok: false, problem: 'line' };
	}
	const length_cm = lengthInCm(formText(form, 'length'), 'm');
	if (!within(length_cm, LINE_CM)) return { ok: false, problem: 'length' };
	return { ok: true, value: { ax, ay, bx, by, length_cm } };
}

/** The drawing's width over its height, as the browser saw it; null when it did not say. */
export function parseRatio(raw: string): number | null {
	const ratio = Number(raw);
	return ratio >= 0.05 && ratio <= 20 ? ratio : null;
}

/** How long a line is, as a share of the drawing's width. `ratio` is its width over its height. */
export function lineShare(a: Point, b: Point, ratio: number): number {
	return Math.hypot(b.x - a.x, (b.y - a.y) / ratio);
}

/** How wide the whole drawing is in reality, or null while the line is too short to tell. */
export function drawingWidthCm(scale: PlanScale, ratio: number): number | null {
	const share = lineShare({ x: scale.ax, y: scale.ay }, { x: scale.bx, y: scale.by }, ratio);
	return share < MIN_LINE ? null : scale.length_cm / share;
}

/** Keeps a point on the drawing, with no more decimals than the eye can tell. */
export const onDrawing = (at: Point): Point => keptWithin(at, 0);

/** Keeps a point on the drawing or on the paper around it. */
export const byDrawing = (at: Point): Point => keptWithin(at, OUTSIDE);

function keptWithin({ x, y }: Point, out: number): Point {
	const rounded = (value: number) =>
		Math.round(Math.min(1 + out, Math.max(0 - out, value)) * 1e4) / 1e4;
	return { x: rounded(x), y: rounded(y) };
}

/** A room with its corners in order, or null when it is too small to be one. */
export function tidyRoom({ name, ...room }: Room): Room | null {
	const [a, b] = [
		byDrawing({ x: Math.min(room.x1, room.x2), y: Math.min(room.y1, room.y2) }),
		byDrawing({ x: Math.max(room.x1, room.x2), y: Math.max(room.y1, room.y2) })
	];
	if (b.x - a.x < MIN_ROOM || b.y - a.y < MIN_ROOM) return null;
	return { name, x1: a.x, y1: a.y, x2: b.x, y2: b.y };
}

/** Rooms as they are sent and kept; null when any of them is not a room. */
export function parseRooms(value: unknown): Room[] | null {
	if (!Array.isArray(value) || value.length > MAX_ROOMS) return null;
	const rooms: Room[] = [];
	for (const item of value as unknown[]) {
		if (typeof item !== 'object' || item === null) return null;
		const { name, x1, y1, x2, y2 } = item as Record<string, unknown>;
		if (typeof name !== 'string' || name.trim().length > MAX_ROOM_NAME || !name.trim()) return null;
		if (![x1, y1, x2, y2].every(isByDrawing)) return null;
		const room = tidyRoom({ name: name.trim(), x1, y1, x2, y2 } as Room);
		if (!room) return null;
		rooms.push(room);
	}
	return rooms;
}

/** The whole room somewhere else, as large as before and no more than `out` outside the drawing. */
export function movedRoom(room: Room, to: Point, out = 0): Room {
	const [w, h] = [room.x2 - room.x1, room.y2 - room.y1];
	const a = keptWithin({ x: Math.min(to.x, 1 + out - w), y: Math.min(to.y, 1 + out - h) }, out);
	const b = keptWithin({ x: a.x + w, y: a.y + h }, out);
	return { name: room.name, x1: a.x, y1: a.y, x2: b.x, y2: b.y };
}

/** The room with its top left (0) or bottom right (1) corner somewhere else, never turned inside out. */
export function resizedRoom(room: Room, corner: 0 | 1, to: Point, out = 0): Room {
	const { x, y } = keptWithin(to, out);
	const least = MIN_ROOM * 2;
	return corner === 0
		? { ...room, x1: Math.min(x, room.x2 - least), y1: Math.min(y, room.y2 - least) }
		: { ...room, x2: Math.max(x, room.x1 + least), y2: Math.max(y, room.y1 + least) };
}

/** The room that a point is in; the smallest one where they overlap. */
export function roomAt({ x, y }: Point, rooms: Room[]): Room | null {
	return rooms
		.filter((room) => x >= room.x1 && x <= room.x2 && y >= room.y1 && y <= room.y2)
		.reduce<Room | null>(
			(best, room) => (best && areaOf(best) <= areaOf(room) ? best : room),
			null
		);
}

/** A room's width and depth in reality, by how wide the whole drawing is. */
export function roomCm(room: Room, drawingCm: number, ratio: number) {
	return {
		width: (room.x2 - room.x1) * drawingCm,
		depth: ((room.y2 - room.y1) * drawingCm) / ratio
	};
}

/** A turn of so many degrees more, from 0 to 359. */
export const turned = (turn: number, by: number) => (((turn + by) % 360) + 360) % 360;

/** How much of the drawing a turned piece takes, from its middle to each side, as shares. */
export function reach(
	piece: Pick<Furniture, 'width_cm' | 'depth_cm'>,
	turn: number,
	drawingCm: number,
	ratio: number
): Point {
	const angle = (turn * Math.PI) / 180;
	const [cos, sin] = [Math.abs(Math.cos(angle)), Math.abs(Math.sin(angle))];
	return {
		x: (piece.width_cm * cos + piece.depth_cm * sin) / 2 / drawingCm,
		y: ((piece.width_cm * sin + piece.depth_cm * cos) / 2 / drawingCm) * ratio
	};
}

type Box = Omit<Room, 'name'>;
const boxAt = ({ x, y }: Point, half: Point): Box => ({
	x1: x - half.x,
	y1: y - half.y,
	x2: x + half.x,
	y2: y + half.y
});
const overlap = (a: Box, b: Box) => a.x1 < b.x2 && b.x1 < a.x2 && a.y1 < b.y2 && b.y1 < a.y2;
const areaOf = (box: Box) => (box.x2 - box.x1) * (box.y2 - box.y1);

export type Gaps = { left: number; right: number; up: number; down: number };

/**
 * How far it is from a piece to the sides of the room its middle is in, in cm;
 * below zero where it reaches past one. A fact about rooms that may be wrong,
 * never an answer to whether the piece fits.
 */
export function gapsTo(
	room: Room,
	piece: Pick<Furniture, 'width_cm' | 'depth_cm'>,
	place: Place,
	drawingCm: number,
	ratio: number
): Gaps {
	const box = boxAt(place, reach(piece, place.turn, drawingCm, ratio));
	const down = drawingCm / ratio;
	return {
		left: Math.round((box.x1 - room.x1) * drawingCm),
		right: Math.round((room.x2 - box.x2) * drawingCm),
		up: Math.round((box.y1 - room.y1) * down),
		down: Math.round((room.y2 - box.y2) * down)
	};
}

const STEPS = 12;
/** The free spot nearest the middle of an area, or null when there is none. */
function freeSpot(area: Box, half: Point, taken: Box[]): Point | null {
	const [w, h] = [area.x2 - area.x1 - 2 * half.x, area.y2 - area.y1 - 2 * half.y];
	if (w < 0 || h < 0) return null;
	let best: { at: Point; off: number } | null = null;
	for (let i = 0; i <= STEPS; i++) {
		for (let j = 0; j <= STEPS; j++) {
			const at = {
				x: area.x1 + half.x + (w * i) / STEPS,
				y: area.y1 + half.y + (h * j) / STEPS
			};
			const off = Math.hypot(i - STEPS / 2, j - STEPS / 2);
			if (best && best.off <= off) continue;
			if (!taken.some((box) => overlap(box, boxAt(at, half)))) best = { at, off };
		}
	}
	return best && best.at;
}

/** New pieces keep this far from the others, so that each can be taken hold of. */
const APART_CM = 25;

const WHOLE: Box = { x1: 0.1, y1: 0.1, x2: 0.9, y2: 0.9 };

/**
 * Where a new piece is put: free floor in the largest room that has it, or on
 * the drawing while no rooms are known.
 */
export function firstPlace(
	piece: Pick<Furniture, 'width_cm' | 'depth_cm'>,
	pieces: { piece: Pick<Furniture, 'width_cm' | 'depth_cm'>; place: Place }[],
	rooms: Room[],
	drawingCm: number,
	ratio: number
): Place {
	const half = reach(piece, 0, drawingCm, ratio);
	const taken = pieces.map(({ piece, place }) => {
		const { x, y } = reach(piece, place.turn, drawingCm, ratio);
		const apart = APART_CM / drawingCm;
		return boxAt(place, { x: x + apart, y: y + apart * ratio });
	});
	for (const area of [...rooms.toSorted((a, b) => areaOf(b) - areaOf(a)), WHOLE]) {
		const free = freeSpot(area, half, taken);
		if (free) return { ...byDrawing(free), turn: 0 };
	}
	const step = (pieces.length % 6) * 0.04;
	return { ...onDrawing({ x: 0.4 + step, y: 0.4 + step }), turn: 0 };
}

/** A new room to correct, beside the others where there is space. */
export function newRoom(name: string, rooms: Room[]): Room {
	const half = { x: 0.1, y: 0.1 };
	const step = (rooms.length % 6) * 0.04;
	const at = freeSpot({ x1: 0, y1: 0, x2: 1, y2: 1 }, half, rooms) ?? {
		x: 0.4 + step,
		y: 0.4 + step
	};
	return movedRoom({ name, ...boxAt(at, half) }, { x: at.x - half.x, y: at.y - half.y });
}

/** A drawing is rarely narrower or wider than this in reality, in cm. */
const LIKELY_CM = { min: 200, max: 4000 };
/** The drawing's area over the home's own: walls and margins add, a whole floor of homes adds more. */
const LIKELY_SHARE = { min: 0.6, max: 8 };

/** Whether a scale makes the drawing unlikely for the home; a warning, never a stop. */
export function unlikelyWidth(
	drawingCm: number,
	ratio: number,
	sizeM2: number | null
): 'large' | 'small' | null {
	if (drawingCm < LIKELY_CM.min) return 'small';
	if (drawingCm > LIKELY_CM.max) return 'large';
	if (!sizeM2) return null;
	const share = drawingCm ** 2 / ratio / 10_000 / sizeM2;
	return share < LIKELY_SHARE.min ? 'small' : share > LIKELY_SHARE.max ? 'large' : null;
}

/** One move, as the page sends it; `place` is null for a piece taken off the plan. */
export type PlaceChange = {
	plan: string;
	furniture: string;
	place: Place | null;
	/** The page shows the plan left to right, and `place` is as it is shown. */
	mirrored: boolean;
};

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function parsePlaceChange(body: unknown): PlaceChange | null {
	if (typeof body !== 'object' || body === null) return null;
	const { plan, furniture, place, mirrored: turned } = body as Record<string, unknown>;
	const mirrored = turned === true;
	if (typeof plan !== 'string' || typeof furniture !== 'string' || !UUID.test(furniture)) {
		return null;
	}
	if (place === null) return { plan, furniture, place: null, mirrored };
	if (typeof place !== 'object') return null;
	const { x, y, turn } = place as Record<string, unknown>;
	if (!isByDrawing(x) || !isByDrawing(y)) return null;
	if (typeof turn !== 'number' || !Number.isInteger(turn) || turn < 0 || turn > 359) return null;
	return { plan, furniture, place: { x, y, turn }, mirrored };
}
