import { Optimistic } from '#lib/optimistic/optimistic.svelte.ts';

/** A listing's notes with those just written or deleted, by listing id (spec 7.3). */

type Note = { id: string; author_id: string | null; body: string; created_at: string };
type Notes = readonly Note[];

export const noteChanges = new Optimistic<Notes>();

const UNSAVED = 'unsaved-';
let count = 0;

/** Not in the database yet, so it cannot be deleted either. */
export const isUnsaved = (note: { id: string }) => note.id.startsWith(UNSAVED);

/** A note as the page knows it: under its own id until the database's is known. */
export type NoteRef = { id: string; savedId: string | null };

/** A new note; `replaces` are the earlier wordings it takes the place of. */
export function addNote(body: string, author: string, replaces: readonly NoteRef[] = []) {
	const note: Note = {
		id: `${UNSAVED}${++count}`,
		author_id: author,
		body,
		created_at: new Date().toISOString()
	};
	return {
		id: note.id,
		/** The note's id in the database, once it is saved. */
		savedId: null as string | null,
		apply(notes: Notes): Notes {
			const kept = notes.filter(
				({ id }) => !replaces.some((earlier) => id === earlier.id || id === earlier.savedId)
			);
			// Loaded already, by another reload than this note's own.
			return kept.some((other) => other.id === this.savedId) ? kept : [...kept, note];
		}
	};
}

export const removeNote = (id: string) => (notes: Notes) => notes.filter((note) => note.id !== id);

/** The note a notice's address points at (`#note-<id>`). */
export function linkedNote(hash: string): string | null {
	return /^#note-([0-9a-f-]{36})$/i.exec(hash)?.[1] ?? null;
}

/** The notes new to a member who came by a notice: the linked one and the other's later ones. */
export function newNotesFrom(notes: Notes, linked: string | null, userId: string): Set<string> {
	const first = notes.find((note) => note.id === linked);
	if (!first) return new Set();
	return new Set(
		notes
			.filter((note) => note.author_id !== userId && note.created_at >= first.created_at)
			.map((note) => note.id)
	);
}

/** What is written and not yet added, by member and listing, while the app is open. */
export const noteDrafts = new Map<string, string>();
