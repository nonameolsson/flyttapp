import { describe, expect, it } from 'vitest';
import { addNote, isUnsaved } from './note-changes.ts';

const other = { id: 'n1', author_id: 'sam', body: 'Call them', created_at: '2026-12-18T10:00:00Z' };
const bodies = (notes: readonly { body: string }[]) => notes.map((note) => note.body);

describe('a note before the server has answered', () => {
	it('is added once, also when the server’s row is loaded first', () => {
		const note = addNote('Hi', 'alex');
		const next = note.apply([other]);
		expect(bodies(next)).toEqual(['Call them', 'Hi']);
		expect(isUnsaved(next[1])).toBe(true);

		note.savedId = 'n2';
		const loaded = [other, { ...other, id: 'n2', body: 'Hi' }];
		expect(note.apply(loaded)).toEqual(loaded);
	});

	it('takes the place of an earlier wording, saved or still on its way', () => {
		const first = addNote('Firts', 'alex');
		const second = addNote('First', 'alex', [first]);
		expect(bodies(second.apply(first.apply([other])))).toEqual(['Call them', 'First']);

		// The first is saved and loaded, the second is not yet.
		first.savedId = 'n2';
		const loaded = [other, { ...other, id: 'n2', body: 'Firts' }];
		expect(bodies(second.apply(first.apply(loaded)))).toEqual(['Call them', 'First']);
	});
});
