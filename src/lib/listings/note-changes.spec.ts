import { describe, expect, it } from 'vitest';
import { addNote, isUnsaved, linkedNote, newNotesFrom } from './note-changes.ts';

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

describe('a notice about a note', () => {
	const id = '00000000-0000-0000-0000-000000000001';
	const note = (noteId: string, author: string, at: string) => ({
		id: noteId,
		author_id: author,
		body: 'x',
		created_at: at
	});

	it('reads the note from the address', () => {
		expect(linkedNote(`#note-${id}`)).toBe(id);
		expect(linkedNote('#notes')).toBeNull();
	});

	it('marks the linked note and the other member’s later ones', () => {
		const notes = [
			note('old', 'them', '2027-01-01'),
			note(id, 'them', '2027-01-02'),
			note('mine', 'me', '2027-01-03'),
			note('later', 'them', '2027-01-04')
		];
		expect([...newNotesFrom(notes, id, 'me')]).toEqual([id, 'later']);
		expect(newNotesFrom(notes, 'gone', 'me').size).toBe(0);
	});
});
