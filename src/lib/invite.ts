/** The invite to friends who help with the move (spec 7.19, issue #452). Pure, so it is tested. */
import type { Notice } from '#lib/alerts.ts';
import { formText } from '#lib/form.ts';
import { endsTooEarly } from '#lib/helper-link.ts';
import { addDays } from '#lib/move-plan.ts';
import { m } from '#lib/paraglide/messages.js';
import { daysBetween, isDay } from '#lib/queues.ts';
import type {
	InvitePayload,
	Language,
	MoveAnswer,
	MovePartFields,
	MovePartKind,
	PendingHelperAnswers
} from '#lib/supabase/database.types.ts';

/** In the order they usually happen; 'other' has a name of its own. */
export const PART_KINDS = ['out', 'trip', 'in', 'clean', 'other'] as const satisfies MovePartKind[];
/** As the database has them. */
export const INVITE_LIMITS = {
	parts: 12,
	people: 40,
	name: 40,
	note: 200,
	partName: 60,
	needed: 20,
	floor: { min: -5, max: 60 }
} as const;
/** How long the names are kept after the last part, which the pages say. */
export const INVITE_KEPT_DAYS = 14;

export type InvitePart = InvitePayload['parts'][number];
export type AnsweredPart = MoveAnswer['parts'][number];

const kindName: Record<MovePartKind, (args: object, options: { locale: Language }) => string> = {
	out: m.invite_part_out,
	trip: m.invite_part_trip,
	in: m.invite_part_in,
	clean: m.invite_part_clean,
	other: m.invite_part_other
};

export const partName = ({ kind, name }: Pick<MovePartFields, 'kind' | 'name'>, locale: Language) =>
	name ?? kindName[kind]({}, { locale });

/** "lördag 16 januari, 09:00–12:00"; with the year when it is not this one. */
export function partWhen(
	{
		day,
		starts_at,
		ends_at
	}: Pick<MovePartFields, 'day' | 'starts_at'> & { ends_at?: string | null },
	today: string,
	locale: Language
): string {
	const date =
		day === today
			? m.invite_when_today({}, { locale })
			: new Intl.DateTimeFormat(locale === 'sv' ? 'sv-SE' : 'en-GB', {
					weekday: 'long',
					day: 'numeric',
					month: 'long',
					...(day.slice(0, 4) === today.slice(0, 4) ? {} : { year: 'numeric' }),
					timeZone: 'UTC'
				}).format(new Date(`${day}T12:00:00Z`));
	const from = starts_at?.slice(0, 5);
	const to = ends_at?.slice(0, 5);
	if (!from) return date;
	return to ? `${date}, ${from}–${to}` : m.invite_when_from({ day: date, time: from }, { locale });
}

/** "Exempelstad, våning 3, ingen hiss", or a trip's "Från Exempelby till Exempelstad"; empty when nothing is known. */
export function partWhere(
	{
		town,
		floor,
		lift,
		from,
		to
	}: Pick<MovePartFields, 'town' | 'floor' | 'lift'> & Pick<InvitePart, 'from' | 'to'>,
	locale: Language
): string {
	const options = { locale };
	if (from && to) return m.invite_trip_from_to({ from, to }, options);
	if (from) return m.invite_trip_from({ from }, options);
	if (to) return m.invite_trip_to({ to }, options);
	return [
		town,
		floor === null
			? null
			: floor === 0
				? m.invite_floor_ground({}, options)
				: m.invite_floor({ floor }, options),
		lift === null ? null : lift ? m.invite_lift({}, options) : m.invite_no_lift({}, options)
	]
		.filter(Boolean)
		.join(', ');
}

/** "3 kommer, 1 till behövs": how it stands for a part. */
export function partStands(
	{ coming, needed }: Pick<InvitePart, 'coming' | 'needed'>,
	locale: Language
): string {
	const options = { locale };
	const count =
		coming === 0 ? m.invite_coming_none({}, options) : m.invite_coming({ count: coming }, options);
	const missing = (needed ?? 0) - coming;
	if (missing > 0)
		return coming === 0
			? m.invite_needed({ count: missing }, options)
			: `${count}, ${m.invite_missing({ count: missing }, options)}`;
	return needed ? `${count}, ${m.invite_enough({}, options)}` : count;
}

