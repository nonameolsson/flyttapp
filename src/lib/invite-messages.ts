/**
 * Messages that the household sends to the friends who help with the move (issue #420,
 * spec 7.19): made by rules, changed and sent by a member. The app sends nothing. Pure;
 * InviteMessages.svelte reads and writes the storage.
 */
import { z } from 'zod';
import {
	forecastMade,
	risksIn,
	riskyParts,
	weatherHours,
	weatherOf,
	weatherSays
} from '#lib/forecast.ts';
import {
	byTime,
	jobStands,
	notThen,
	partName,
	partWhen,
	partWhere,
	showsFrom,
	showsToday,
	type InviteJob,
	type InvitePart,
	type InvitePerson
} from '#lib/invite.ts';
import { addDays } from '#lib/move-plan.ts';
import { m } from '#lib/paraglide/messages.js';
import { daysBetween } from '#lib/queues.ts';
import type {
	InviteSettings,
	Language,
	MovePartFields,
	MovePartPlace
} from '#lib/supabase/database.types.ts';

export const MESSAGE_KINDS = [
	'cancelled',
	'invite',
	'change',
	'jobs',
	'addresses',
	'weather',
	'reminder',
	'thanks'
] as const;
export type MessageKind = (typeof MESSAGE_KINDS)[number];

type Part = MovePartFields &
	MovePartPlace &
	Pick<InvitePart, 'from' | 'to' | 'forecast'> & { id: string };
type When = Pick<MovePartFields, 'day' | 'starts_at'>;
/** A part that is not as friends said yes to it; `was` is null when they said yes to different ones. */
export type ChangedPart = { id: string; was: When | null };

const clock = (time: string | null) => time?.slice(0, 5) ?? null;

/** The parts that have another day or time than somebody has said yes to. */
export function changedSince(
	said: readonly (When & { part_id: string; time_known: boolean })[],
	parts: readonly (When & { id: string })[]
): ChangedPart[] {
	return parts.flatMap(({ id, day, starts_at }) => {
		const others = new Map(
			said
				.filter(
					(one) =>
						one.part_id === id &&
						(one.day !== day || (one.time_known && clock(one.starts_at) !== clock(starts_at)))
				)
				// A time that they did not know is not said.
				.map((one): [string, When] => {
					const was = { day: one.day, starts_at: one.time_known ? clock(one.starts_at) : null };
					return [`${was.day} ${was.starts_at}`, was];
				})
		);
		if (others.size === 0) return [];
		return [{ id, was: others.size === 1 ? [...others.values()][0] : null }];
	});
}

/** A job that still takes somebody. */
export type OpenJob = { part_id: string; name: string; taken: number; needed: number };

/** Those left in parts that somebody comes to: only they can take one. */
export function openJobs(
	jobs: readonly InviteJob[],
	people: readonly Pick<InvitePerson, 'id' | 'parts' | 'unconfirmed' | 'stays'>[],
	parts: readonly (Pick<MovePartFields, 'starts_at' | 'ends_at'> & { id: string })[]
): OpenJob[] {
	return jobs.flatMap(({ part_id, name, needed, helpers }) => {
		const part = parts.find(({ id }) => id === part_id);
		const coming = people.filter(
			({ parts, unconfirmed, stays }) =>
				parts.includes(part_id) &&
				!unconfirmed.includes(part_id) &&
				!(part && notThen(part, stays[part_id]))
		);
		const taken = coming.filter(({ id }) => helpers.includes(id)).length;
		return coming.length > 0 && taken < needed ? [{ part_id, name, taken, needed }] : [];
	});
}

type About = {
	parts: readonly Part[];
	changed: readonly ChangedPart[];
	/** Taken away just now, though friends had said yes to them. */
	cancelled?: readonly Part[];
	/** The jobs that are left, for those who have answered already. */
	jobs?: readonly OpenJob[];
	/** What they are asked to bring and nobody does, in the message's language. */
	missing?: (locale: Language) => string[];
	settings: InviteSettings;
	today: string;
	/** The last day of the move has passed. */
	moved?: boolean;
	/** The page with the photos, while its link works, and the last day it does. */
	recap?: { url: string; until: string } | null;
	/** Friends can still send photos through the link in the message. */
	takesPhotos?: boolean;
};

const ahead = ({ parts, today }: Pick<About, 'parts' | 'today'>) =>
	parts.filter(({ day }) => day >= today).sort(byTime);

