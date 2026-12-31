import { formatLongDate, type SummaryRow } from '#lib/finance/summary.ts';
import { progress, roomLabel, type InspectionState } from '#lib/inspection.ts';
import { m } from '#lib/paraglide/messages.js';
import type { Language } from '#lib/supabase/database.types.ts';

/**
 * The report of a move-in inspection (issue #224, spec 7.19): what the PDF
 * holds, and the short email text that goes with it. It is made from what is
 * saved, in the language the member picks for the landlord. Pure, so it can be
 * tested; `src/lib/server/inspection-pdf.ts` draws it.
 */

export type ReportPhoto = { id: string; caption: string };

/** A room, or a fault found later. */
export type ReportSection = {
	heading: string;
	/** Good, has faults or not checked; a fault has none. */
	status: string | null;
	/** A room with faults, which the report makes stand out. */
	faulty: boolean;
	text: string | null;
	photos: ReportPhoto[];
};

export type ReportDoc = {
	locale: Language;
	title: string;
	home: string;
	tenants: string | null;
	made: string;
	facts: SummaryRow[];
	ownRecord: string;
	/** Said only when the photos had to be made smaller. */
	smallPhotos: string;
	metersHeading: string;
	/** Only what was filled in. */
	meters: SummaryRow[];
	roomsHeading: string;
	rooms: ReportSection[];
	faultsHeading: string;
	faults: ReportSection[];
	otherHeading: string;
	/** Photos of the home that belong to no room or fault. */
	other: ReportPhoto[];
	pageNote: string;
};

export type ReportInput = {
	inspection: InspectionState;
	/** The home's address, or its title. */
	home: string;
	/** The members' names, without their email addresses. */
	tenants: string[];
	locale: Language;
	timeZone: string;
	now: Date;
};

const day = (value: string, locale: Language) => formatLongDate(value, locale, 'UTC');

function time(value: string, locale: Language, timeZone: string): string {
	return new Intl.DateTimeFormat(locale === 'sv' ? 'sv-SE' : 'en-GB', {
		dateStyle: 'medium',
		timeStyle: 'short',
		timeZone
	}).format(new Date(value));
}

export function nameList(names: readonly string[], locale: Language): string {
	return new Intl.ListFormat(locale).format(names);
}

export function buildReport(input: ReportInput): ReportDoc {
	const { inspection, locale, timeZone } = input;
	const inLocale = { locale };
	const rooms = [...inspection.rooms].sort((a, b) => a.position - b.position);
	const faults = [...inspection.faults].sort((a, b) => a.found_on.localeCompare(b.found_on));
	const done = progress(rooms);

	// Numbered in the order they stand in the report, so that a mail can say "photo 3".
	let number = 0;
	const placed = new Set<string>();
	// The room is in the caption too: a photo can land on the page after its heading.
	const photosOf = (
		matches: (photo: InspectionState['photos'][number]) => boolean,
		roomName?: string
	) =>
		inspection.photos.filter(matches).map((photo): ReportPhoto => {
			placed.add(photo.id);
			number += 1;
			const caption = m.inspection_pdf_photo(
				{ number, time: time(photo.taken_at, locale, timeZone) },
				inLocale
			);
			return { id: photo.id, caption: roomName ? `${caption} · ${roomName}` : caption };
		});

	const roomSections = rooms.map((room) => ({
		heading: roomLabel(room, locale),
		status:
			room.condition === 'good'
				? m.inspection_good({}, inLocale)
				: room.condition === 'faults'
					? m.inspection_faults({}, inLocale)
					: m.inspection_pdf_not_checked({}, inLocale),
		faulty: room.condition === 'faults',
		text: room.note,
		photos: photosOf((photo) => photo.room_id === room.id, roomLabel(room, locale))
	}));
	const faultSections = faults.map((fault) => {
		const room = rooms.find((one) => one.id === fault.room_id);
		const found = m.inspection_pdf_found({ date: day(fault.found_on, locale) }, inLocale);
		return {
			heading: room ? `${found} · ${roomLabel(room, locale)}` : found,
			status: null,
			faulty: false,
			text: fault.body,
			photos: photosOf(
				(photo) => photo.fault_id === fault.id,
				room ? roomLabel(room, locale) : undefined
			)
		};
	});

	const { details } = inspection;
	const meters = [
		{ label: m.inspection_electricity({}, inLocale), value: details.electricity },
		{ label: m.inspection_water({}, inLocale), value: details.water },
		{ label: m.inspection_heating({}, inLocale), value: details.heating },
		{ label: m.inspection_keys({}, inLocale), value: details.keys },
		{ label: m.inspection_tags({}, inLocale), value: details.tags }
	].flatMap(({ label, value }) =>
		value === null || value === '' ? [] : [{ label, value: String(value), figure: true }]
	);

	return {
		locale,
		title: m.inspection_pdf_title({}, inLocale),
		home: input.home,
		tenants: input.tenants.length
			? m.inspection_pdf_tenants({ names: nameList(input.tenants, locale) }, inLocale)
			: null,
		made: m.inspection_pdf_made(
			{ date: formatLongDate(input.now.toISOString(), locale, timeZone) },
			inLocale
		),
		facts: [
			{ label: m.inspection_date({}, inLocale), value: day(details.inspected_on, locale) },
			{
				label: m.inspection_pdf_rooms_checked({}, inLocale),
				value: m.inspection_pdf_of({ checked: done.checked, total: done.total }, inLocale)
			},
			{ label: m.inspection_pdf_rooms_faults({}, inLocale), value: String(done.faults) }
		],
		ownRecord: m.inspection_pdf_own_record({}, inLocale),
		smallPhotos: m.inspection_pdf_small_photos({}, inLocale),
		metersHeading: m.inspection_meters({}, inLocale),
		meters,
		roomsHeading: m.inspection_rooms({}, inLocale),
		rooms: roomSections,
		faultsHeading: m.inspection_later({}, inLocale),
		faults: faultSections,
		otherHeading: m.inspection_other_photos({}, inLocale),
		other: photosOf((photo) => !placed.has(photo.id)),
		pageNote: m.inspection_pdf_page_note({}, inLocale)
	};
}

/** The photos the report shows, in its order. */
export function reportPhotoIds(doc: ReportDoc): string[] {
	return [...doc.rooms, ...doc.faults]
		.flatMap((section) => section.photos)
		.concat(doc.other)
		.map((photo) => photo.id);
}

/** A short letter to go with the PDF; the members send both themselves. */
export function reportEmail(input: {
	home: string;
	inspectedOn: string;
	tenants: readonly string[];
	locale: Language;
}): { subject: string; body: string } {
	const { home, locale } = input;
	const body = m.inspection_email_text({ home, date: day(input.inspectedOn, locale) }, { locale });
	return {
		subject: m.inspection_email_subject({ home }, { locale }),
		body: input.tenants.length ? `${body}\n${nameList(input.tenants, locale)}` : body
	};
}

export function reportMailto({ subject, body }: { subject: string; body: string }): string {
	return `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}
