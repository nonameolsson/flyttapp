import { isQuietTime, isValidTimeZone, listingSummary, type Notice } from '#lib/alerts.ts';
import { addDays, countedFrom } from '#lib/follow-up.ts';
import { queueLandlordOf } from '#lib/letting.ts';
import { localToInstant } from '#lib/listings/status.ts';
import { m } from '#lib/paraglide/messages.js';
import type {
	Language,
	PendingReminderRecipient,
	ReminderKind
} from '#lib/supabase/database.types.ts';

/**
 * Reminders for saved listings and booked viewings (spec 7.7): which are due
 * for a member right now, and the notification text. Pure, so it can be
 * tested without a database or a push service.
 *
 * - deadline: a saved listing with a last application day, the member's
 *   chosen hours before the end of that day.
 * - viewing: a booked viewing, the same hours before it.
 * - answer: an offer with a last day to answer, in the morning while the
 *   landlord can still be reached: a day before for each whole day of the
 *   member's hours, else on the day itself.
 * - saved: a saved listing with no known last day, after the member's chosen
 *   number of days in Saved.
 * - follow_up: an application, after the member's chosen number of days and once
 *   more as many days later: has the landlord answered? Never for a home let by
 *   queue time, where silence is how it works.
 * - removed: the source stopped listing a home the household saved or
 *   applied to, so its status can be updated.
 *
 * A reminder that would fall in the member's quiet hours is moved to an hour
 * before they begin, so a reminder two hours before a midnight deadline still
 * arrives (the hourly run then catches it in time).
 */

const FALLBACK_TIME_ZONE = 'Europe/Stockholm';

/** More reminders than this at once become one summary notification. */
export const MAX_SINGLE_REMINDERS = 3;

/** How long after it was due a "still only saved" or follow-up reminder is still worth sending. */
const GRACE_MS = 3 * 24 * 60 * 60 * 1000;

const HOUR_MS = 60 * 60 * 1000;

/** When a reminder that a landlord must be reached for goes, in the member's time zone. */
const MORNING_HOUR = 9;

type Preferences = PendingReminderRecipient['preferences'];
export type ReminderListing = PendingReminderRecipient['listings'][number];

/** One record in the `reminder` table: what a sent reminder covered. */
export type ReminderClaim = { kind: ReminderKind; target_at: string; lead_hours: number };

export type DueReminder = {
	listing: ReminderListing;
	kind: ReminderKind;
	/** ISO instant the reminder is about (deadline, viewing, saved or removed time). */
	targetAt: string;
	/**
	 * Every reminder this notification covers. Two can be due at once, for
	 * example when a viewing is booked for tomorrow morning: one notification
	 * goes out and both are recorded.
	 */
	claims: ReminderClaim[];
};

/** The member's time zone, or Sweden's when it is not one this runtime knows. */
export function memberTimeZone(preferences: Pick<Preferences, 'time_zone'>): string {
	return isValidTimeZone(preferences.time_zone) ? preferences.time_zone : FALLBACK_TIME_ZONE;
}

/** The end of a last application day ("2027-01-15") in the time zone: midnight after it. */
export function endOfDay(date: string, timeZone: string): string | null {
	const day = new Date(`${date}T00:00:00Z`);
	if (Number.isNaN(day.getTime())) return null;
	day.setUTCDate(day.getUTCDate() + 1);
	return localToInstant(`${day.toISOString().slice(0, 10)}T00:00`, timeZone);
}

/**
 * When a reminder due at `at` is sent: at `at`, or, when that is in the
 * quiet hours, an hour before the quiet hours begin.
 */
export function sendTime(at: number, preferences: Preferences): number {
	const { quiet_hours_start: start, quiet_hours_end: end } = preferences;
	const timeZone = memberTimeZone(preferences);
	if (!isQuietTime(new Date(at), start, end, timeZone)) return at;
	const step = 15 * 60 * 1000;
	let time = at;
	for (let i = 0; i < 96 && isQuietTime(new Date(time), start, end, timeZone); i += 1) time -= step;
	return time - HOUR_MS;
}

/**
 * When the reminder `lead` hours ahead of an answer day ("2027-01-15") is
 * sent: at nine, that many whole days before it (2 hours is the day itself),
 * or when the quiet hours end if they last longer.
 */