/** How long before the day a reminder is offered. */
const REMIND_DAYS = 7;

/** The messages there is something to say in, in the order the page lists them. */
export function offeredMessages(about: About): MessageKind[] {
	const left = ahead(about);
	const cancelled: MessageKind[] = about.cancelled?.length ? ['cancelled'] : [];
	if (left.length === 0) return about.moved ? [...cancelled, 'thanks'] : cancelled;
	const { changed, settings, today, parts } = about;
	return MESSAGE_KINDS.filter((kind) => {
		if (kind === 'cancelled') return cancelled.length > 0;
		if (kind === 'thanks') return false;
		if (kind === 'change') return left.some(({ id }) => changed.some((one) => one.id === id));
		if (kind === 'jobs')
			return partsOf('jobs', about).length > 0 || (about.missing?.('sv').length ?? 0) > 0;
		if (kind === 'addresses')
			return (
				settings.show_addresses !== 'now' &&
				left.some(({ street }) => street !== null) &&
				showsToday(settings.show_addresses, 'addresses', parts, today)
			);
		if (kind === 'weather') return partsOf('weather', about).length > 0;
		if (kind === 'reminder') return daysBetween(today, left[0].day) <= REMIND_DAYS;
		return true;
	});
}

/** The one to begin with: what a notice asked for, else what is most pressing. */
export function firstMessage(
	offered: readonly MessageKind[],
	asked: string | null,
	about: Pick<About, 'parts' | 'today'>
): MessageKind {
	const wanted = offered.find((kind) => kind === asked);
	if (wanted) return wanted;
	if (offered.includes('cancelled')) return 'cancelled';
	if (offered.includes('change')) return 'change';
	if (offered.includes('thanks')) return 'thanks';
	const [next] = ahead(about);
	return offered.includes('reminder') && daysBetween(about.today, next.day) <= 1
		? 'reminder'
		: 'invite';
}

/**
 * The day to answer by: a week before the first part, or two days when that has passed.
 * Null when it is too close. Never counted from today, or the text would change every day.
 */
export function answerBy(firstDay: string, today: string): string | null {
	return [7, 2].map((days) => addDays(firstDay, -days)).find((day) => day > today) ?? null;
}

const fullDay = (day: string, today: string, locale: Language) =>
	partWhen({ day, starts_at: null }, today === day ? '' : today, locale);

/** The addresses of the parts, each once: the block that a tick adds to a message. */
export function addressBlock(parts: readonly Part[], locale: Language): string {
	const places = new Map<string, string[]>();
	for (const part of [...parts].sort(byTime)) {
		if (!part.street) continue;
		const where = [
			[part.street, part.town].filter(Boolean).join(', '),
			part.parking && m.invite_address_parking({ where: part.parking }, { locale })
		]
			.filter(Boolean)
			.join('. ');
		places.set(where, [...(places.get(where) ?? []), partName(part, locale)]);
	}
	return [...places].map(([where, names]) => `${names.join(', ')}: ${where}`).join('\n');
}

/** Which parts a message is about. */
export function partsOf(kind: MessageKind, about: About): Part[] {
	if (kind === 'cancelled') return [...(about.cancelled ?? [])].sort(byTime);
	// To everyone, about all of it.
	if (kind === 'thanks') return [];
	const left = ahead(about);
	if (kind === 'change') return left.filter(({ id }) => about.changed.some((one) => one.id === id));
	if (kind === 'jobs')
		return left.filter(({ id }) => about.jobs?.some((one) => one.part_id === id));
	if (kind === 'weather') {
		// As friends see them: a hidden time is not told by its weather.
		const shown = showsToday(about.settings.show_times, 'times', about.parts, about.today);
		return riskyParts(
			shown ? left : left.map((part) => ({ ...part, starts_at: null, ends_at: null })),
			about.today
		);
	}
	if (kind === 'reminder') return left.filter(({ day }) => day === left[0].day);
	return left;
}

