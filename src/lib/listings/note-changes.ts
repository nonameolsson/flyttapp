import { Optimistic } from '#lib/optimistic/optimistic.svelte.ts';

/** A listing's notes with those just written or deleted, by listing id (spec 7.3). */

type Note = { id: string; author_id: string | null; body: string; created_at: string };
type Notes = readonly Note[];

export const noteChanges = new Optimistic<Notes>();

const UNSAVED = 'unsaved-';
let count = 0;

/** Not in the database yet, so it cannot be deleted either. */
export const isUnsaved = (note: { id: string }) => note.id.startsWith(UNSAVED);

export function addNote(body: string, author: string) {
	const note: Note = {
		id: `${UNSAVED}${++count}`,
		author_id: author,
		body,
		created_at: new Date().toISOString()
	};
	return {
		/** The note's id in the database, once it is saved. */
		savedId: null as string | null,
		apply(notes: Notes): Notes {
			// Loaded already, by another reload than this note's own.
			return notes.some((other) => other.id === this.savedId) ? notes : [...notes, note];
		}
	};
}

export const removeNote = (id: string) => (notes: Notes) => notes.filter((note) => note.id !== id);