export function answerSendTime(day: string, lead: number, preferences: Preferences): number {
	return morningOf(addDays(day, -Math.floor(lead / 24)), preferences);
}

/** Nine in the morning of a day, or when the quiet hours end if they last longer. */
function morningOf(day: string, preferences: Preferences): number {
	const timeZone = memberTimeZone(preferences);
	const morning = Date.parse(
		localToInstant(`${day}T${String(MORNING_HOUR).padStart(2, '0')}:00`, timeZone)!
	);
	const { quiet_hours_start: start, quiet_hours_end: end } = preferences;
	const step = 15 * 60 * 1000;
	let time = morning;
	for (let i = 0; i < 48 && isQuietTime(new Date(time), start, end, timeZone); i += 1) time += step;
	// Quiet until noon or later the day round: before the quiet hours instead.
	return isQuietTime(new Date(time), start, end, timeZone) ? sendTime(morning, preferences) : time;
}

function claimKey(claim: ReminderClaim): string {
	return `${claim.kind}|${Date.parse(claim.target_at)}|${claim.lead_hours}`;
}

/** Reminders before a target (deadline or viewing) that are due and not yet sent. */
function beforeTarget(
	listing: ReminderListing,
	kind: 'deadline' | 'viewing' | 'answer',
	targetAt: string,
	preferences: Preferences,
	sent: Set<string>,
	now: number,
	/** When the reminder with this lead goes. */
	at = (lead: number) => sendTime(Date.parse(targetAt) - lead * HOUR_MS, preferences)
): DueReminder | null {
	const target = Date.parse(targetAt);
	if (Number.isNaN(target) || now >= target) return null;
	const claims = [...new Set(preferences.reminder_hours_before)]
		.filter((hours) => hours > 0)
		.map((hours) => ({ kind, target_at: targetAt, lead_hours: hours }))
		.filter((claim) => !sent.has(claimKey(claim)))
		.filter((claim) => now >= at(claim.lead_hours));
	return claims.length > 0 ? { listing, kind, targetAt, claims } : null;
}

/**
 * The question whether the landlord has answered: on the day the pages begin
 * to ask it, and once more as many days later. After "we keep waiting" it
 * comes once.
 */
function followUp(
	listing: ReminderListing,
	preferences: Preferences,
	sent: Set<string>,
	now: number
): DueReminder | null {
	const days = preferences.reminder_follow_up_days;
	if (days <= 0 || queueLandlordOf(listing.sources)) return null;
	const { since, day, waited } = countedFrom(
		{
			appliedAt: listing.status_at,
			letterAt: listing.letter_at,
			closesAt: listing.closes_at,
			keptWaitingAt: listing.kept_waiting_at
		},
		memberTimeZone(preferences)
	);
	const times = waited ? [1] : [1, 2];
	// Counted, not only looked up: the member may have changed the days since.
	const asked = listing.sent.filter(
		(claim) => claim.kind === 'follow_up' && Date.parse(claim.target_at) === Date.parse(since)
	).length;
	if (asked >= times.length) return null;
	const claims = times
		.map((nth) => ({
			claim: { kind: 'follow_up' as const, target_at: since, lead_hours: nth * days * 24 },
			dueAt: morningOf(addDays(day, nth * days), preferences)
		}))
		.filter(
			({ claim, dueAt }) => now >= dueAt && now < dueAt + GRACE_MS && !sent.has(claimKey(claim))
		)
		.map(({ claim }) => claim);
	return claims.length > 0 ? { listing, kind: 'follow_up', targetAt: since, claims } : null;
}