/** The message as it begins. What is not filled in is left out, and so are times friends do not see. */
export function makeMessage(
	kind: MessageKind,
	about: About & { url: string },
	locale: Language
): string {
	const options = { locale };
	const { parts, changed, settings, today, url } = about;
	const some = partsOf(kind, about);
	const join = (...blocks: (string | null)[]) => blocks.filter(Boolean).join('\n\n');
	if (kind === 'thanks')
		return join(
			m.invite_message_thanks({}, options),
			about.recap
				? m.invite_message_thanks_recap(
						{ url: about.recap.url, date: fullDay(about.recap.until, today, locale) },
						options
					)
				: about.takesPhotos && url
					? m.invite_message_thanks_photos({ url }, options)
					: null
		);
	if (kind === 'jobs') {
		const missing = about.missing?.(locale) ?? [];
		return join(
			some.length > 0 ? m.invite_message_jobs({}, options) : m.bring_message_hello({}, options),
			...some.map((part) =>
				[
					`${partName(part, locale)}:`,
					...(about.jobs ?? [])
						.filter((one) => one.part_id === part.id)
						.map((one) => `• ${one.name} (${jobStands(one, locale)})`)
				].join('\n')
			),
			missing.length > 0
				? [m.bring_message_ask({}, options), ...missing.map((one) => `• ${one}`)].join('\n')
				: null,
			missing.length > 0
				? m.bring_message_open({ url }, options)
				: m.invite_message_jobs_take({ url }, options)
		);
	}
	if (some.length === 0) return '';
	const line = (part: Part) => {
		const shown =
			// To those who come, the evening before: the time is what they need.
			kind === 'reminder' ||
			settings.show_times === 'now' ||
			(showsFrom(settings.show_times, part.day, parts) ?? '9999') <= today;
		const when = partWhen(
			shown ? part : { day: part.day, starts_at: null },
			// The day in words: "today" is wrong for who reads it tomorrow.
			part.day === today ? '' : today,
			locale
		);
		const was = kind === 'change' ? changed.find(({ id }) => id === part.id)?.was : null;
		const before =
			was && (was.day !== part.day || shown)
				? m.invite_message_was(
						{
							when: partWhen(
								// The time only when it is another.
								shown && was.starts_at !== clock(part.starts_at)
									? was
									: { day: was.day, starts_at: null },
								today,
								locale
							)
						},
						options
					)
				: '';
		const where = partWhere(part, locale);
		const said = [
			when,
			// "Från Exempelby" stands by itself on the pages, and not here.
			part.from || part.to ? where.charAt(0).toLocaleLowerCase(locale) + where.slice(1) : where
		]
			.filter(Boolean)
			.join(', ');
		const weather = kind === 'weather' && weatherOf(part);
		return [
			`• ${partName(part, locale)}: ${said}${before && ` (${before})`}`,
			weather &&
				`  ${[weatherHours(part, locale), weatherSays(weather, locale)].filter(Boolean).join(': ')}`
		]
			.filter(Boolean)
			.join('\n');
	};
	const list = some.map(line).join('\n');
	const [{ day: first }] = some;
	if (kind === 'cancelled')
		return join(
			m.invite_message_cancelled({}, options),
			list,
			m.invite_message_cancelled_more({ url }, options),
			m.invite_message_calendar({}, options)
		);
	if (kind === 'invite') {
		const by = answerBy(first, today);
		return join(
			m.invite_message_ask({}, options),
			list,
			by
				? m.invite_message_answer_by({ date: fullDay(by, today, locale), url }, options)
				: m.invite_message_answer({ url }, options)
		);
	}
	if (kind === 'change') {
		const otherDay = some.some(({ id, day }) => {
			const was = changed.find((one) => one.id === id)?.was;
			return !was || was.day !== day;
		});
		return join(
			m.invite_message_change({}, options),
			list,
			otherDay
				? m.invite_message_change_day({ url }, options)
				: m.invite_message_change_time({ url }, options),
			m.invite_message_calendar({}, options)
		);
	}
	if (kind === 'weather') {
		const risks = risksIn(some);
		return join(
			m.invite_message_weather({}, options),
			list,
			[
				(risks.includes('rain') || risks.includes('sleet')) &&
					m.invite_message_weather_rain({}, options),
				risks.includes('snow') && m.invite_message_weather_snow({}, options),
				risks.includes('wind') && m.invite_message_weather_wind({}, options),
				risks.includes('ice') && m.invite_message_weather_ice({}, options)
			]
				.filter(Boolean)
				.join(' '),
			m.invite_message_weather_more({ time: forecastMade(some, locale) ?? '', url }, options)
		);
	}
	if (kind === 'addresses')
		return (
			settings.addresses_to === 'everyone'
				? m.invite_message_addresses
				: m.invite_message_addresses_coming
		)({ url }, options);
	const days = daysBetween(today, first);
	return join(
		days === 0
			? m.invite_message_today({}, options)
			: days === 1
				? m.invite_message_tomorrow({}, options)
				: m.invite_message_soon({ date: fullDay(first, today, locale) }, options),
		list,
		m.invite_message_more({ url }, options)
	);
}

