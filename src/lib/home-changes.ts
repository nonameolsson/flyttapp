import { isQuietTime, listingSummary, type Notice } from '#lib/alerts.ts';
import { unbroken } from '#lib/listings/labels.ts';
import { m } from '#lib/paraglide/messages.js';
import { memberTimeZone } from '#lib/reminders.ts';
import type {
	Language,
	ListingChangeRow,
	PendingChangeRecipient
} from '#lib/supabase/database.types.ts';

/**
 * What a source changed about a home (issue #219; spec 7.2, 7.4): its rent,
 * move-in date or last application day, and that a removed home is back.
 * `ingest_listings()` records the changes; this words them for the
 * notifications, the feed's mark and the listing page. Pure, so it can be
 * tested without a database or a push service.
 */

export type HomeChange = Pick<
	ListingChangeRow,
	'id' | 'field' | 'old_value' | 'new_value' | 'changed_at'
>;

export type ChangedHome = PendingChangeRecipient['homes'][number];

/** Changes in more homes than this at once become one push. */
export const MAX_SINGLE_HOMES = 3;

/** How long a change is marked: a lowered rent in the feed, a moved date on the listing page. */
export const MARK_DAYS = 14;

const DAY_MS = 24 * 60 * 60 * 1000;

/** What matters most first: a notice's title is its first change. */
const FIELD_ORDER = ['returned', 'rent_sek', 'closes_at', 'available_from'] as const;

/** `changes` as one per field, from the first old value to the last new one. A value that ended where it began is left out. */
export function netChanges(changes: HomeChange[]): HomeChange[] {
	const sorted = [...changes].sort((a, b) => Date.parse(a.changed_at) - Date.parse(b.changed_at));
	return FIELD_ORDER.flatMap((field) => {
		const own = sorted.filter((change) => change.field === field);
		const last = own.at(-1);
		if (!last) return [];
		if (field === 'returned') return [last];
		const { old_value } = own[0];
		return old_value === last.new_value ? [] : [{ ...last, old_value }];
	});
}

const dateLocale: Record<Language, string> = { sv: 'sv-SE', en: 'en-GB' };

/** Two days as they read in a sentence, with their years when those differ. */
function days(change: HomeChange, language: Language): { from: string; to: string } {
	const [from, to] = [change.old_value, change.new_value ?? ''];
	const format = new Intl.DateTimeFormat(dateLocale[language], {
		day: 'numeric',
		month: 'short',
		timeZone: 'UTC',
		...(from.slice(0, 4) === to.slice(0, 4) ? {} : { year: 'numeric' })
	});
	const text = (day: string) => unbroken(format.format(new Date(`${day}T12:00:00Z`)));
	return { from: text(from), to: text(to) };
}

/** "Hyran sänkt från 9 800 till 9 200 kr": one change in a line. */
export function changeText(change: HomeChange, language: Language): string {
	const locale = { locale: language };
	switch (change.field) {
		case 'returned':
			return m.home_change_returned({}, locale);
		case 'rent_sek': {
			const amount = new Intl.NumberFormat(dateLocale[language]);
			const values = {
				from: amount.format(Number(change.old_value)),
				to: amount.format(Number(change.new_value))
			};
			return Number(change.new_value) < Number(change.old_value)
				? m.home_change_rent_lowered(values, locale)
				: m.home_change_rent_raised(values, locale);
		}
		case 'closes_at':
			return m.home_change_last_day(days(change, language), locale);
		case 'available_from':
			return m.home_change_move_in(days(change, language), locale);
	}
}

/** True when it is the member's quiet hours now, so their pushes wait. */
export function changesHeld(
	preferences: PendingChangeRecipient['preferences'],
	now = new Date()
): boolean {
	return isQuietTime(
		now,
		preferences.quiet_hours_start,
		preferences.quiet_hours_end,
		memberTimeZone(preferences)
	);
}

/** `parts` as one text. A Swedish date can end with a full stop of its own ("28 dec."). */
function sentences(parts: string[]): string {
	return parts
		.filter(Boolean)
		.map((part, i, all) => (i === all.length - 1 || part.endsWith('.') ? part : `${part}.`))
		.join(' ');
}

