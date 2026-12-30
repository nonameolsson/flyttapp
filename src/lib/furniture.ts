import { formText } from '#lib/form.ts';
import { decimalNumber } from '#lib/typed-number.ts';

/**
 * "Does our furniture fit?" (spec 7.21): the household's furniture drawn to
 * scale on a home's floor plan. A member draws a line along something they know
 * the length of, or accepts the one AI found (plan-reading.ts), and everything
 * else follows from it. Positions are shares of the drawing's width and height.
 */

export type Furniture = { id: string; name: string; width_cm: number; depth_cm: number };

export type Point = { x: number; y: number };

/** A line on the drawing and its real length. */
export type PlanScale = {
	ax: number;
	ay: number;
	bx: number;
	by: number;
	length_cm: number;
};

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
export const FURNITURE_CM = { min: 10, max: 600 };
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

export type FurnitureErrors = Partial<Record<'name' | 'width' | 'depth', true>>;

export function parseFurnitureForm(
	form: FormData
): { ok: true; value: Omit<Furniture, 'id'> } | { ok: false; errors: FurnitureErrors } {
	const name = formText(form, 'name');
	const width = lengthInCm(formText(form, 'width'), 'cm');
	const depth = lengthInCm(formText(form, 'depth'), 'cm');
	const errors: FurnitureErrors = {};
	if (!name || name.length > MAX_FURNITURE_NAME) errors.name = true;
	if (!within(width, FURNITURE_CM)) errors.width = true;
	if (!within(depth, FURNITURE_CM)) errors.depth = true;
	if (errors.name || !within(width, FURNITURE_CM) || !within(depth, FURNITURE_CM)) {
		return { ok: false, errors };
	}
	return { ok: true, value: { name, width_cm: width, depth_cm: depth } };
}

const isShare = (value: unknown): value is number =>
	typeof value === 'number' && value >= 0 && value <= 1;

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

/** How long a line is, as a share of the drawing's width. `ratio` is its width over its height. */
export function lineShare(a: Point, b: Point, ratio: number): number {
	return Math.hypot(b.x - a.x, (b.y - a.y) / ratio);
}

/** How wide the whole drawing is in reality, or null while the line is too short to tell. */
export function drawingWidthCm(scale: PlanScale, ratio: number): number | null {
	const share = lineShare({ x: scale.ax, y: scale.ay }, { x: scale.bx, y: scale.by }, ratio);
	return share < MIN_LINE ? null : scale.length_cm / share;
}

const clamp = (value: number) => Math.min(1, Math.max(0, value));

/** Keeps a point on the drawing, with no more decimals than the eye can tell. */
export function onDrawing({ x, y }: Point): Point {
	const rounded = (value: number) => Math.round(clamp(value) * 1e4) / 1e4;
	return { x: rounded(x), y: rounded(y) };
}

/** A room with its corners in order, or null when it is too small to be one. */
export function tidyRoom({ name, ...room }: Room): Room | null {
	const [a, b] = [
		onDrawing({ x: Math.min(room.x1, room.x2), y: Math.min(room.y1, room.y2) }),
		onDrawing({ x: Math.max(room.x1, room.x2), y: Math.max(room.y1, room.y2) })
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
		if (!isShare(x1) || !isShare(y1) || !isShare(x2) || !isShare(y2)) return null;
		const room = tidyRoom({ name: name.trim(), x1, y1, x2, y2 });
		if (!room) return null;
		rooms.push(room);
	}
	return rooms;
}

/** The whole room somewhere else, as large as before and still on the drawing. */
export function movedRoom(room: Room, to: Point): Room {
	const [w, h] = [room.x2 - room.x1, room.y2 - room.y1];
	const a = onDrawing({ x: Math.min(to.x, 1 - w), y: Math.min(to.y, 1 - h) });
	const b = onDrawing({ x: a.x + w, y: a.y + h });
	return { name: room.name, x1: a.x, y1: a.y, x2: b.x, y2: b.y };
}

/** The room with its top left (0) or bottom right (1) corner somewhere else, never turned inside out. */
export function resizedRoom(room: Room, corner: 0 | 1, to: Point): Room {
	const { x, y } = onDrawing(to);
	const least = MIN_ROOM * 2;
	return corner === 0
		? { ...room, x1: Math.min(x, room.x2 - least), y1: Math.min(y, room.y2 - least) }
		: { ...room, x2: Math.max(x, room.x1 + least), y2: Math.max(y, room.y1 + least) };
}

/** The room that a point is in; the smallest one where they overlap. */
export function roomAt({ x, y }: Point, rooms: Room[]): Room | null {
	const area = (room: Room) => (room.x2 - room.x1) * (room.y2 - room.y1);
	return rooms
		.filter((room) => x >= room.x1 && x <= room.x2 && y >= room.y1 && y <= room.y2)
		.reduce<Room | null>((best, room) => (best && area(best) <= area(room) ? best : room), null);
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

/** Where the next piece is put: the middle, a little aside for each one already there. */
export function firstPlace(count: number): Place {
	const step = (count % 6) * 0.04;
	return { ...onDrawing({ x: 0.4 + step, y: 0.4 + step }), turn: 0 };
}

/** One move, as the page sends it; `place` is null for a piece taken off the plan. */
export type PlaceChange = { plan: string; furniture: string; place: Place | null };

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function parsePlaceChange(body: unknown): PlaceChange | null {
	if (typeof body !== 'object' || body === null) return null;
	const { plan, furniture, place } = body as Record<string, unknown>;
	if (typeof plan !== 'string' || typeof furniture !== 'string' || !UUID.test(furniture)) {
		return null;
	}
	if (place === null) return { plan, furniture, place: null };
	if (typeof place !== 'object') return null;
	const { x, y, turn } = place as Record<string, unknown>;
	if (!isShare(x) || !isShare(y)) return null;
	if (typeof turn !== 'number' || !Number.isInteger(turn) || turn < 0 || turn > 359) return null;
	return { plan, furniture, place: { x, y, turn } };
}
