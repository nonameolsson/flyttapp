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

/** One entry per home for the in-app list, in the member's language. */
export function noteNotices(homes: NoteNoticeHome[], language: Language): Notice[] {
	const locale = { locale: language };
	return homes.map((home) => {
		const { listing } = home;
		const name = authorName(home, language);
		const place = listing.address ?? listing.title ?? listing.area;
		return {
			title: place
				? m.note_notice_title({ name, home: place }, locale)
				: m.note_notice_title_no_place({ name }, locale),
			body: notePreview(home.body),
			url: `/listings/${listing.id}#notes`,
			// Its own tag per note: a push that replaces one still on the screen
			// arrives without a sound.
			tag: `note-${home.notices.at(-1)?.note_id}`,
			kind: 'note',
			listingId: listing.id,
			noteId: home.notices.at(-1)?.note_id
		};
	});
}

/** What is pushed: a notice per home, or one summary that opens the in-app list. */
export function notePushes(homes: NoteNoticeHome[], language: Language): Notice[] {
	if (homes.length <= MAX_SINGLE_CHANGES) return noteNotices(homes, language);
	const locale = { locale: language };
	// A household has two members, so the other one wrote them all.
	const name = authorName(homes[0], language);
	return [
		{
			title: m.note_notice_summary_title({ name, count: homes.length }, locale),
			body: m.status_notice_summary_body({}, locale),
			url: '/notifications',
			tag: 'notes',
			kind: 'note',
			listingId: null
		}
	];
}
