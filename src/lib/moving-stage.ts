import {
	unpackGroups,
	type Done,
	type End,
	type Ticks,
	type UnpackGroup
} from '#lib/moving-day.ts';
import { daysBetween } from '#lib/queues.ts';

/**
 * Where a move has come with its boxes (spec 7.19): what Flytten leads with,
 * how many boxes a home usually fills and which box to open next. Pure, so it
 * can be tested.
 */

export type BoxCounts = { count: number; out: number; in: number; done: number };

/** So long after the move the boxes come before the rest of the plan. */
const UNPACK_DAYS = 30;

/**
 * What the move asks for: the evening before, on the day, or unpacking. Null
 * before that, after it without boxes and when all are done: the plan then
 * says what is next. `span` is the days things are carried, when they are more
 * than the move-in day.
 */
export function moveStage(
	moveInOn: string | null,
	today: string,
	boxes: BoxCounts | null,
	span?: { first: string; last: string }
): 'eve' | 'day' | 'unpack' | null {
	if (!moveInOn || (boxes && boxes.count > 0 && boxes.done === boxes.count)) return null;
	const ahead = daysBetween(today, span?.first ?? moveInOn);
	const left = daysBetween(today, span?.last ?? moveInOn);
	if (ahead > 1 || left < -UNPACK_DAYS) return null;
	if (!boxes || boxes.count === 0) return ahead === 1 ? 'eve' : left >= 0 ? 'day' : null;
	const begun = boxes.out > 0;
	if (boxes.in === boxes.count) return 'unpack';
	if (ahead === 1) return begun ? 'day' : 'eve';
	if (left >= 0) return 'day';
	// The last load may come the day after.
	return left === -1 && begun && boxes.done === 0 ? 'day' : 'unpack';
}

/** The home to tick for: where this phone last did, while anything is left there. */
export const endToTick = (boxes: BoxCounts, last: End | null): End =>
	last === 'in' || boxes.out >= boxes.count ? 'in' : 'out';

/**
 * How many boxes a home of this size usually fills, by the moving site Offerta's
 * table (read 2027-01-01). The home the household moves to is the
 * one whose size is known. Null outside what they count for.
 */
const USUAL: readonly [size: number, from: number, to: number][] = [
	[40, 20, 35],
	[60, 35, 55],
	[80, 55, 75],
	[110, 75, 95],
	[Infinity, 95, 130]
];
export function usualBoxes(size: number | null | undefined): { from: number; to: number } | null {
	if (!size || size < 25) return null;
	const [, from, to] = USUAL.find(([upTo]) => size <= upTo)!;
	return { from, to };
}

type Unpackable = {
	id: string;
	number: number;
	room: string | null;
	first: boolean;
	done: Done | null;
	ticks: Ticks;
};

/** Names a group: those to open first, or a room. */
export const groupKey = (group: Pick<UnpackGroup<unknown>, 'first' | 'room'>) =>
	group.first ? 'first' : `room:${group.room?.trim().toLocaleLowerCase('sv') ?? ''}`;

/**
 * The box to open now: in the room chosen, or else the one begun, and then in
 * the next. One that was skipped comes back when nothing else is left, and one
 * that is not ticked off as here waits for those that are. The box that shows
 * stays while it is closed, whatever the other phone does.
 */
export function nextToUnpack<T extends Unpackable>(
	boxes: readonly T[],
	chosen: string | null,
	skipped: ReadonlySet<string>,
	current: string | null = null
): { group: UnpackGroup<T>; box: T } | null {
	const groups = unpackGroups(boxes);
	const closed = ({ boxes }: UnpackGroup<T>) => boxes.filter((box) => !box.done);
	const order = [
		groups.find((group) => groupKey(group) === chosen),
		// Few, and needed the first evening: before a room that is begun.
		groups.find((group) => group.first),
		groups.find((group) => closed(group).length > 0 && group.boxes.some((box) => box.done)),
		...groups
	].filter((group) => group !== undefined);
	for (const passed of [false, true])
		for (const group of order) {
			const open = closed(group).filter((box) => passed || !skipped.has(box.id));
			const box =
				open.find(({ id }) => id === current) ?? open.find(({ ticks }) => ticks.in) ?? open[0];
			if (box) return { group, box };
		}
	return null;
}
