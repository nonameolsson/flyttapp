/** The link for those who help with the move (spec 7.19, issue #356). Pure, so it is tested. */
import { formText } from '#lib/form.ts';
import { parseRooms, roomAt, type Room } from '#lib/furniture.ts';
import { addDays } from '#lib/move-plan.ts';
import { roomNamed, tapeLabel } from '#lib/moving-day.ts';
import { isDay } from '#lib/queues.ts';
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

export type HelperLinkValues = { until: string; language: Language };

/** What the form asks for; not `ok` when the last day is not one that can be chosen. */
export function parseHelperLinkForm(
	form: FormData,
	today: string
): { ok: boolean; values: HelperLinkValues } {
	const until = formText(form, 'until').trim();
	return {
		ok: isDay(until) && until >= today && until <= addDays(today, HELPER_LINK_DAYS.max),
		values: { until, language: formText(form, 'language') === 'en' ? 'en' : 'sv' }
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
};
export type HelperPage = {
	rooms: HelperRoom[];
	/** Boxes that nobody has chosen a room for. */
	loose: HelperBox[];
	sketches: Sketch[];
};

/** A lying A4, as most drawings are: only for one whose shape is not known. */
const USUAL_RATIO = Math.SQRT2;

const key = (name: string) => name.trim().toLocaleLowerCase('sv');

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

/** The rooms in place to each other, without the empty paper around them. */
function sketchOf(rooms: Room[], ratio: number, letterOf: (name: string) => string | null): Sketch {
	const left = Math.min(...rooms.map(({ x1 }) => x1));
	const top = Math.min(...rooms.map(({ y1 }) => y1));
	const width = Math.max(...rooms.map(({ x2 }) => x2)) - left;
	const height = Math.max(...rooms.map(({ y2 }) => y2)) - top;
	return {
		ratio: (width / height) * ratio,
		rooms: rooms.map(({ name, x1, y1, x2, y2 }) => ({
			name,
			letter: letterOf(name),
			x1: (x1 - left) / width,
			y1: (y1 - top) / height,
			x2: (x2 - left) / width,
			y2: (y2 - top) / height
		}))
	};
}

/** What the page shows: every room that something goes to, by letter and then by name. */
export function helperPage(payload: HelperPayload, locale: Language): HelperPage {
	const drawn = payload.plans.map((plan) => parseRooms(plan.rooms) ?? []);
	const plans = namedRooms(drawn).map((rooms, i) => ({ ...payload.plans[i], rooms }));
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
	return {
		rooms: [...byName.values()].sort(
			(a, b) =>
				Number(!a.letter) - Number(!b.letter) ||
				(a.letter ?? a.name).localeCompare(b.letter ?? b.name, 'sv', { numeric: true })
		),
		loose: payload.boxes.filter((box) => !box.room),
		sketches: plans
			.filter(({ rooms }) => rooms.length > 0)
			.map(({ rooms, ratio }) =>
				sketchOf(
					rooms,
					ratio ?? USUAL_RATIO,
					(name) => roomNamed(payload.rooms, name)?.letter ?? null
				)
			)
	};
}

export type BoxAnswer = { number: number; box: HelperBox | null; room: HelperRoom | null };

/** Where the box with the typed number goes; null until a number is typed. */
export function whereTo(page: HelperPage, typed: string): BoxAnswer | null {
	const digits = /^\D*(\d{1,3})\s*$/.exec(typed)?.[1];
	if (!digits) return null;
	const number = Number(digits);
	const isIt = (box: HelperBox) => box.number === number;
	const room = page.rooms.find(({ boxes }) => boxes.some(isIt)) ?? null;
	return { number, room, box: (room?.boxes ?? page.loose).find(isIt) ?? null };
}
