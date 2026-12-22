import { describe, expect, it } from 'vitest';
import {
	NOTE_PREVIEW_LENGTH,
	noteNotices,
	notePreview,
	notePushes,
	type NoteNoticeHome
} from './note-notices.ts';

const note = (id: string, body: string | null) => ({
	note_id: id,
	created_at: '2027-01-05T11:59:00Z',
	body
});

function home(n: number, overrides: Partial<NoteNoticeHome> = {}): NoteNoticeHome {
	return {
		notices: [note(`note-${n}`, 'Frågade om balkongen')],
		listing: { id: `listing-${n}`, title: null, address: `Testgatan ${n}`, area: 'Exempelby' },
		author_name: 'Sam',
		...overrides
	};
}

describe('notePreview', () => {
	it('puts a note on one line', () => {
		expect(notePreview(' Ring\n\n  värden ')).toBe('Ring värden');
	});

	it('cuts a long note between words, or inside a very long one', () => {
		const long = notePreview('ord '.repeat(60));
		expect(long.length).toBeLessThanOrEqual(NOTE_PREVIEW_LENGTH + 1);
		expect(long).toMatch(/ord…$/);
		expect(notePreview('a'.repeat(200))).toBe(`${'a'.repeat(NOTE_PREVIEW_LENGTH)}…`);
	});
});

describe('noteNotices', () => {
	it('says who wrote about which home, and opens it at its notes', () => {
		expect(noteNotices([home(1)], 'en')).toEqual([
			{
				title: 'Sam wrote about Testgatan 1',
				body: '“Frågade om balkongen”',
				url: '/listings/listing-1#note-note-1',
				tag: 'note-listing-1',
				kind: 'note',
				listingId: 'listing-1',
				noteId: 'note-1'
			}
		]);
	});

	it('does without a name or a place', () => {
		const bare = home(1, {
			author_name: null,
			listing: { id: 'listing-1', title: null, address: null, area: null }
		});
		expect(noteNotices([bare], 'sv')[0].title).toBe('Den andra i hushållet skrev om en bostad');
	});

	it('lists each note, and pushes one per home with a count', () => {
		const two = home(1, { notices: [note('a', 'Första'), note('b', 'Andra')] });
		expect(noteNotices([two], 'en').map((notice) => notice.noteId)).toEqual(['a', 'b']);
		expect(notePushes([two], 'en')).toMatchObject([
			{
				title: 'Sam wrote 2 notes about Testgatan 1',
				body: '“Andra”',
				url: '/listings/listing-1#note-a',
				tag: 'note-listing-1',
				renotify: true
			}
		]);
	});

	it('keeps an impression unread until the home is rated', () => {
		const hidden = home(1, { notices: [note('a', null)] });
		expect(notePushes([hidden], 'en')[0].body).toBe(
			'Impression from the viewing. Rate the home before you read it.'
		);
	});

	it('pushes more than three homes as one', () => {
		const homes = [1, 2, 3, 4].map((n) => home(n));
		expect(notePushes(homes.slice(0, 3), 'sv')).toHaveLength(3);
		expect(notePushes(homes, 'sv')).toMatchObject([
			{ title: 'Sam skrev om 4 bostäder', url: '/notifications', listingId: null }
		]);
	});
});
