import type { RowIconName } from './row-icons.ts';

/** A page one tap away, for `AnswerRows.svelte`. */
export type AnswerRow = {
	/** Left out for what has nowhere to go yet: the row only says what it is. */
	href?: string;
	label: string;
	/** When a row without `href` opens, said after its answer. */
	later?: string;
	icon: RowIconName;
	/** What is behind it, said in a few words. */
	answer: string;
	/** The answer is a count: set in the app's typewriter figures. */
	figures?: boolean;
	/** The part of the answer that needs a look, in red after the rest. */
	alert?: string;
	/** It needs a look: said in red. */
	late?: boolean;
	/** Something in it is new. */
	fresh?: boolean;
};
