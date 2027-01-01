// CHANGELOG.md read as data: one entry per feature, newest first, in the form
// docs/agents/changelog.md sets. Pure, so the page, the layout's New mark and
// the spec that holds the file to its form all read it the same way.

export const CHANGE_KINDS = ['Added', 'Improved', 'Fixed'] as const;
export type ChangeKind = (typeof CHANGE_KINDS)[number];

/** The pages an entry can lead to (its `Page:`), named in pages.ts. */
export const CHANGE_PAGES = [
	'/',
	'/ongoing',
	'/us',
	'/us/furniture',
	'/us/features',
	'/shortlists',
	'/listings/ask',
	'/listings/new',
	'/notifications',
	'/search',
	'/search/areas',
	'/search/places',
	'/search/queues',
	'/finances',
	'/finances/summary',
	'/settings',
	'/settings/household',
	'/settings/device',
	'/settings/account'
] as const;
export type ChangePage = (typeof CHANGE_PAGES)[number];

export type ChangelogEntry = {
	/** The day the feature reached main, YYYY-MM-DD. */
	date: string;
	kind: ChangeKind;
	name: string;
	/** The date and a slug of the name: the entry's address on the page, never changed once merged. */
	anchor: string;
	/** One sentence of at most 25 words: what changed for a person. */
	lead: string;
	/** Up to five sentences more, as paragraphs. */
	rest: string[];
	/** The `Spec: 7.3. PR: #111. Page: /search.` line, or null; the page does not show it. */
	pointer: string | null;
	/** Where the feature is found, from the pointer line: the entry links there. */
	page: ChangePage | null;
	/** The line of its `##` heading, for problems. */
	line: number;
};

export type Changelog = {
	entries: ChangelogEntry[];
	/** Each entry out of form, as "line N: why". The spec fails on any. */
	problems: string[];
};

const HEADING = new RegExp(`^## (\\d{4}-\\d{2}-\\d{2}) — (${CHANGE_KINDS.join('|')}) — (\\S.*)$`);
const POINTER = /^(?:Spec|PR|Page):/;
const POINTER_FORM =
	/^(?:Spec: \d+(?:\.\d+)?(?:, \d+(?:\.\d+)?)*\.)?(?: ?PR: #\d+(?:, #\d+)*\.)?(?: ?Page: (\/[a-z/]*)\.)?$/;
export const MAX_LEAD_WORDS = 25;
export const MAX_SENTENCES = 5;

/** A slug of a name: lower case, å ä ö as a a o, words joined by hyphens. */
export function slug(name: string): string {
	return name
		.normalize('NFD')
		.replace(/\p{M}/gu, '')
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-|-$/g, '');
}

/** An entry's address: its date and a slug of its name (`2026-12-20-nyheter-i-appen`). */
export const entryAnchor = (date: string, name: string): string => `${date}-${slug(name)}`;

/** A date that names a real day of the calendar. */
function realDay(date: string): boolean {
	const day = new Date(`${date}T00:00:00Z`);
	return !Number.isNaN(day.getTime()) && day.toISOString().slice(0, 10) === date;
}

/**
 * How many sentences a text holds: each ends at `.`, `!` or `?` before a space
 * or the end. A stop inside a number (7.5) or an abbreviation such as "t.ex."
 * ends none.
 */
