import { m } from '#lib/paraglide/messages.js';
import { getLocale } from '#lib/paraglide/runtime.js';
import type { Letting } from '#lib/letting.ts';
import { letLength, type Factor } from '#lib/scoring.ts';
import type {
	ContractType,
	ListingSourceName,
	ListingStatusName,
	ListingType
} from '#lib/supabase/database.types.ts';

/** UI text for listing values, in the user's language. */

export const factorLabel: Record<Factor, () => string> = {
	price: () => m.factor_price(),
	size: () => m.factor_size(),
	freshness: () => m.factor_freshness(),
	condition: () => m.factor_condition(),
	outdoor: () => m.factor_outdoor(),
	distance: () => m.factor_distance(),
	move_in: () => m.factor_move_in(),
	commute: () => m.factor_commute()
};

export const factorHint: Record<Factor, () => string> = {
	price: () => m.factor_price_hint(),
	size: () => m.factor_size_hint(),
	freshness: () => m.factor_freshness_hint(),
	condition: () => m.factor_condition_hint(),
	outdoor: () => m.factor_outdoor_hint(),
	distance: () => m.factor_distance_hint(),
	move_in: () => m.factor_move_in_hint(),
	commute: () => m.factor_commute_hint()
};

export const typeLabel: Record<ListingType, () => string> = {
	apartment: () => m.listing_type_apartment(),
	house: () => m.listing_type_house(),
	room: () => m.listing_type_room(),
	other: () => m.listing_type_other()
};

export const contractLabel: Record<ContractType, () => string> = {
	first_hand: () => m.listing_contract_first_hand(),
	second_hand: () => m.listing_contract_second_hand(),
	unknown: () => m.listing_contract_unknown()
};

/**
 * How a home is let, in the few words a key tag holds (spec 7.2). A first-hand
 * contract is said by its name: only what gets the home is not known then.
 */
export function lettingTag(letting: Letting, contract: ContractType): string {
	if (letting === 'queue') return m.letting_short_queue();
	return contract === 'unknown' ? m.letting_short_unknown() : contractLabel[contract]();
}

export const sourceLabel: Record<ListingSourceName, () => string> = {
	manual: () => m.source_manual(),
	facebook: () => m.source_facebook(),
	qasa: () => m.source_qasa(),
	simrishamns_bostader: () => m.source_simrishamns_bostader(),
	mkb_fastighets_ab: () => m.source_mkb_fastighets_ab(),
	hkm: () => m.source_hkm(),
	stangastaden: () => m.source_stangastaden(),
	stena_fastigheter: () => m.source_stena_fastigheter(),
	thule_fastigheter: () => m.source_thule_fastigheter(),
	telge_bostader: () => m.source_telge_bostader(),
	sollentunahem: () => m.source_sollentunahem(),
	sveafastigheter: () => m.source_sveafastigheter(),
	balder: () => m.source_balder(),
	bostadsformedlingen_stockholm: () => m.source_bostadsformedlingen_stockholm(),
	boio: () => m.source_boio()
};

/** Landlord names by id, for landlords whose homes come from their vacancy page. */
const landlordNames = new Map<string, string>();

/**
 * Remembers the catalog's landlord names (the same for everyone), so a
 * landlord without its own label shows its name. The app layout calls it.
 */
export function rememberLandlordNames(landlords: readonly { id: string; name: string }[]): void {
	for (const landlord of landlords) landlordNames.set(landlord.id, landlord.name);
}

/** A source's name: its label, or the landlord's name from the catalog. */
export function sourceText(source: string): string {
	if (source in sourceLabel) return sourceLabel[source as ListingSourceName]();
	return landlordNames.get(source) ?? source;
}

export const statusLabel: Record<
	ListingStatusName,
	(inputs?: Record<string, never>, options?: { locale?: 'sv' | 'en' }) => string
> = {
	new: m.status_new,
	saved: m.status_saved,
	applied: m.status_applied,
	viewing_booked: m.status_viewing_booked,
	offered: m.status_offered,
	rejected: m.status_rejected,
	declined: m.status_declined,
	signed: m.status_signed
};

/** A status as its stamp says it: for a home let by queue time, "applied" is "registered". */
export function statusText(status: ListingStatusName, byQueue = false): string {
	return byQueue && status === 'applied' ? m.status_registered() : statusLabel[status]();
}

function locale(): string {
	return getLocale() === 'sv' ? 'sv-SE' : 'en-GB';
}

/**
 * Making a formatter is slow and using one is quick, and the feed writes
 * several dates and figures on every tag: each is made once per language.
 */
