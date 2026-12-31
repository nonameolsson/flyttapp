import type { TickChange, Ticks } from '#lib/moving-day.ts';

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
	marks: string[];
	ticks: Ticks;
};