/** In the order they happen. */
export function byTime(
	a: Pick<MovePartFields, 'day' | 'starts_at'>,
	b: Pick<MovePartFields, 'day' | 'starts_at'>
): number {
	return a.day.localeCompare(b.day) || (a.starts_at ?? '99').localeCompare(b.starts_at ?? '99');
}

/** A trip goes between the towns of moving out and moving in, as `private.move_part_payload()` has it. */
export function withRoute<T extends MovePartFields>(
	parts: readonly T[]
): (T & Pick<InvitePart, 'from' | 'to'>)[] {
	const townOf = (kind: MovePartKind) =>
		[...parts].sort(byTime).find((part) => part.kind === kind && part.town)?.town ?? null;
	return parts.map((part) =>
		part.kind === 'trip' ? { ...part, from: townOf('out'), to: townOf('in') } : part
	);
}

/** Further from the day they move in than this, a part is asked about. */
const NEAR_DAYS = 7;

/**
 * Whether a part's day looks left behind when the move was put off or brought forward:
 * the days do not follow, as friends have said yes to them.
 */
export function looksLeftBehind(
	{ kind, day }: Pick<MovePartFields, 'kind' | 'day'>,
	moveOn: string
): boolean {
	if (kind === 'in' && day < moveOn) return true;
	return (
		(kind === 'out' || kind === 'trip' || kind === 'in') &&
		Math.abs(daysBetween(moveOn, day)) > NEAR_DAYS
	);
}

/** The last day of the move: when they move in, or a part that is later. */
export const lastDayOf = (moveOn: string, parts: readonly Pick<MovePartFields, 'day'>[]): string =>
	parts.reduce((last, { day }) => (day > last ? day : last), moveOn);

/**
 * Whether the page leads with where things go: from the day the carrying starts.
 * Until then it leads with the question who can come.
 */
export function boxesFirst(
	parts: readonly Pick<MovePartFields, 'day' | 'kind'>[],
	today: string
): boolean {
	const carried = parts.filter(({ kind }) => kind === 'out' || kind === 'trip' || kind === 'in');
	const days = (carried.length > 0 ? carried : parts).map(({ day }) => day).sort();
	return days.length === 0 || days[0] <= today;
}

/** What the page says to a friend who has answered: a heading. */
export const thanks = ({ name, parts }: MoveAnswer, options: { locale: Language }) =>
	parts.length > 0
		? m.invite_page_thanks({ name }, options)
		: m.invite_page_thanks_no({ name }, options);

/** Words with digits that could open a door, which a text that is sent on should not hold. */
export function looksLikeCode(text: string): boolean {
	return (
		/(?:kod|code)\D{0,15}\d{3,}/i.test(text) ||
		/\d{3,}\D{0,15}(?:kod|code)/i.test(text) ||
		/[#*]\s?\d{3,}|(?<!\d)\d{3,}\s?[#*]/.test(text)
	);
}

/** As `private.has_personnummer()`. */
const hasPersonnummer = (text: string) =>
	/(?:^|\D)(?:19|20)?\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01]|[6-8]\d|9[01])[-+]\d{4}(?:\D|$)/.test(
		text
	);

// ---------------------------------------------------------------------------
// The people
// ---------------------------------------------------------------------------

export type InvitePerson = {
	id: string;
	name: string;
	/** The friend's own words, and the members' about them. */
	message: string | null;
	note: string | null;
	declined: boolean;
	from_link: boolean;
	corrected: boolean;
	told_apart: boolean;
	parts: string[];
	/** Those of them that have been moved since this person said yes. */
	moved: string[];
};

/** Who comes, who can't, and who has not said. */
export const standing = ({ declined, parts }: Pick<InvitePerson, 'declined' | 'parts'>) =>
	parts.length > 0 ? 'coming' : declined ? 'declined' : 'waiting';

const nameKey = (name: string) => name.trim().replace(/\s+/g, ' ').toLocaleLowerCase('sv');