export function sentences(text: string): number {
	return text
		.replace(/\b(?:t\.ex|bl\.a|s\.k|e\.g|i\.e|m\.m|o\.s\.v)\./gi, 'x')
		.trim()
		.split(/(?<=[.!?]["'”’)\]]*)\s+/)
		.filter((s) => s.trim() !== '').length;
}

export const words = (text: string): number => text.split(/\s+/).filter((w) => w !== '').length;

/** Reads the file. Entries out of form are still returned, with their problems listed. */
export function readChangelog(text: string): Changelog {
	const lines = text.split('\n');
	const entries: ChangelogEntry[] = [];
	const problems: string[] = [];
	const problem = (line: number, why: string) => problems.push(`line ${String(line)}: ${why}`);

	// Each `## ` heading starts an entry; what comes before the first is the file's own heading and intro.
	const starts = lines.flatMap((l, i) => (l.startsWith('## ') ? [i] : []));
	for (const [n, start] of starts.entries()) {
		const line = start + 1;
		const heading = (lines[start] ?? '').trim();
		const form = HEADING.exec(heading);
		if (!form) {
			problem(
				line,
				`a heading is "## <YYYY-MM-DD> — <${CHANGE_KINDS.join('|')}> — <name>", with em dashes`
			);
			continue;
		}
		const [, date = '', kind = '', name = ''] = form;
		if (!realDay(date)) problem(line, `${date} is not a day of the calendar`);

		const body = lines.slice(start + 1, starts[n + 1] ?? lines.length);
		if (body.some((l) => /^#{1,6} /.test(l))) problem(line, 'an entry has no ### heading');
		if (body.some((l) => /^\s*(?:[-*+] |\d+\. |> |```|\||!\[)/.test(l)))
			problem(line, 'an entry is written in sentences: no list, quote, code, table or image');

		const paragraphs = body
			.join('\n')
			.split(/\n\s*\n/)
			.map((p) => p.replace(/\s+/g, ' ').trim())
			.filter((p) => p !== '');
		const last = paragraphs.at(-1);
		const pointer = last && POINTER.test(last) ? last : null;
		let page: ChangePage | null = null;
		if (pointer) {
			paragraphs.pop();
			const pointers = POINTER_FORM.exec(pointer);
			if (!pointers)
				problem(
					line,
					'a pointer line is "Spec: 7.3.", "PR: #12.", "Page: /search." or several, in that order'
				);
			const path = pointers?.[1];
			page = CHANGE_PAGES.find((known) => known === path) ?? null;
			if (path && !page) problem(line, `${path} is not a page an entry can lead to (CHANGE_PAGES)`);
		}

		const [lead = '', ...rest] = paragraphs;
		if (lead === '') problem(line, 'an entry starts with a lead of one sentence');
		else {
			if (sentences(lead) > 1) problem(line, 'the lead is one sentence; the rest goes below it');
			if (words(lead) > MAX_LEAD_WORDS)
				problem(
					line,
					`the lead has ${String(words(lead))} words; it holds at most ${String(MAX_LEAD_WORDS)}`
				);
		}
		const count = rest.reduce((sum, p) => sum + sentences(p), 0);
		if (count > MAX_SENTENCES)
			problem(
				line,
				`${String(count)} sentences after the lead; an entry has at most ${String(MAX_SENTENCES)}`
			);

		entries.push({
			date,
			kind: kind as ChangeKind,
			name,
			anchor: entryAnchor(date, name),
			lead,
			rest,
			pointer,
			page,
			line
		});
	}

	const seen = new Set<string>();
	for (const entry of entries) {
		if (seen.has(entry.anchor))
			problem(entry.line, `two entries share the address ${entry.anchor}: give one another name`);
		seen.add(entry.anchor);
	}
	for (const [i, entry] of entries.entries()) {
		const before = entries[i - 1];
		if (before && entry.date > before.date)
			problem(entry.line, 'newest first: this entry is newer than the one above it');
	}

	return { entries, problems };
}

/** Entries by day, newest day first, each day's entries in the file's order. */
export function byDay(entries: ChangelogEntry[]): { date: string; entries: ChangelogEntry[] }[] {
	const days: { date: string; entries: ChangelogEntry[] }[] = [];
	for (const entry of entries) {
		const day = days.at(-1);
		if (day?.date === entry.date) day.entries.push(entry);
		else days.push({ date: entry.date, entries: [entry] });
	}
	return days;
}

/** The newest of some seen addresses, or null when none of them is in the file. */
export function newestSeen(
	anchors: readonly string[],
	seen: readonly (string | null)[]
): string | null {
	return anchors.find((anchor) => seen.includes(anchor)) ?? null;
}

/**
 * The entries newer than the newest one the member has seen, by address.
 * With nothing seen yet, or a seen address no longer in the file, none are new:
 * a first visit marks nothing.
 */
export function unseen(anchors: readonly string[], seenAnchor: string | null): string[] {
	if (seenAnchor === null) return [];
	const at = anchors.indexOf(seenAnchor);
	return at === -1 ? [] : anchors.slice(0, at);
}
