import { isQuietTime, listingSummary, type Notice } from '#lib/alerts.ts';
import { unbroken } from '#lib/listings/labels.ts';
import { dayOf } from '#lib/notifications.ts';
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

const FIELDS = ['rent_sek', 'closes_at', 'available_from', 'returned'] as const;

/** Whether the value went down: a lower rent, an earlier day. Days as text sort by date. */
function isLess({ field, old_value, new_value }: HomeChange): boolean {
	if (new_value === null) return false;
	return field === 'rent_sek' ? Number(new_value) < Number(old_value) : new_value < old_value;
}

/**
 * What matters most first (0), since a notice's title is its first change: a
 * last day that is sooner cannot wait, and a lowered rent is why many look again.
 */
function urgency(change: HomeChange): number {
	if (change.field === 'closes_at' && isLess(change)) return 0;
	if (change.field === 'rent_sek') return isLess(change) ? 1 : 3;
	return change.field === 'returned' ? 2 : 4;
}

/**
 * `changes` as one per field, from the first old value to the last new one, the
 * most urgent first. A value that ended where it began is left out.
 */
export function netChanges(changes: HomeChange[]): HomeChange[] {
	const sorted = [...changes].sort((a, b) => Date.parse(a.changed_at) - Date.parse(b.changed_at));
	return FIELDS.flatMap((field) => {
		const own = sorted.filter((change) => change.field === field);
		const last = own.at(-1);
		if (!last) return [];
		if (field === 'returned') return [last];
		const { old_value } = own[0];
		return old_value === last.new_value ? [] : [{ ...last, old_value }];
	}).sort((a, b) => urgency(a) - urgency(b));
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

/** "Hyran sänkt från 9 800 till 9 200 kr": one change in a line. `timeZone` is for the day a home went away. */
export function changeText(change: HomeChange, language: Language, timeZone: string): string {
	const locale = { locale: language };
	switch (change.field) {
		case 'returned':
			return m.home_change_returned(
				{
					from: days(
						{
							...change,
							old_value: dayOf(change.old_value, timeZone),
							new_value: dayOf(change.changed_at, timeZone)
						},
						language
					).from
				},
				locale
			);
		case 'rent_sek': {
			const amount = new Intl.NumberFormat(dateLocale[language]);
			const values = {
				from: amount.format(Number(change.old_value)),
				to: amount.format(Number(change.new_value))
			};
			return isLess(change)
				? m.home_change_rent_lowered(values, locale)
				: m.home_change_rent_raised(values, locale);
		}
		case 'closes_at':
			return isLess(change)
				? m.home_change_last_day_sooner(days(change, language), locale)
				: m.home_change_last_day_later(days(change, language), locale);
		case 'available_from':
			return isLess(change)
				? m.home_change_move_in_sooner(days(change, language), locale)
				: m.home_change_move_in_later(days(change, language), locale);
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
export function changeNotices(
	homes: ChangedHome[],
	language: Language,
	timeZone: string
): Notice[] {
	return homes.flatMap(({ listing, changes }) => {
		const net = netChanges(changes);
		if (net.length === 0) return [];
		const [title, ...more] = net.map((change) => changeText(change, language, timeZone));
		// A new rent is in the text already.
		const rentTold = net.some((change) => change.field === 'rent_sek');
		const summary = listingSummary(rentTold ? { ...listing, rent_sek: null } : listing, language);
		return [
			{
				title,
				body: sentences([summary, ...more]),
				url: `/listings/${listing.id}`,
				// Its own tag per change: a push that replaces one still on the
				// screen arrives without a sound.
				tag: `change-${net[0].id}`,
				kind: 'listing_change' as const,
				listingId: listing.id,
				changeId: net[0].id
			}
		];
	});
}

/** Homes a summary names; the rest is counted. */
const MAX_SUMMARY_LINES = 2;

/**
 * What is pushed for those homes: a notification each, or one summary that
 * opens the in-app list. The summary names two homes, the most urgent first.
 */
export function changePushes(homes: ChangedHome[], language: Language, timeZone: string): Notice[] {
	const notices = changeNotices(homes, language, timeZone);
	if (notices.length <= MAX_SINGLE_HOMES) return notices;
	const locale = { locale: language };
	const lines = homes
		.flatMap(({ listing, changes }) => {
			const told = netChanges(changes)[0];
			if (!told) return [];
			const home = listing.address ?? listing.title ?? listing.area;
			const text = changeText(told, language, timeZone);
			return [{ rank: urgency(told), text: home ? `${home}: ${text}` : text }];
		})
		.sort((a, b) => a.rank - b.rank)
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

/** From when a change is recent enough to mark. */
export function markSince(now = new Date()): string {
	return new Date(now.getTime() - MARK_DAYS * DAY_MS).toISOString();
}

/** The rent a home had before the one it has now. */
export type EarlierRent = {
	from: number;
	to: number;
	/** When the rent last changed. */
	at: string;
	/** When it left `from`: earlier than `at` when it changed more than once. */
	since: string;
};

/**
 * What the rent was before it changed, the changes of the last 14 days counted
 * as one, so a raise and a smaller cut after it is no lowered rent. Null when
 * it never changed or is back where it was, or when the rent shown is another
 * one (a second source took over the listing).
 */
export function earlierRent(
	changes: Pick<HomeChange, 'field' | 'old_value' | 'new_value' | 'changed_at'>[],
	rent: number | null,
	now = new Date()
): EarlierRent | null {
	const own = changes
		.filter((change) => change.field === 'rent_sek')
		.sort((a, b) => Date.parse(a.changed_at) - Date.parse(b.changed_at));
	const last = own.at(-1);
	if (!last || rent === null || Number(last.new_value) !== rent) return null;
	const since = Date.parse(markSince(now));
	const first = own.find((change) => Date.parse(change.changed_at) >= since) ?? last;
	const from = Number(first.old_value);
	return from === rent ? null : { from, to: rent, at: last.changed_at, since: first.changed_at };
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

/** How many kronor lower the rent is than before, or null when it was not lowered. */
export function rentLoweredBy(earlier: EarlierRent | null): number | null {
	return earlier && earlier.to < earlier.from ? earlier.from - earlier.to : null;
}