function once<T>(make: (locale: string, key: string) => T): (key?: string) => T {
	const made = new Map<string, T>();
	return (key = '') => {
		const id = `${locale()} ${key}`;
		let formatter = made.get(id);
		if (!formatter) made.set(id, (formatter = make(locale(), key)));
		return formatter;
	};
}
const oneDecimal = once((lang) => new Intl.NumberFormat(lang, { maximumFractionDigits: 1 }));
const relativeDays = once((lang) => new Intl.RelativeTimeFormat(lang, { numeric: 'auto' }));
const isoDay = once((_, timeZone) => new Intl.DateTimeFormat('en-CA', { timeZone }));
const dayAndMonth = once(
	(lang, year) =>
		new Intl.DateTimeFormat(lang, {
			timeZone: 'UTC',
			day: 'numeric',
			month: 'short',
			...(year ? { year: 'numeric' } : {})
		})
);

/** "8 500 kr/mån" or "SEK 8,500/month". */
export function formatRent(value: number): string {
	return m.listing_rent_per_month({ rent: Math.round(value).toLocaleString(locale()) });
}

/** A one-time amount: "15 000 kr". */
export function formatAmount(value: number): string {
	return m.summary_amount({ amount: Math.round(value).toLocaleString(locale()) });
}

/** "2,5" in Swedish, "2.5" in English. */
export function formatNumber(value: number): string {
	return oneDecimal().format(value);
}

/** A date (YYYY-MM-DD or ISO date-time) for display. */
export function formatDate(value: string): string {
	const date = value.length === 10 ? new Date(`${value}T00:00:00Z`) : new Date(value);
	return date.toLocaleDateString(locale(), { timeZone: 'UTC' });
}

/** A day soon or just past, without the year ("26 dec."), as when a shared link ends. */
export function formatShortDay(value: string): string {
	return new Date(value).toLocaleDateString(locale(), {
		timeZone: 'Europe/Stockholm',
		day: 'numeric',
		month: 'short'
	});
}

/** A date in words ("1 feb. 2027"), as people read it out. */
export function formatDateInWords(value: string): string {
	return new Date(`${value.slice(0, 10)}T00:00:00Z`).toLocaleDateString(locale(), {
		timeZone: 'UTC',
		day: 'numeric',
		month: 'short',
		year: 'numeric'
	});
}

/** A date and time (ISO instant) for display in the user's time zone. */
export function formatDateTime(value: string, timeZone: string): string {
	return new Date(value).toLocaleString(locale(), {
		timeZone,
		dateStyle: 'medium',
		timeStyle: 'short'
	});
}

/** A date and time with its weekday, where the member must see that the day is right. */
export function formatWeekdayTime(value: string, timeZone: string): string {
	return new Date(value).toLocaleString(locale(), {
		timeZone,
		dateStyle: 'full',
		timeStyle: 'short'
	});
}

/** The calendar day (YYYY-MM-DD) of an instant or date in a time zone. */
function dayIn(value: string, timeZone: string): string {
	if (value.length === 10) return value;
	return isoDay(timeZone).format(new Date(value));
}

/** "1 feb." or "1 Feb", with the year only when it is not the current one. */
export function formatShortDate(value: string, timeZone: string, now = new Date()): string {
	const day = dayIn(value, timeZone);
	const sameYear = day.slice(0, 4) === dayIn(now.toISOString(), timeZone).slice(0, 4);
	return dayAndMonth(sameYear ? '' : 'year').format(new Date(`${day}T00:00:00Z`));
}

/** A coming day; the year only when the day is so far off that it could be misread. */
export function formatComingDay(value: string, timeZone: string, now = new Date()): string {
	const days = daysUntil(value, timeZone, now);
	if (days < 0 || days > 300) return formatShortDate(value, timeZone, now);
	return dayAndMonth('').format(new Date(`${dayIn(value, timeZone)}T00:00:00Z`));
}

/**
 * A recent day as words ("i dag", "i går", "för 3 dagar sedan"), older or
 * future days as a short date.
 */
export function formatDay(value: string, timeZone: string, now = new Date()): string {
	const days = Math.round(
		(Date.parse(dayIn(now.toISOString(), timeZone)) - Date.parse(dayIn(value, timeZone))) /
			86_400_000
	);
	if (days >= 0 && days < 7) {
		return relativeDays().format(-days, 'day');
	}
	return formatShortDate(value, timeZone, now);
}

/** A day gone by, as words in the first week; the year only when it could be misread. */
export function formatPastDay(value: string, timeZone: string, now = new Date()): string {
	const days = -daysUntil(value, timeZone, now);
	if (days < 0 || days > 300) return formatShortDate(value, timeZone, now);
	if (days < 7) return relativeDays().format(-days, 'day');
	return dayAndMonth('').format(new Date(`${dayIn(value, timeZone)}T00:00:00Z`));
}

