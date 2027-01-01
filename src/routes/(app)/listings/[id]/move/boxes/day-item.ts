import type { Done, TickChange, Ticks } from '#lib/moving-day.ts';

/** A box or a piece of furniture as moving day shows it (spec 7.19). */
export type DayItem = {
	what: TickChange['what'];
	id: string;
	/** "Box 12", or the furniture's own name. */
	name: string;
	/** Furniture has none. */
	number: number | null;
	room: string | null;
	letter: string | null;
	/** The room's tape, in words. */
	tape: string | null;
	marks: string[];
	/** Marked to be opened first: it goes last into the van. */
	first: boolean;
	ticks: Ticks;
};

/** A box as unpacking shows it. */
export type UnpackItem = DayItem & {
	number: number;
	contents: string;
	/** What broke on the way. */
	damage: string;
	photos: number;
	done: Done | null;
};

/** Which box unpacking shows, and the room it is in. */
export type UnpackAt = {
	/** As `groupKey()` names it; null until there is one. */
	group: string | null;
	box: string | null;
	/** The room that was just emptied, before this one. */
	finished: string | null;
};
