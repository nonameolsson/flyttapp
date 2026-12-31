import { MAX_SINGLE_CHANGES } from '#lib/status-notices.ts';
import type { Notice } from '#lib/alerts.ts';
import { m } from '#lib/paraglide/messages.js';
import type { Language, PendingNoteRecipient } from '#lib/supabase/database.types.ts';

/**
 * Telling a member when the other member writes a note (spec 7.4): the
 * notification text. Pure, so it can be tested without a database or a push
 * service.
 */

export type NoteNoticeHome = PendingNoteRecipient['homes'][number];

/** As much of a note as a notification shows. */
export const NOTE_PREVIEW_LENGTH = 120;

/** The start of a note on one line, cut between words. */
export function notePreview(body: string): string {
	const characters = Array.from(body.replace(/\s+/g, ' ').trim());
	if (characters.length <= NOTE_PREVIEW_LENGTH) return characters.join('');
	const cut = characters.slice(0, NOTE_PREVIEW_LENGTH).join('');
	const space = cut.lastIndexOf(' ');
	// A very long word is cut inside rather than losing most of the preview.
	return `${space > NOTE_PREVIEW_LENGTH / 2 ? cut.slice(0, space) : cut}…`;
}

function authorName(home: NoteNoticeHome, language: Language): string {
	return home.author_name?.trim() || m.status_notice_other_member({}, { locale: language });
}

/** The note's words as theirs, or why they are not shown yet. */
function noteText(body: string | null, language: Language): string {
	const locale = { locale: language };
	return body === null
		? m.note_notice_impression_body({}, locale)
		: m.note_notice_quote({ text: notePreview(body) }, locale);
}

const noteUrl = (listingId: string, noteId: string) => `/listings/${listingId}#note-${noteId}`;

function title(home: NoteNoticeHome, language: Language, count: number): string {
	const locale = { locale: language };
	const name = authorName(home, language);
	const { listing } = home;
	const place = listing.address ?? listing.title ?? listing.area;
	if (count > 1) {
		return place
			? m.note_notice_title_many({ name, count, home: place }, locale)
			: m.note_notice_title_many_no_place({ name, count }, locale);
	}
	return place
		? m.note_notice_title({ name, home: place }, locale)
		: m.note_notice_title_no_place({ name }, locale);
}

/**
 * One entry per note for the in-app list, in the member's language, so that
 * removing one note leaves what the list said about the others.
 */
export function noteNotices(homes: NoteNoticeHome[], language: Language): Notice[] {
	return homes.flatMap((home) =>
		home.notices.map((note) => ({
			title: title(home, language, 1),
			body: noteText(note.body, language),
			url: noteUrl(home.listing.id, note.note_id),
			tag: `note-${home.listing.id}`,
			kind: 'note' as const,
			listingId: home.listing.id,
			noteId: note.note_id
		}))
	);
}

/**
 * What is pushed: one per home, which opens at the first of its new notes, or
 * one summary that opens the in-app list. A push that replaces one still on the
 * screen sounds again (`renotify`).
 */
export function notePushes(homes: NoteNoticeHome[], language: Language): Notice[] {
	const locale = { locale: language };
	if (homes.length > MAX_SINGLE_CHANGES) {
		// A household has two members, so the other one wrote them all.
		const name = authorName(homes[0], language);
		return [
			{
				title: m.note_notice_summary_title({ name, count: homes.length }, locale),
				body: m.status_notice_summary_body({}, locale),
				url: '/notifications',
				tag: 'notes',
				renotify: true,
				kind: 'note',
				listingId: null
			}
		];
	}
	return homes.map((home) => ({
		title: title(home, language, home.notices.length),
		// The newest one whose words may be shown.
		body: noteText(home.notices.findLast((note) => note.body !== null)?.body ?? null, language),
		url: noteUrl(home.listing.id, home.notices[0].note_id),
		tag: `note-${home.listing.id}`,
		renotify: true,
		kind: 'note',
		listingId: home.listing.id
	}));
}