/** The member's reminders that are due now, one per listing at most. */
export function dueReminders(
	recipient: Pick<PendingReminderRecipient, 'preferences' | 'listings'>,
	now = new Date()
): DueReminder[] {
	const { preferences } = recipient;
	const time = now.getTime();
	const due: DueReminder[] = [];

	for (const listing of recipient.listings) {
		const sent = new Set(listing.sent.map(claimKey));

		// Before the removal: an ad taken down is usual once the home is offered,
		// and the day to answer still counts.
		if (listing.status === 'offered' && listing.answer_by) {
			const target = endOfDay(listing.answer_by, memberTimeZone(preferences));
			if (target && time < Date.parse(target)) {
				const day = listing.answer_by;
				const reminder = beforeTarget(listing, 'answer', target, preferences, sent, time, (lead) =>
					answerSendTime(day, lead, preferences)
				);
				if (reminder) due.push(reminder);
				continue;
			}
		}

		if (listing.removed_at) {
			const claim: ReminderClaim = {
				kind: 'removed',
				target_at: listing.removed_at,
				lead_hours: 0
			};
			if (!sent.has(claimKey(claim))) {
				due.push({ listing, kind: 'removed', targetAt: listing.removed_at, claims: [claim] });
			}
			continue;
		}

		if (listing.status === 'viewing_booked' && listing.viewing_at) {
			const reminder = beforeTarget(
				listing,
				'viewing',
				listing.viewing_at,
				preferences,
				sent,
				time
			);
			if (reminder) due.push(reminder);
			continue;
		}

		if (listing.status === 'applied') {
			const reminder = followUp(listing, preferences, sent, time);
			if (reminder) due.push(reminder);
			continue;
		}

		if (listing.status !== 'saved') continue;

		if (listing.closes_at) {
			const target = endOfDay(listing.closes_at, memberTimeZone(preferences));
			const reminder = target && beforeTarget(listing, 'deadline', target, preferences, sent, time);
			if (reminder) due.push(reminder);
			continue;
		}

		const days = preferences.reminder_saved_days;
		if (days <= 0) continue;
		const dueAt = Date.parse(listing.status_at) + days * 24 * HOUR_MS;
		const claim: ReminderClaim = {
			kind: 'saved',
			target_at: listing.status_at,
			lead_hours: days * 24
		};
		if (time >= dueAt && time < dueAt + GRACE_MS && !sent.has(claimKey(claim))) {
			due.push({ listing, kind: 'saved', targetAt: listing.status_at, claims: [claim] });
		}
	}

	return due;
}

const dateLocale: Record<Language, string> = { sv: 'sv-SE', en: 'en-GB' };

/** The calendar day of an instant in a time zone, "2027-01-15". */
function dayIn(instant: Date, timeZone: string): string {
	return new Intl.DateTimeFormat('en-CA', {
		timeZone,
		year: 'numeric',
		month: '2-digit',
		day: '2-digit'
	}).format(instant);
}

/** "today", "tomorrow" or a later day, relative to `now` in the time zone. */
function relativeDay(day: string, now: Date, timeZone: string): 'today' | 'tomorrow' | 'later' {
	const today = dayIn(now, timeZone);
	const tomorrow = dayIn(new Date(Date.parse(`${today}T12:00:00Z`) + 24 * HOUR_MS), 'UTC');
	if (day === today) return 'today';
	if (day === tomorrow) return 'tomorrow';
	return 'later';
}

function formatDay(day: string, language: Language): string {
	return new Intl.DateTimeFormat(dateLocale[language], {
		weekday: 'short',
		day: 'numeric',
		month: 'short',
		timeZone: 'UTC'
	}).format(new Date(`${day}T12:00:00Z`));
}

function formatClock(instant: Date, language: Language, timeZone: string): string {
	return new Intl.DateTimeFormat(dateLocale[language], {
		hour: '2-digit',
		minute: '2-digit',
		hourCycle: 'h23',
		timeZone
	}).format(instant);
}

/** A last application day ("2027-01-15") as it reads on the day of `now`, also once it has passed. */
export function deadlineTitle(
	day: string,
	language: Language,
	timeZone: string,
	now: Date
): string {
	const locale = { locale: language };
	const when = relativeDay(day, now, timeZone);
	if (when === 'today') return m.reminder_deadline_today({}, locale);
	if (when === 'tomorrow') return m.reminder_deadline_tomorrow({}, locale);
	const date = formatDay(day, language);
	return day < dayIn(now, timeZone)
		? m.reminder_deadline_passed({ date }, locale)
		: m.reminder_deadline_on({ date }, locale);
}

/** A last day to answer an offer ("2027-01-15") as it reads on the day of `now`. */
export function answerTitle(day: string, language: Language, timeZone: string, now: Date): string {
	const locale = { locale: language };
	const when = relativeDay(day, now, timeZone);
	if (when === 'today') return m.reminder_answer_today({}, locale);
	if (when === 'tomorrow') return m.reminder_answer_tomorrow({}, locale);
	const date = formatDay(day, language);
	return day < dayIn(now, timeZone)
		? m.reminder_answer_passed({ date }, locale)
		: m.reminder_answer_on({ date }, locale);
}