/** With the addresses at the end, unless they are there. */
export const withAddresses = (text: string, block: string) =>
	!block || text.includes(block) ? text : `${text.trimEnd()}\n\n${block}`;

/** Without them, and the rest as the member has written it. */
export const withoutAddresses = (text: string, block: string) =>
	block && text.includes(block)
		? text
				.replace(block, () => '')
				.replace(/\n{3,}/g, '\n\n')
				.trim()
		: text;

/** Whether a street address is in the text, also one that the member has written in it. */
export const saysAddress = (text: string, parts: readonly Pick<MovePartPlace, 'street'>[]) =>
	parts.some(
		({ street }) => street && text.toLocaleLowerCase('sv').includes(street.toLocaleLowerCase('sv'))
	);

// ---------------------------------------------------------------------------
// What a member has changed, kept on this device
// ---------------------------------------------------------------------------

const KEPT_MS = 30 * 24 * 60 * 60 * 1000;
const PREFIX = 'flyttapp:invite-message:';

const keptSchema = z.object({
	at: z.number(),
	text: z.string(),
	/** The app's own text and addresses when the member began to change it, or last checked it. */
	made: z.string(),
	block: z.string()
});
/** A text that a member has changed. */
export type WrittenMessage = Omit<z.infer<typeof keptSchema>, 'at'>;

/** Per member, home, message and language: two members may share a device. */
export const messageKey = (
	userId: string,
	listingId: string,
	kind: MessageKind,
	language: Language
) => `${PREFIX}${userId}:${listingId}:${kind}:${language}`;

/** What to store, or null when the text is as the app wrote it. */
export const keepMessage = (written: WrittenMessage, now: number): string | null =>
	written.text === written.made ? null : JSON.stringify({ at: now, ...written });

export function parseMessage(raw: string | null, now: number): WrittenMessage | null {
	if (!raw) return null;
	try {
		const kept = keptSchema.safeParse(JSON.parse(raw));
		if (!kept.success || now - kept.data.at >= KEPT_MS) return null;
		const { text, made, block } = kept.data;
		return { text, made, block };
	} catch {
		return null;
	}
}

/**
 * The member's text beside what the app would write by now. Where only the addresses were
 * added all of it follows the plan, and in a text of their own the addresses do. `old` says
 * that it may still have a day, time or street that is no longer right.
 */
export function withPlan(
	{ text, made: from, block: had }: WrittenMessage,
	made: string,
	block: string
): { text: string; old: boolean } {
	// A forecast that says the same is not a change, whenever it was made.
	const said = (one: string) => one.replace(/(gjord|made) .*?\d\d:\d\d/, '');
	if (had && text === withAddresses(from, had))
		return { text: withAddresses(made, block), old: false };
	const there = had !== '' && text.includes(had);
	const now = there ? (block ? text.replace(had, () => block) : withoutAddresses(text, had)) : text;
	return { text: now, old: said(from) !== said(made) || (had !== '' && !there && had !== block) };
}

/**
 * The member's thank-you with the sentence that has the link as it is now: in place of the old
 * one where that is untouched, else in place of the old address, else last.
 */
export function withNewLink(text: string, from: string, made: string): string {
	const sentence = (one: string) => one.split('\n\n').slice(1).join('\n\n');
	const address = (one: string) => one.match(/https?:\/\/\S+/)?.[0];
	const [had, now] = [sentence(from), sentence(made)];
	if (had && text.includes(had)) return text.replace(had, () => now);
	const [old, url] = [address(had), address(now)];
	if (old && url && text.includes(old)) return text.replaceAll(old, () => url);
	return `${text.trimEnd()}\n\n${now}`;
}

/** Removes what is kept on this device: what is too old, or everything at sign-out. */
export function dropInviteMessages(
	storage: Pick<Storage, 'length' | 'key' | 'getItem' | 'removeItem'>,
	which: 'old' | 'all',
	now = Date.now()
): void {
	const keys = Array.from({ length: storage.length }, (_, i) => storage.key(i));
	for (const key of keys) {
		if (!key?.startsWith(PREFIX)) continue;
		if (which === 'all' || !parseMessage(storage.getItem(key), now)) storage.removeItem(key);
	}
}
