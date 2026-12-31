/** What the page answers when a label is read (spec 7.19), shown by Scanner.svelte. */
export type ScanAnswer = {
	ok: boolean;
	text: string;
	/** Where the box goes, before anything else: it is asked at the door. */
	place?: { letter: string | null; name: string };
	/** What else to know about it: its marks, or what it holds. */
	detail?: string;
	/** What can be done with it. */
	choices?: { label: string; act: () => ScanAnswer }[];
	/** The page shows the rest: the scanner closes. */
	close?: boolean;
	/** Takes back what was just done. */
	undo?: () => string;
};
