/** A page one tap away, for `AnswerRows.svelte`. */
export type AnswerRow = {
	href: string;
	label: string;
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