/** A viewing as it reads at `now`, also once it has begun. */
export function viewingTitle(at: Date, language: Language, timeZone: string, now: Date): string {
	const locale = { locale: language };
	const time = formatClock(at, language, timeZone);
	const day = dayIn(at, timeZone);
	const date = formatDay(day, language);
	if (at <= now) return m.reminder_viewing_passed({ date, time }, locale);
	const when = relativeDay(day, now, timeZone);
	if (when === 'today') return m.reminder_viewing_today({ time }, locale);
	if (when === 'tomorrow') return m.reminder_viewing_tomorrow({ time }, locale);
	return m.reminder_viewing_on({ date, time }, locale);
}

/** "tors 14 jan.": a day ("2027-01-14") that still reads right days later. */
export function shortDay(day: string, language: Language): string {
	return formatDay(day, language);
}

/** "tors 7 jan. 14:00": a day and time that still reads right days later. */
export function shortDayAndTime(instant: Date, language: Language, timeZone: string): string {
	const day = formatDay(dayIn(instant, timeZone), language);
	return `${day} ${formatClock(instant, language, timeZone)}`;
}

function title(
	reminder: DueReminder,
	language: Language,
	timeZone: string,
	now: Date,
	savedDays: number
): string {
	const locale = { locale: language };
	switch (reminder.kind) {
		case 'deadline':
			return deadlineTitle(reminder.listing.closes_at ?? '', language, timeZone, now);
		case 'viewing':
			return viewingTitle(new Date(reminder.targetAt), language, timeZone, now);
		case 'answer':
			return answerTitle(reminder.listing.answer_by ?? '', language, timeZone, now);
		case 'saved':
			return savedDays === 1
				? m.reminder_saved_title_one({}, locale)
				: m.reminder_saved_title({ days: savedDays }, locale);
		case 'follow_up':
			return m.follow_up_title({}, locale);
		case 'removed':
			return m.reminder_removed_title({}, locale);
	}
}

/** The listing, or on the day of a viewing the page to use during it (spec 7.15). */
function reminderUrl(reminder: DueReminder, now: Date, timeZone: string): string {
	const listing = `/listings/${reminder.listing.id}`;
	return reminder.kind === 'viewing' &&
		relativeDay(dayIn(new Date(reminder.targetAt), timeZone), now, timeZone) === 'today'
		? `${listing}/viewing`
		: listing;
}

/**
 * The notifications for a member's due reminders, in their language: one per
 * listing, or a single summary when there are more than MAX_SINGLE_REMINDERS.
 */
export function reminderPayloads(
	reminders: DueReminder[],
	recipient: Pick<PendingReminderRecipient, 'preferences' | 'language'>,
	now = new Date()
): Notice[] {
	const { language, preferences } = recipient;
	const locale = { locale: language };
	if (reminders.length > MAX_SINGLE_REMINDERS) {
		return [
			{
				title: m.reminder_summary_title({ count: reminders.length }, locale),
				body: m.reminder_summary_body({}, locale),
				// The saved homes, which is where the text sends the member.
				url: '/ongoing',
				tag: 'reminders',
				kind: 'reminder_summary',
				listingId: null
			}
		];
	}
	const timeZone = memberTimeZone(preferences);
	return reminders.map((reminder) => {
		const place = listingSummary(reminder.listing, language);
		const savedDays = Math.round((reminder.claims[0]?.lead_hours ?? 0) / 24);
		return {
			title: title(reminder, language, timeZone, now, savedDays),
			body:
				reminder.kind === 'removed'
					? m.reminder_removed_body({ place }, locale)
					: reminder.kind === 'saved'
						? m.reminder_saved_body({ place }, locale)
						: reminder.kind === 'follow_up'
							? m.reminder_follow_up_body({ place }, locale)
							: place,
			url: reminderUrl(reminder, now, timeZone),
			tag: `reminder-${reminder.listing.id}`,
			kind: reminder.kind,
			listingId: reminder.listing.id
		};
	});
}

/** True when it is the member's quiet hours now, so reminders wait. */
export function remindersHeld(
	preferences: Pick<Preferences, 'quiet_hours_start' | 'quiet_hours_end' | 'time_zone'>,
	now = new Date()
): boolean {
	return isQuietTime(
		now,
		preferences.quiet_hours_start,
		preferences.quiet_hours_end,
		memberTimeZone(preferences)
	);
}