/** Someone the members added and an answer from the link that may be the same person. */
type Named = Pick<InvitePerson, 'id' | 'name' | 'from_link' | 'told_apart'>;
export function samePeople<T extends Named>(people: readonly T[]): { answer: T; added: T }[] {
	const added = people.filter((one) => !one.from_link);
	return people
		.filter((one) => one.from_link && !one.told_apart)
		.flatMap((answer) => {
			const same = added.find((one) => nameKey(one.name) === nameKey(answer.name));
			return same ? [{ answer, added: same }] : [];
		});
}

/** How many come, can't and have not said. Who may be on the list twice counts by their own answer. */
export function countPeople(people: readonly (Named & Pick<InvitePerson, 'declined' | 'parts'>)[]) {
	const twice = new Set(samePeople(people).map(({ added }) => added.id));
	const all = people.filter(({ id }) => !twice.has(id)).map(standing);
	const count = (which: ReturnType<typeof standing>) => all.filter((is) => is === which).length;
	return {
		coming: count('coming'),
		waiting: count('waiting'),
		declined: count('declined'),
		/** Names that a member is asked about. */
		unsure: twice.size
	};
}

export type InviteRow = {
	coming: number;
	waiting: number;
	unsure: number;
	/** The last day of the link that works longest; null when none works. */
	until: string | null;
	/** That is before the move is done. */
	early: boolean;
	open: boolean;
	/** Nobody is on the list. */
	empty: boolean;
};

/** What Flytten says about those who help; null when the move is well over. */
export function inviteRow({
	moveOn,
	today,
	lastDays,
	parts,
	people,
	open
}: {
	moveOn: string;
	today: string;
	/** The last day of each link that has not been turned off. */
	lastDays: readonly string[];
	parts: readonly Pick<MovePartFields, 'day'>[];
	people: Parameters<typeof countPeople>[0];
	open: boolean;
}): InviteRow | null {
	const last = lastDayOf(moveOn, parts);
	const until =
		lastDays
			.filter((day) => day >= today)
			.sort()
			.at(-1) ?? null;
	if (!until && daysBetween(last, today) > 3) return null;
	return {
		...countPeople(people),
		until,
		early: until !== null && endsTooEarly(until, last, today) !== undefined,
		open,
		empty: people.length === 0
	};
}

// ---------------------------------------------------------------------------
// The forms
// ---------------------------------------------------------------------------

export type PartErrors = Partial<
	Record<'name' | 'day' | 'starts_at' | 'ends_at' | 'needed' | 'floor', 'missing' | 'wrong'>
>;

const TIME = /^(?:[01]\d|2[0-3]):[0-5]\d/;

/** A part as the members write it. */
export function parsePartForm(
	form: FormData
): { ok: true; part: MovePartFields } | { ok: false; errors: PartErrors } {
	const errors: PartErrors = {};
	const kind = PART_KINDS.find((one) => one === formText(form, 'kind')) ?? 'other';
	const short = (field: string) => formText(form, field).replace(/\s+/g, ' ');
	const name = short('name');
	// A trip's towns are those of moving out and moving in.
	const town = kind === 'trip' ? '' : short('town');
	if (kind === 'other' && !name) errors.name = 'missing';
	if (name.length > INVITE_LIMITS.partName || hasPersonnummer(name)) errors.name = 'wrong';
	const day = formText(form, 'day');
	if (!isDay(day)) errors.day = 'missing';
	const time = (field: 'starts_at' | 'ends_at') => {
		const typed = formText(form, field);
		if (typed && !TIME.test(typed)) errors[field] = 'wrong';
		return typed.slice(0, 5) || null;
	};
	const starts_at = time('starts_at');
	const ends_at = time('ends_at');
	if (ends_at && !starts_at) errors.starts_at ??= 'missing';
	else if (ends_at && starts_at && ends_at <= starts_at) errors.ends_at ??= 'wrong';
	const whole = (field: 'needed' | 'floor', min: number, max: number) => {
		const typed = formText(form, field);
		if (!typed) return null;
		const value = Number(typed);
		if (!Number.isInteger(value) || value < min || value > max) errors[field] = 'wrong';
		return value;
	};
	const needed = whole('needed', 1, INVITE_LIMITS.needed);
	const { min, max } = INVITE_LIMITS.floor;
	const floor = kind === 'trip' ? null : whole('floor', min, max);
	const lift = kind === 'trip' ? '' : formText(form, 'lift');
	if (Object.keys(errors).length > 0) return { ok: false, errors };
	return {
		ok: true,
		part: {
			kind,
			name: name || null,
			day,
			starts_at,
			ends_at,
			town: town.slice(0, 60) || null,
			floor,
			lift: lift === 'yes' ? true : lift === 'no' ? false : null,
			needed
		}
	};
}

