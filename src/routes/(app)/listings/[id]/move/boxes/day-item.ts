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
	ticks: Ticks;
};

/** A box as unpacking shows it. */
export type UnpackItem = DayItem & {
	number: number;
	contents: string;
	/** Marked to be opened first. */
	first: boolean;
	done: Done | null;
};