/** One entry per home for the in-app list; a home whose changes cancel out has none. */
export function changeNotices(homes: ChangedHome[], language: Language): Notice[] {
	return homes.flatMap(({ listing, changes }) => {
		const net = netChanges(changes);
		if (net.length === 0) return [];
		const [title, ...more] = net.map((change) => changeText(change, language));
		return [
			{
				title,
				body: sentences([listingSummary(listing, language), ...more]),
				url: `/listings/${listing.id}`,
				// Its own tag per change: a push that replaces one still on the
				// screen arrives without a sound.
				tag: `change-${net[0].id}`,
				kind: 'listing_change' as const,
				listingId: listing.id
			}
		];
	});
}

/** Homes a summary names; the rest is counted. */
const MAX_SUMMARY_LINES = 2;

function isRentLowered(change: HomeChange): boolean {
	return change.field === 'rent_sek' && Number(change.new_value) < Number(change.old_value);
}

/**
 * What is pushed for those homes: a notification each, or one summary that
 * opens the in-app list. The summary names two homes, lowered rents first.
 */
export function changePushes(homes: ChangedHome[], language: Language): Notice[] {
	const notices = changeNotices(homes, language);
	if (notices.length <= MAX_SINGLE_HOMES) return notices;
	const locale = { locale: language };
	const lines = homes
		.flatMap(({ listing, changes }) => {
			const net = netChanges(changes);
			if (net.length === 0) return [];
			const told = net.find(isRentLowered) ?? net[0];
			const home = listing.address ?? listing.title ?? listing.area;
			const text = changeText(told, language);
			return [{ lowered: isRentLowered(told), text: home ? `${home}: ${text}` : text }];
		})
		.sort((a, b) => Number(b.lowered) - Number(a.lowered))
		.slice(0, MAX_SUMMARY_LINES)
		.map(({ text }) => text);
	return [
		{
			title: m.home_change_summary_title({ count: notices.length }, locale),
			body: [
				...lines,
				m.home_change_summary_more({ count: notices.length - lines.length }, locale)
			].join('\n'),
			url: '/notifications',
			tag: 'home-changes',
			kind: 'listing_change',
			listingId: null
		}
	];
}

/** The rent a home had before the one it has now. */
export type EarlierRent = { from: number; to: number; at: string };

/**
 * The latest change of the rent, or null when there is none or the rent shown
 * is another one (a second source took over the listing).
 */
export function earlierRent(
	changes: Pick<HomeChange, 'field' | 'old_value' | 'new_value' | 'changed_at'>[],
	rent: number | null
): EarlierRent | null {
	const last = changes
		.filter((change) => change.field === 'rent_sek')
		.sort((a, b) => Date.parse(b.changed_at) - Date.parse(a.changed_at))[0];
	if (!last || rent === null || Number(last.new_value) !== rent) return null;
	return { from: Number(last.old_value), to: rent, at: last.changed_at };
}

/** From when a change is recent enough to mark. */
export function markSince(now = new Date()): string {
	return new Date(now.getTime() - MARK_DAYS * DAY_MS).toISOString();
}

/**
 * The latest recent change of a field other than the rent, for the listing
 * page to say beside what it changed. Null when there is none, or when the
 * page shows another value by now (a second source, a day the member confirmed).
 */
export function recentChange(
	changes: HomeChange[],
	field: 'returned' | 'closes_at' | 'available_from',
	shown: string | null,
	now = new Date()
): HomeChange | null {
	const last = changes
		.filter((change) => change.field === field)
		.sort((a, b) => Date.parse(b.changed_at) - Date.parse(a.changed_at))[0];
	if (!last || Date.parse(last.changed_at) < Date.parse(markSince(now))) return null;
	return field === 'returned' || last.new_value === shown ? last : null;
}

/** How many kronor lower the rent is after its latest change, or null when it was not lowered. */
export function rentLoweredBy(earlier: EarlierRent | null): number | null {
	return earlier && earlier.to < earlier.from ? earlier.from - earlier.to : null;
}
