/** The link for those who help with the move (spec 7.19, issue #356). Pure, so it is tested. */
import { formText } from '#lib/form.ts';
import { parseRooms, roomAt, type Point, type Room } from '#lib/furniture.ts';
import { addDays } from '#lib/move-plan.ts';
import { mirrorBox, mirrorPoint, turnIf } from '#lib/plan-mirror.ts';
import { roomNamed, tapeLabel } from '#lib/moving-day.ts';
import { daysBetween, isDay } from '#lib/queues.ts';
import type { HelperPayload, Language } from '#lib/supabase/database.types.ts';

/** How long a link works: until so many days after the move, and never longer than `max`. */
export const HELPER_LINK_DAYS = { afterMove: 3, max: 30 } as const;

/** The last day that is suggested for a new link. */
export function suggestedUntil(moveOn: string | null, today: string): string {
	const last = addDays(today, HELPER_LINK_DAYS.max);
	if (!moveOn) return last;
	const after = addDays(moveOn, HELPER_LINK_DAYS.afterMove);
	return after < today ? today : after > last ? last : after;
}

/**
 * For a link that stops before the move, as when that has been put off: the day it
 * can be extended to, or null while the move is further away than a link can last.
 * Undefined when nothing is wrong.
 */
export function endsTooEarly(
	lastDay: string,
	moveOn: string | null,
	today: string
): { extendTo: string | null } | undefined {
	if (!moveOn || moveOn < today || lastDay >= moveOn) return undefined;
	const until = suggestedUntil(moveOn, today);
	return { extendTo: until >= moveOn ? until : null };
}

/** From how long before its last day a link can be extended, and by how much. */
const LAST_DAYS = { left: 2, more: 7 } as const;

/**
 * The day a link in its last days can be extended to, for those who carry longer
 * than they thought. Null before the move, and while the link has longer left.
 */
export function longerUntil(lastDay: string, moveOn: string | null, today: string): string | null {
	if (moveOn && today < moveOn) return null;
	const left = daysBetween(today, lastDay);
	return left >= 0 && left <= LAST_DAYS.left ? addDays(lastDay, LAST_DAYS.more) : null;
}

/** How long before the move Flytten suggests a link, when none works. */
const SUGGEST_DAYS = 14;

/**
 * What Flytten says about the links: the last day of the one that works longest,
 * and whether that is before the move. `suggest` while the move is near, there are
 * boxes left to carry and no link works. Null when there is nothing to say.
 */
export function helperRow(
	lastDays: readonly string[],
	{ moveOn, toCarry, today }: { moveOn: string | null; toCarry: number; today: string }
): { until: string; early: boolean } | 'suggest' | null {
	const until = lastDays
		.filter((day) => day >= today)
		.sort()
		.at(-1);
	if (until) return { until, early: endsTooEarly(until, moveOn, today) !== undefined };
	if (!moveOn || toCarry === 0) return null;
	const left = daysBetween(today, moveOn);
	return left <= SUGGEST_DAYS && left >= -HELPER_LINK_DAYS.afterMove ? 'suggest' : null;
}

/** How long a link's label may be, as the database has it. */
export const LABEL_MAX = 100;

export type HelperLinkValues = { until: string; language: Language; label: string };

/** What the form asks for; not `ok` when the last day is not one that can be chosen. */
export function parseHelperLinkForm(
	form: FormData,
	today: string
): { ok: boolean; values: HelperLinkValues } {
	const until = formText(form, 'until').trim();
	return {
		ok: isDay(until) && until >= today && until <= addDays(today, HELPER_LINK_DAYS.max),
		values: {
			until,
			language: formText(form, 'language') === 'en' ? 'en' : 'sv',
			label: formText(form, 'label').slice(0, LABEL_MAX)
		}
	};
}