/** How long ago a day was: in days for two weeks, then in weeks and in months. */
export function formatAgo(value: string, timeZone: string, now = new Date()): string {
	const days = Math.max(0, -daysUntil(value, timeZone, now));
	if (days < 14) return relativeDays().format(-days, 'day');
	if (days < 63) return relativeDays().format(-Math.floor(days / 7), 'week');
	return relativeDays().format(-Math.floor(days / 30), 'month');
}

/** How many days off a day is in the user's time zone: 0 today, negative once it has passed. */
export function daysUntil(value: string, timeZone: string, now = new Date()): number {
	return Math.round(
		(Date.parse(dayIn(value, timeZone)) - Date.parse(dayIn(now.toISOString(), timeZone))) /
			86_400_000
	);
}

/**
 * How long a let is, in whole months: 1 February to 30 November is ten. Counted
 * from today when it does not say when it starts; at least one.
 */
export function letMonths(from: string | null, to: string, now = new Date()): number {
	const start = from ? new Date(from) : now;
	const days = (Date.parse(to) - start.getTime()) / 86_400_000 + 1;
	return Math.max(1, Math.round(days / 30.44));
}

/** "1,2 km från centrum". A distance that rounds to nothing is said in words. */
export function distanceText(km: number): string {
	return km < 0.1 ? m.listing_distance_centre() : m.listing_distance({ km: formatNumber(km) });
}

/** How far off a coming day is ("i dag", "om 7 dagar"), or null once it has passed. */
export function formatUntil(value: string, timeZone: string, now = new Date()): string | null {
	const days = daysUntil(value, timeZone, now);
	if (days < 0) return null;
	return relativeDays().format(days, 'day');
}

/** How pressing a last day to answer is: today and tomorrow are 'soon'. */
export function answerState(
	day: string,
	timeZone: string,
	now = new Date()
): 'passed' | 'soon' | 'later' {
	const today = dayIn(now.toISOString(), timeZone);
	if (day < today) return 'passed';
	const days = (Date.parse(day) - Date.parse(today)) / 86_400_000;
	return days <= 1 ? 'soon' : 'later';
}

/** "Svara senast 27 dec., om 4 dagar", or once passed, asking how it went. */
export function offerDayText(day: string, timeZone: string, now = new Date()): string {
	const date = unbroken(formatShortDate(day, timeZone, now));
	const when = formatUntil(day, timeZone, now);
	return when ? m.offer_slip_by({ date, when }) : m.offer_slip_passed({ date });
}

/**
 * The first day an answer date field accepts: today, or the day already saved
 * when that has passed, so the form it sits in can still be sent.
 */
export function earliestAnswerDay(
	saved: string | null,
	timeZone: string,
	now = new Date()
): string {
	const today = dayIn(now.toISOString(), timeZone);
	return saved && saved < today ? saved : today;
}

/** A short text that must not break across lines, such as a date in a sentence. */
export function unbroken(text: string): string {
	return text.replace(/ /g, '\u00a0');
}

/** "21 dec. 13:29": a short date and time in the user's time zone. */
export function formatShortDateTime(value: string, timeZone: string, now = new Date()): string {
	const time = new Date(value).toLocaleTimeString(locale(), {
		timeZone,
		hour: '2-digit',
		minute: '2-digit'
	});
	return `${formatShortDate(value, timeZone, now)} ${time}`;
}

/** "14:05": a time of day in the user's time zone. */
export function formatTime(value: string, timeZone: string): string {
	return new Date(value).toLocaleTimeString(locale(), {
		timeZone,
		hour: '2-digit',
		minute: '2-digit'
	});
}

/** Title for a listing: address, else its own title, else its type. */
export function listingName(listing: {
	address: string | null;
	title: string | null;
	type: ListingType;
}): string {
	return listing.address ?? listing.title ?? typeLabel[listing.type]();
}

/**
 * Until when a second-hand home is let, with the months it still offers: the
 * member's answer is given in months, so the home says them too (spec 6).
 */
export function letPeriod(
	from: string | null,
	to: string,
	timeZone: string,
	now = new Date()
): string {
	const { months, left } = letLength(from, to, now);
	const length = months === 0 ? m.listing_under_one() : String(months);
	const until = formatShortDate(to, timeZone, now);
	return left || !from
		? m.listing_let_left({ to: until, length })
		: m.listing_let_period({ from: formatShortDate(from, timeZone, now), to: until, length });
}
