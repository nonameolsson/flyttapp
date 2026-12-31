import type { AreaCenter } from '#lib/area.ts';
import { m } from '#lib/paraglide/messages.js';
import { scoreListing } from '#lib/scoring.ts';
import { warningNote } from '#lib/listings/warning-labels.ts';
import type {
	Language,
	NotificationKind,
	PendingAlertRecipient
} from '#lib/supabase/database.types.ts';

/**
 * Push alerts (spec 7.4): which new listings a member is alerted to, whether
 * it is their quiet hours, and the notification text. Pure, so it can be
 * tested without a database or a push service.
 */

/** More alerts than this at once (for example after quiet hours) become one summary. */
export const MAX_SINGLE_ALERTS = 3;

const FALLBACK_TIME_ZONE = 'Europe/Stockholm';

/** True when the time zone name is one this runtime knows. */
export function isValidTimeZone(timeZone: string): boolean {
	try {
		new Intl.DateTimeFormat('en', { timeZone });
		return true;
	} catch {
		return false;
	}
}

function minutes(time: string): number {
	const [hours, mins] = time.split(':').map(Number);
	return hours * 60 + mins;
}

/**
 * True when `now` falls within the quiet hours in the member's time zone.
 * Start and end are "HH:MM" (seconds ignored); the range may cross midnight,
 * and equal start and end means no quiet hours.
 */
export function isQuietTime(now: Date, start: string, end: string, timeZone: string): boolean {
	const from = minutes(start);
	const to = minutes(end);
	if (from === to) return false;

	const parts = new Intl.DateTimeFormat('en-GB', {
		hour: '2-digit',
		minute: '2-digit',
		hourCycle: 'h23',
		timeZone: isValidTimeZone(timeZone) ? timeZone : FALLBACK_TIME_ZONE
	}).formatToParts(now);
	const part = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
	const current = part('hour') * 60 + part('minute');

	return from < to ? current >= from && current < to : current >= from || current < to;
}

type PendingListing = PendingAlertRecipient['listings'][number];

export type ChosenAlert = { listing: PendingListing; score: number };

/**
 * The listings that reach the member's threshold with their own weights.
 * Listings outside a hard filter (over budget, too far away) never alert.
 * Best score first.
 */
export function chooseAlerts(
	recipient: Pick<PendingAlertRecipient, 'preferences' | 'listings'>,
	areas: { center: AreaCenter }[],
	now = new Date()
): ChosenAlert[] {
	const { preferences } = recipient;
	return recipient.listings
		.map((listing) => ({ listing, result: scoreListing(listing, preferences, areas, now) }))
		.filter(({ result }) => !result.hidden && result.score >= preferences.alert_threshold)
		.map(({ listing, result }) => ({ listing, score: result.score }))
		.sort((a, b) => b.score - a.score);
}

export type PushPayload = {
	title: string;
	body: string;
	/** Path inside the app that opens when the notification is tapped. */
	url: string;
	/** Notifications with the same tag replace each other. */
	tag: string;
	/** Sound again when it replaces one with the same tag that is still on the screen. */
	renotify?: boolean;
	/** The member's unread notifications with this one, for the number on the app's icon. */
	unread?: number;
};

/**
 * A notification as the hourly run sends it: the push payload, plus what it
 * is about for the in-app list. Only the push payload goes to the device.
 */
export type Notice = PushPayload & {
	kind: NotificationKind;
	/** The listing it is about; null for a summary of several. */
	listingId: string | null;
	/** What a source changed about it, for the in-app list to follow up. */
	changeId?: string;
	/** The note whose text it shows, so that removing the note removes it from the list. */
	noteId?: string;
};

/** The part of a notice that is sent to the device. */
export function pushPart({ title, body, url, tag, renotify }: PushPayload): PushPayload {
	return { title, body, url, tag, ...(renotify && { renotify }) };
}

const numberLocale: Record<Language, string> = { sv: 'sv-SE', en: 'en-GB' };

/** The listing fields a notification's one-line summary uses. */
export type SummaryListing = Pick<
	PendingListing,
	'rent_sek' | 'rooms' | 'area' | 'address' | 'title'
>;

/** "Storgatan 12, Simrishamn": the street first, which is what tells two homes apart. */
function listingPlace({ address, area }: SummaryListing): string | null {
	if (!address || !area) return address ?? area;
	return address.toLowerCase().includes(area.toLowerCase()) ? address : `${address}, ${area}`;
}

/** "Storgatan 12, Simrishamn · 9 000 kr/mån · 3 rum" */
export function listingSummary(listing: SummaryListing, language: Language): string {
	const locale = { locale: language };
	const place = listingPlace(listing);
	const parts: string[] = place ? [place] : [];
	if (listing.rent_sek !== null) {
		const rent = new Intl.NumberFormat(numberLocale[language]).format(listing.rent_sek);
		parts.push(m.alert_rent({ rent }, locale));
	}
	if (listing.rooms !== null) {
		const rooms = new Intl.NumberFormat(numberLocale[language]).format(Number(listing.rooms));
		parts.push(m.alert_rooms({ rooms }, locale));
	}
	return parts.join(' · ') || (listing.title ?? '');
}

/**
 * The notifications for one member's alerts, in their language: one per
 * listing, or a single summary when there are more than MAX_SINGLE_ALERTS.
 */
export function alertPayloads(alerts: ChosenAlert[], language: Language): Notice[] {
	const locale = { locale: language };
	if (alerts.length > MAX_SINGLE_ALERTS) {
		const best = Math.max(...alerts.map((alert) => alert.score));
		const warned = alerts.filter((alert) => warningNote(alert.listing, language)).length;
		const body = m.alert_summary_body({ score: best }, locale);
		return [
			{
				title: m.alert_summary_title({ count: alerts.length }, locale),
				body: warned ? `${m.warning_alert_count({ count: warned }, locale)}. ${body}` : body,
				// The feed marks these listings and puts them first.
				url: `/?new=${alerts.map((alert) => alert.listing.id).join(',')}`,
				tag: 'new-listings',
				kind: 'alert_summary',
				listingId: null
			}
		];
	}
	return alerts.map(({ listing, score }) => ({
		title: m.alert_title({ score }, locale),
		// The warning first: a notification on a lock screen is cut at the end.
		body: [warningNote(listing, language), listingSummary(listing, language)]
			.filter(Boolean)
			.join('. '),
		url: `/listings/${listing.id}`,
		tag: `listing-${listing.id}`,
		kind: 'alert',
		listingId: listing.id
	}));
}

/** The notification the "send a test notification" button sends. */
export function testPayload(language: Language): PushPayload {
	const locale = { locale: language };
	return {
		title: m.push_test_title({}, locale),
		body: m.push_test_body({}, locale),
		url: '/settings/device',
		tag: 'test'
	};
}