export type HelperBox = HelperPayload['boxes'][number];
export type HelperRoom = {
	name: string;
	/** As on the labels and the door; null for a room that no box goes to. */
	letter: string | null;
	/** "Red tape", in words. */
	tape: string | null;
	boxes: HelperBox[];
	/** The furniture that goes there, by name. */
	furniture: string[];
};
/** One floor: its rooms as shares of what they take up together. */
export type Sketch = {
	ratio: number;
	rooms: (Room & { letter: string | null })[];
	/** The front door, when the household has said which one it is: which way it leads in, and to where. */
	front: { x: number; y: number; to: 'up' | 'down' | 'left' | 'right'; room: string } | null;
};
export type HelperPage = {
	rooms: HelperRoom[];
	/** Boxes that nobody has chosen a room for. */
	loose: HelperBox[];
	/** Each piece of furniture by name, with its room: for someone who stands with it. */
	furniture: { name: string; count: number; room: HelperRoom }[];
	sketches: Sketch[];
};

/** A lying A4, as most drawings are: only for one whose shape is not known. */
const USUAL_RATIO = Math.SQRT2;

const key = (name: string) => name.trim().toLocaleLowerCase('sv');
export const sameRoom = (one: string, other: string) => key(one) === key(other);

/** Whether there is a number to ask for. */
export const hasBoxes = ({ rooms, loose }: HelperPage) =>
	loose.length > 0 || rooms.some(({ boxes }) => boxes.length > 0);

/**
 * The plans' rooms, named as the boxes' page names them (`roomChoices()`): with a
 * number where a plan has several alike.
 */
function namedRooms(plans: readonly Room[][]): Room[][] {
	const count = (rooms: Room[], name: string) =>
		rooms.filter((room) => key(room.name) === key(name)).length;
	return plans.map((rooms) =>
		rooms.map((room, i) => {
			const name = room.name.trim();
			const most = Math.max(...plans.map((other) => count(other, name)));
			return most > 1 ? { ...room, name: `${name} ${count(rooms.slice(0, i + 1), name)}` } : room;
		})
	);
}

/** How far from a room's wall the front door may be marked, as a share of the sketch. */
const AT_WALL = 0.08;

/** The wall the front door is in, outer walls first; null when it is at none of the rooms. */
function frontOf(rooms: Room[], { x, y }: Point): Sketch['front'] {
	const within = (at: number, from: number, to: number) => at > from && at < to;
	const walls = rooms
		.flatMap((room) => {
			const [alongX, alongY] = [
				Math.min(Math.max(x, room.x1), room.x2),
				Math.min(Math.max(y, room.y1), room.y2)
			];
			return [
				{ room, to: 'down' as const, x: alongX, y: room.y1, outX: alongX, outY: room.y1 - AT_WALL },
				{ room, to: 'up' as const, x: alongX, y: room.y2, outX: alongX, outY: room.y2 + AT_WALL },
				{
					room,
					to: 'right' as const,
					x: room.x1,
					y: alongY,
					outX: room.x1 - AT_WALL,
					outY: alongY
				},
				{ room, to: 'left' as const, x: room.x2, y: alongY, outX: room.x2 + AT_WALL, outY: alongY }
			];
		})
		.map((wall) => ({
			...wall,
			far: Math.hypot(wall.x - x, wall.y - y),
			inner: rooms.some(
				(other) =>
					other !== wall.room &&
					within(wall.outX, other.x1, other.x2) &&
					within(wall.outY, other.y1, other.y2)
			)
		}))
		.filter(({ far }) => far <= AT_WALL)
		.sort((a, b) => Number(a.inner) - Number(b.inner) || a.far - b.far);
	const wall = walls[0];
	return wall ? { x: wall.x, y: wall.y, to: wall.to, room: wall.room.name } : null;
}

