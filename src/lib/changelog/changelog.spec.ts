import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
	byDay,
	entryAnchor,
	newestSeen,
	readChangelog,
	sentences,
	slug,
	unseen
} from './entries.ts';

describe('CHANGELOG.md', () => {
	const file = readFileSync(new URL('../../../CHANGELOG.md', import.meta.url), 'utf8');
	const { entries, problems } = readChangelog(file);

	it('holds every entry to the form in docs/agents/changelog.md', () => {
		expect(problems).toEqual([]);
	});

	it('has entries', () => {
		expect(entries.length).toBeGreaterThan(0);
	});
});

const entry = (heading: string, body = 'Gör en sak.\n\nDen fungerar så här.') =>
	`# Changelog\n\nIntro.\n\n## ${heading}\n\n${body}\n`;

describe('readChangelog', () => {
	it('reads an entry', () => {
		const { entries, problems } = readChangelog(
			entry(
				'2026-12-20 — Added — Nyheter i appen',
				'Se vad som är nytt.\n\nDet ligger under Inställningar. Det är bra.\n\nSpec: 7.16. PR: #129.'
			)
		);
		expect(problems).toEqual([]);
		expect(entries).toEqual([
			{
				date: '2026-12-20',
				kind: 'Added',
				name: 'Nyheter i appen',
				anchor: '2026-12-20-nyheter-i-appen',
				lead: 'Se vad som är nytt.',
				rest: ['Det ligger under Inställningar. Det är bra.'],
				pointer: 'Spec: 7.16. PR: #129.',
				page: null,
				line: 5
			}
		]);
	});

	it('allows an entry with only a lead', () => {
		expect(
			readChangelog(entry('2026-12-20 — Fixed — En sak', 'Den fungerar nu.')).problems
		).toEqual([]);
	});

	it('names a heading out of form', () => {
		const { problems } = readChangelog(entry('2026-12-20 - Added - Bindestreck'));
		expect(problems).toEqual([expect.stringMatching(/^line 5: a heading is/)]);
	});

	it('names an unknown kind and a day that does not exist', () => {
		expect(readChangelog(entry('2026-12-20 — Changed — X')).problems).toHaveLength(1);
		expect(readChangelog(entry('2026-02-30 — Added — X')).problems).toEqual([
			'line 5: 2026-02-30 is not a day of the calendar'
		]);
	});

	it('holds the lead to one sentence of at most 25 words', () => {
		expect(readChangelog(entry('2026-12-20 — Added — X', 'En. Två.')).problems).toEqual([
			'line 5: the lead is one sentence; the rest goes below it'
		]);
		const long = `${Array.from({ length: 26 }, () => 'ord').join(' ')}.`;
		expect(readChangelog(entry('2026-12-20 — Added — X', long)).problems).toEqual([
			'line 5: the lead has 26 words; it holds at most 25'
		]);
	});

	it('holds the rest to five sentences', () => {
		const body = 'Lead.\n\nEtt. Två. Tre. Fyra. Fem. Sex.';
		expect(readChangelog(entry('2026-12-20 — Added — X', body)).problems).toEqual([
			'line 5: 6 sentences after the lead; an entry has at most 5'
		]);
	});

	it('refuses lists and inner headings', () => {
		const { problems } = readChangelog(
			entry('2026-12-20 — Added — X', 'Lead.\n\n### Mer\n\n- en punkt')
		);
		expect(problems).toHaveLength(2);
	});

	it('names a pointer line out of form', () => {
		const { problems } = readChangelog(entry('2026-12-20 — Added — X', 'Lead.\n\nPR: 12'));
		expect(problems).toEqual([
			'line 5: a pointer line is "Spec: 7.3.", "PR: #12.", "Page: /search." or several, in that order'
		]);
	});

	it('reads the page an entry leads to, and names one it does not know', () => {
		const known = readChangelog(
			entry('2026-12-20 — Added — X', 'Lead.\n\nSpec: 7.4. Page: /settings.')
		);
		expect(known.problems).toEqual([]);
		expect(known.entries[0].page).toBe('/settings');
		const home = readChangelog(entry('2026-12-20 — Added — X', 'Lead.\n\nPage: /.'));
		expect(home.entries[0].page).toBe('/');
		expect(
			readChangelog(entry('2026-12-20 — Added — X', 'Lead.\n\nPage: /nowhere.')).problems
		).toEqual(['line 5: /nowhere is not a page an entry can lead to (CHANGE_PAGES)']);
	});

	it('names two entries with one address, and entries out of order', () => {
		const text =
			'# C\n\n## 2026-12-19 — Added — X\n\nA.\n\n## 2026-12-19 — Fixed — X\n\nB.\n\n## 2026-12-20 — Added — Y\n\nC.\n';
		expect(readChangelog(text).problems).toEqual([
			'line 7: two entries share the address 2026-12-19-x: give one another name',
			'line 11: newest first: this entry is newer than the one above it'
		]);
	});
});

describe('sentences', () => {
	it('does not end a sentence in a number or an abbreviation', () => {
		expect(sentences('Spec 7.5 gäller, t.ex. för hyran.')).toBe(1);
		expect(sentences('Ett. Två! Tre?')).toBe(3);
	});
});

describe('slug and entryAnchor', () => {
	it('turns å ä ö into a a o', () => {
		expect(slug('Bostäder på en karta')).toBe('bostader-pa-en-karta');
		expect(entryAnchor('2026-12-19', 'Status, anteckningar och "inte intresserad"')).toBe(
			'2026-12-19-status-anteckningar-och-inte-intresserad'
		);
	});
});

describe('byDay', () => {
	it('groups entries by day, in order', () => {
		const { entries } = readChangelog(
			'# C\n\n## 2026-12-20 — Added — A\n\nA.\n\n## 2026-12-20 — Fixed — B\n\nB.\n\n## 2026-12-19 — Added — C\n\nC.\n'
		);
		expect(byDay(entries).map((d) => [d.date, d.entries.map((e) => e.name)])).toEqual([
			['2026-12-20', ['A', 'B']],
			['2026-12-19', ['C']]
		]);
	});
});

describe('newestSeen', () => {
	const anchors = ['c', 'b', 'a'];
	it('picks the newest, whatever the order', () => {
		expect(newestSeen(anchors, ['a', null, 'b'])).toBe('b');
	});
	it('passes over addresses no longer there', () => {
		expect(newestSeen(anchors, ['gone', 'a'])).toBe('a');
		expect(newestSeen(anchors, ['gone', null])).toBeNull();
	});
});

describe('unseen', () => {
	const anchors = ['c', 'b', 'a'];
	it('lists the entries above the newest seen one', () => {
		expect(unseen(anchors, 'a')).toEqual(['c', 'b']);
		expect(unseen(anchors, 'c')).toEqual([]);
	});
	it('marks nothing on a first visit or for an address no longer there', () => {
		expect(unseen(anchors, null)).toEqual([]);
		expect(unseen(anchors, 'gone')).toEqual([]);
	});
});