export type AnswerValues = { name: string; note: string; parts: string[]; declined: boolean };
export type AnswerError = 'name' | 'note' | 'parts';

/**
 * An answer, as a friend sends it or a member writes it down. A member may save
 * someone who has not answered (`unknown`), which the database refuses from a friend.
 */
export function parseAnswerForm(form: FormData): {
	values: AnswerValues;
	error: AnswerError | null;
} {
	const answer = formText(form, 'answer');
	const declined = answer === 'no';
	const values = {
		// On one line, as it is shown.
		name: formText(form, 'name').replace(/\s+/g, ' '),
		note: formText(form, 'note'),
		parts:
			declined || answer === 'unknown'
				? []
				: form.getAll('part').filter((id) => typeof id === 'string'),
		declined
	};
	const { name, note, parts } = values;
	const error =
		!name || name.length > INVITE_LIMITS.name || hasPersonnummer(name)
			? 'name'
			: note.length > INVITE_LIMITS.note || hasPersonnummer(note)
				? 'note'
				: !declined && answer !== 'unknown' && parts.length === 0
					? 'parts'
					: null;
	return { values, error };
}

// ---------------------------------------------------------------------------
// The notice
// ---------------------------------------------------------------------------

/** More names than this in a notice are counted. */
const NAMED = 3;

/** To the people, whom the notice is about. */
export const invitePath = (listingId: string) => `/listings/${listingId}/move/helpers#people-title`;

/** One notice for all the answers since the last one, in the member's language. */
export function answersNotice({
	language,
	listing_id,
	answers
}: Pick<PendingHelperAnswers, 'language' | 'listing_id' | 'answers'>): Notice {
	const options = { locale: language };
	const list = new Intl.ListFormat(language === 'sv' ? 'sv-SE' : 'en-GB');
	const names = (people: readonly { name: string }[]) =>
		list.format([
			...people.slice(0, NAMED).map(({ name }) => name),
			...(people.length > NAMED
				? [m.invite_notice_more({ count: people.length - NAMED }, options)]
				: [])
		]);
	const can = answers.filter(({ parts }) => parts.length > 0);
	const cannot = answers.filter(({ parts }) => parts.length === 0);
	const [first] = answers;
	const one = answers.length === 1;
	return {
		title: !one
			? m.invite_notice_title({ count: answers.length }, options)
			: can.length === 1
				? m.invite_notice_yes({ name: first.name }, options)
				: m.invite_notice_no({ name: first.name }, options),
		body: !one
			? [
					can.length > 0 && m.invite_notice_can({ names: names(can) }, options),
					cannot.length > 0 && m.invite_notice_cannot({ names: names(cannot) }, options)
				]
					.filter(Boolean)
					.join(' ')
			: can.length === 1
				? list.format(first.parts.map((part) => partName(part, language)))
				: m.invite_notice_see({}, options),
		url: invitePath(listing_id),
		tag: `helpers-${listing_id}`,
		kind: 'helper_answer',
		listingId: null
	};
}

/** When the names and answers are deleted. */
export const keptUntil = (parts: readonly Pick<MovePartFields, 'day'>[], moveOn: string) =>
	addDays(
		parts.length > 0 ? parts.reduce((last, { day }) => (day > last ? day : last), '') : moveOn,
		INVITE_KEPT_DAYS
	);