/** The rooms in place to each other, without the empty paper around them. */
function sketchOf(
	rooms: Room[],
	ratio: number,
	front: Point | null,
	letterOf: (name: string) => string | null
): Sketch {
	const left = Math.min(...rooms.map(({ x1 }) => x1));
	const top = Math.min(...rooms.map(({ y1 }) => y1));
	const width = Math.max(...rooms.map(({ x2 }) => x2)) - left;
	const height = Math.max(...rooms.map(({ y2 }) => y2)) - top;
	const placed = rooms.map(({ name, x1, y1, x2, y2 }) => ({
		name,
		letter: letterOf(name),
		x1: (x1 - left) / width,
		y1: (y1 - top) / height,
		x2: (x2 - left) / width,
		y2: (y2 - top) / height
	}));
	return {
		ratio: (width / height) * ratio,
		rooms: placed,
		front: front && frontOf(placed, { x: (front.x - left) / width, y: (front.y - top) / height })
	};
}

/** What the page shows: every room that something goes to, by letter and then by name. */
export function helperPage(payload: HelperPayload, locale: Language): HelperPage {
	const drawn = payload.plans.map(({ rooms, mirrored }) =>
		(parseRooms(rooms) ?? []).map((room) => turnIf(mirrored)(room, mirrorBox))
	);
	const plans = namedRooms(drawn).map((rooms, i) => {
		const { ratio, mirrored, front, furniture } = payload.plans[i];
		return {
			ratio,
			rooms,
			front: turnIf(mirrored)(front, mirrorPoint),
			furniture: furniture.map((piece) => turnIf(mirrored)(piece, mirrorPoint))
		};
	});
	const byName = new Map<string, HelperRoom>();
	const room = (name: string): HelperRoom => {
		const known = byName.get(key(name));
		if (known) return known;
		const marked = roomNamed(payload.rooms, name);
		const made: HelperRoom = {
			name: marked?.name ?? name.trim(),
			letter: marked?.letter ?? null,
			tape: marked?.tape ? tapeLabel[marked.tape](locale) : null,
			boxes: [],
			furniture: []
		};
		byName.set(key(name), made);
		return made;
	};

	for (const box of payload.boxes) if (box.room) room(box.room).boxes.push(box);
	for (const plan of plans)
		for (const { name, ...place } of plan.furniture) {
			const where = roomAt(place, plan.rooms);
			if (where) room(where.name).furniture.push(name);
		}
	const furniture: HelperPage['furniture'] = [];
	for (const where of byName.values())
		for (const name of new Set(where.furniture))
			furniture.push({
				name,
				count: where.furniture.filter((other) => other === name).length,
				room: where
			});
	return {
		furniture: furniture.sort(
			(a, b) =>
				a.name.localeCompare(b.name, 'sv', { numeric: true }) ||
				a.room.name.localeCompare(b.room.name, 'sv', { numeric: true })
		),
		rooms: [...byName.values()].sort(
			(a, b) =>
				Number(!a.letter) - Number(!b.letter) ||
				(a.letter ?? a.name).localeCompare(b.letter ?? b.name, 'sv', { numeric: true })
		),
		loose: payload.boxes.filter((box) => !box.room),
		sketches: plans
			.filter(({ rooms }) => rooms.length > 0)
			.map(({ rooms, ratio, front }) =>
				sketchOf(
					rooms,
					ratio ?? USUAL_RATIO,
					front,
					(name) => roomNamed(payload.rooms, name)?.letter ?? null
				)
			)
	};
}

export type BoxAnswer = {
	/** Null when what was typed holds no number. */
	number: string | null;
	box: HelperBox | null;
	room: HelperRoom | null;
};

/** Where the box with the typed number goes, whatever stands around it; null until something is typed. */
export function whereTo(page: HelperPage, typed: string): BoxAnswer | null {
	if (!typed.trim()) return null;
	const number = /\d+/.exec(typed)?.[0].replace(/^0+(?=\d)/, '') ?? null;
	if (!number) return { number, box: null, room: null };
	const isIt = (box: HelperBox) => box.number === Number(number);
	const room = page.rooms.find(({ boxes }) => boxes.some(isIt)) ?? null;
	return { number, room, box: (room?.boxes ?? page.loose).find(isIt) ?? null };
}
