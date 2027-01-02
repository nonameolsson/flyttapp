/** The invite to friends who help with the move (spec 7.19, issue #452). Pure, so it is tested. */
import { riskName, risksIn, weatherOf, weatherPieces } from '#lib/forecast.ts';
import type { Notice } from '#lib/alerts.ts';
import { broughtBy } from '#lib/bring.ts';
import { formText } from '#lib/form.ts';
import { endsTooEarly } from '#lib/helper-link.ts';
import { addDays } from '#lib/move-plan.ts';
import { m } from '#lib/paraglide/messages.js';
import { daysBetween, isDay } from '#lib/queues.ts';
import type {
	InvitePayload,
	InviteSettings,
	InviteShowFrom,
	Language,
	MoveAnswer,
	MoveJob,
	MovePartFields,
	MovePartAddress,
	MovePartKind,
	MovePartPlace,
	MoveStay,
	PendingAddressNotice,
	PendingHelperAnswers,
	PendingMoveEve,
	PendingMoveWeather,
	PendingMoveLate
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
	street: 100,
	parking: 120,
	heavy: 12,
	heavyName: 40,
	jobs: 40,
	jobName: 60,
	needed: 20,
	floor: { min: -5, max: 60 }
} as const;
/** In the order the settings list them. */
export const SHOW_CHOICES = [
	'now',
	'14',
	'7',
	'3',
	'1',
	'never'
] as const satisfies InviteShowFrom[];
/** How long the names are kept after the last part, which the pages say. */
export const KEEP_CHOICES = [3, 14, 30] as const satisfies InviteSettings['keep_days'][];
/** As the database has them for an invite nobody has set. */
export const INVITE_DEFAULTS: InviteSettings = {
	show_times: 'now',
	show_addresses: '7',
	addresses_to: 'coming',
	show_names: false,
	keep_days: 14,
	photos: true
};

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

// ---------------------------------------------------------------------------
// Part of the time
// ---------------------------------------------------------------------------

type Times = Pick<MovePartFields, 'starts_at' | 'ends_at'>;
const clock = (time: string | null) => time?.slice(0, 5) ?? null;

/** The stay as it is worth saying: nothing when it is the whole part. */
export function partStay(part: Times, stay: MoveStay | null | undefined): MoveStay | null {
	const [start, end] = [clock(part.starts_at), clock(part.ends_at)];
	const from = clock(stay?.from ?? null);
	const until = clock(stay?.until ?? null);
	const said = {
		from: from && !(start && from <= start) ? from : null,
		until: until && !(end && until >= end) ? until : null
	};
	return said.from || said.until ? said : null;
}

/** "till 15:00", "från 12:00" or "12:00–15:00". */
export function staySays({ from, until }: MoveStay, locale: Language): string {
	const options = { locale };
	if (from && until) return `${clock(from)}–${clock(until)}`;
	if (from) return m.invite_stay_from({ time: clock(from)! }, options);
	return until ? m.invite_stay_until({ time: clock(until)! }, options) : '';
}

/** What is wrong with a stay: it ends before it starts, or the part is not on then. */
export function stayProblem(part: Times, { from, until }: MoveStay): 'order' | 'outside' | null {
	if (from && until && until <= from) return 'order';
	const [start, end] = [clock(part.starts_at), clock(part.ends_at)];
	return (until && start && until <= start) || (from && end && from >= end) ? 'outside' : null;
}

/** The end to correct: both are wrong together when they are the wrong way round. */
export const wrongEnd = (part: Times, stay: MoveStay): 'from' | 'until' =>
	stayProblem(part, stay) === 'outside' &&
	!(stay.until && part.starts_at && stay.until <= clock(part.starts_at)!)
		? 'from'
		: 'until';

/** They can come only when the part is not on, as when it has been moved since. */
export const notThen = (part: Times, stay: MoveStay | null | undefined): boolean =>
	!!stay && stayProblem(part, stay) === 'outside';

export type Hands = { from: string; until: string; hands: number };
/**
 * How many are there through a part, from one change to the next. `stays` is one for each who
 * comes only part of the time; the rest are there throughout. None without a start and an end.
 */
export function handsOver(
	{ starts_at, ends_at, coming }: Times & { coming: number },
	stays: readonly MoveStay[]
): Hands[] {
	const [start, end] = [clock(starts_at), clock(ends_at)];
	if (!start || !end) return [];
	// Time outside the part is no help with it.
	const there = stays
		.map(({ from, until }) => ({
			from: [clock(from) ?? start, start].sort()[1],
			until: [clock(until) ?? end, end].sort()[0]
		}))
		.filter(({ from, until }) => from < until);
	const cuts = [...new Set([start, end, ...there.flatMap(({ from, until }) => [from, until])])];
	cuts.sort();
	const spans: Hands[] = [];
	for (const [i, from] of cuts.slice(0, -1).entries()) {
		const hands =
			coming - stays.length + there.filter((one) => one.from <= from && one.until > from).length;
		const before = spans.at(-1);
		if (before?.hands === hands) before.until = cuts[i + 1];
		else spans.push({ from, until: cuts[i + 1], hands });
	}
	return spans;
}

/** "09:00–12:00: 4 på plats" and, when they are too few, "2 till behövs": a line each, none when everyone stays throughout. */
export function handsSay(
	part: Times & Pick<InvitePart, 'coming' | 'needed'>,
	stays: readonly MoveStay[],
	locale: Language
): { text: string; missing: string | null }[] {
	const spans = stays.length > 0 ? handsOver(part, stays) : [];
	return spans.map(({ from, until, hands }) => {
		const missing = (part.needed ?? 0) - hands;
		const text = m.invite_hands({ from, until, count: hands }, { locale });
		return {
			text,
			missing: missing > 0 ? m.invite_missing({ count: missing }, { locale }) : null
		};
	});
}

/**
 * "3 kommer, 1 till behövs": how it stands for a part. When somebody stays only part of the
 * time it says when more are needed. Who can't come when the part is on is not counted.
 */
export function partStands(
	{
		coming: all,
		needed,
		starts_at,
		ends_at,
		stays: said = []
	}: Pick<InvitePart, 'coming' | 'needed'> & Times & { stays?: readonly MoveStay[] },
	locale: Language
): string {
	const options = { locale };
	const part = { starts_at, ends_at };
	const stays = said.filter((stay) => !notThen(part, stay));
	const coming = all - (said.length - stays.length);
	if (coming === 0)
		return needed ? m.invite_needed({ count: needed }, options) : m.invite_coming_none({}, options);
	const count = m.invite_coming({ count: coming }, options);
	if (!needed) return count;
	const spans = stays.length > 0 ? handsOver({ ...part, coming }, stays) : [];
	if (spans.length > 1) {
		const short = spans.filter(({ hands }) => hands < needed);
		if (short.length > 0)
			return `${count}, ${short
				.map(({ from, until, hands }) =>
					m.invite_missing_then({ count: needed - hands, from, until }, options)
				)
				.join(', ')}`;
	}
	const missing = needed - (spans[0]?.hands ?? coming);
	return `${count}, ${missing > 0 ? m.invite_missing({ count: missing }, options) : m.invite_enough({}, options)}`;
}

/** What a part shows later, or only to some: the first day of each. */
type Later = Pick<
	InvitePart,
	'times_from' | 'time_unsaid' | 'addresses' | 'addresses_from' | 'addresses_if_coming'
>;

/** "18 januari", as the pages say a day that something shows from. */
const showDay = (day: string, locale: Language) =>
	new Intl.DateTimeFormat(locale === 'sv' ? 'sv-SE' : 'en-GB', {
		day: 'numeric',
		month: 'long',
		timeZone: 'UTC'
	}).format(new Date(`${day}T12:00:00Z`));
const first = (days: (string | null)[]) => days.filter((day) => day !== null).sort()[0] ?? null;

/** What does not show yet and when it does, a sentence each. Nothing about what never will. */
export function comesLater(parts: readonly Later[], locale: Language): string[] {
	const options = { locale };
	const times = first(parts.map((part) => part.times_from));
	const addresses = first(parts.map((part) => part.addresses_from));
	const onlyComing = parts.some((part) => part.addresses_if_coming);
	return [
		times
			? m.invite_later_times({ date: showDay(times, locale) }, options)
			: parts.some((part) => part.time_unsaid)
				? m.invite_page_time({}, options)
				: null,
		onlyComing
			? addresses
				? m.invite_later_coming_from({ date: showDay(addresses, locale) }, options)
				: m.invite_later_coming({}, options)
			: addresses && m.invite_later_addresses({ date: showDay(addresses, locale) }, options)
	].flatMap((line) => line || []);
}

/** Nothing is said on the page about where it is: they get it from who asked them. */
export const noAddress = (parts: readonly Later[]) =>
	parts.every((part) => part.addresses.length === 0 && part.addresses_from === null);

/** "Kim, Bo och 2 till": those who agreed to be named, and how many more come. */
export function whoComes({ coming, who }: Pick<InvitePart, 'coming' | 'who'>, locale: Language) {
	if (who.length === 0) return '';
	const more = coming - who.length;
	return new Intl.ListFormat(locale === 'sv' ? 'sv-SE' : 'en-GB').format([
		...who,
		...(more > 0 ? [m.invite_notice_more({ count: more }, { locale })] : [])
	]);
}

/** The address in the phone's or the computer's maps. */
export function addressUrl({ street, town }: Pick<MovePartAddress, 'street' | 'town'>): string {
	const url = new URL('https://www.google.com/maps/search/');
	url.searchParams.set('api', '1');
	url.searchParams.set('query', [street, town].filter(Boolean).join(', '));
	return url.href;
}

/** The way there, in the phone's maps. */
export function directionsUrl({ street, town }: Pick<MovePartAddress, 'street' | 'town'>): string {
	const url = new URL('https://www.google.com/maps/dir/');
	url.searchParams.set('api', '1');
	url.searchParams.set('destination', [street, town].filter(Boolean).join(', '));
	return url.href;
}

/** What a friend helps with today, as their page leads with it: the first that is not over, and the next. */
export function partsToday<
	T extends Pick<MovePartFields, 'day' | 'starts_at' | 'ends_at'> & { stay?: MoveStay | null }
>(parts: readonly T[], today: string, time: string): { now: T | null; then: T | null } {
	const ahead = [...parts].sort(byTime).filter(({ day, ends_at, stay }, i, all) => {
		if (day !== today) return day > today;
		// Over for them when they leave.
		const end = stay?.until ?? ends_at;
		if (end) return end.slice(0, 5) > time;
		// Without an end it is over when their next one begins.
		return !all
			.slice(i + 1)
			.some((next) => next.day === today && next.starts_at && next.starts_at.slice(0, 5) <= time);
	});
	const [now = null, then = null] = ahead;
	return { now, then: then && now && then.day === now.day ? then : null };
}

/** In the order they happen. */
export function byTime(
	a: Pick<MovePartFields, 'day' | 'starts_at'>,
	b: Pick<MovePartFields, 'day' | 'starts_at'>
): number {
	return a.day.localeCompare(b.day) || (a.starts_at ?? '99').localeCompare(b.starts_at ?? '99');
}

/** "våning 3 i Exempelby": the homes with stairs and no lift, each once. */
export function stairs(
	parts: readonly Pick<MovePartFields, 'kind' | 'town' | 'floor' | 'lift'>[],
	locale: Language
): string[] {
	const options = { locale };
	return [
		...new Set(
			parts.flatMap(({ floor, lift, town }) =>
				floor && lift === false
					? [
							town
								? m.invite_first_floor_in({ floor, town }, options)
								: m.invite_first_floor({ floor }, options)
						]
					: []
			)
		)
	];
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
export const thanks = (
	{ name, parts }: MoveAnswer,
	options: { locale: Language },
	today: string
) => {
	const ahead = parts.filter(({ day }) => day >= today);
	if (ahead.some(newDay)) return m.invite_page_new_day({ name }, options);
	return parts.length > 0
		? m.invite_page_thanks({ name }, options)
		: m.invite_page_thanks_no({ name }, options);
};

/** Words with digits that could open a door, which a text that is sent on should not hold. */
export function looksLikeCode(text: string): boolean {
	return (
		/(?:kod|code)\D{0,15}\d{3,}/i.test(text) ||
		/\d{3,}\D{0,15}(?:kod|code)/i.test(text) ||
		/[#*]\s?\d{3,}|(?<!\d)\d{3,}\s?[#*]/.test(text)
	);
}

/** A street and its number, which a text that everyone who comes can read should not hold. */
export const looksLikeAddress = (text: string): boolean =>
	/(?:gatan|vägen|gränd|torget|stigen|allén)\s+\d/iu.test(text) ||
	/\b(?:street|road|avenue|lane)\s+\d|\b\d+[a-z]?\s+\p{L}+\s+(?:street|road|avenue|lane)\b/iu.test(
		text
	);

/** As `private.has_personnummer()`. */
export const hasPersonnummer = (text: string) =>
	/(?:^|\D)(?:19|20)?\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01]|[6-8]\d|9[01])[-+]\d{4}(?:\D|$)/.test(
		text
	);

// ---------------------------------------------------------------------------
// The jobs
// ---------------------------------------------------------------------------

/** A job as the members have it, with who does it. */
export type InviteJob = Pick<MoveJob, 'id' | 'name' | 'note' | 'needed'> & {
	part_id: string;
	/** Their ids. */
	helpers: string[];
};

type Idea = { name: (args: object, options: { locale: Language }) => string; needed: number };
/** To add with a tap. Nothing is added by itself. */
const JOB_IDEAS: Record<MovePartKind, readonly Idea[]> = {
	out: [
		{ name: m.invite_job_idea_carry, needed: 2 },
		{ name: m.invite_job_idea_apart, needed: 1 },
		{ name: m.invite_job_idea_pack, needed: 1 }
	],
	trip: [
		{ name: m.invite_job_idea_drive, needed: 1 },
		{ name: m.invite_job_idea_load, needed: 2 }
	],
	in: [
		{ name: m.invite_job_idea_carry, needed: 2 },
		{ name: m.invite_job_idea_together, needed: 1 },
		{ name: m.invite_job_idea_food, needed: 1 }
	],
	clean: [
		{ name: m.invite_job_idea_kitchen, needed: 1 },
		{ name: m.invite_job_idea_bathroom, needed: 1 },
		{ name: m.invite_job_idea_windows, needed: 1 }
	],
	other: []
};

/** What is not on the part's list yet. */
export const jobIdeas = (
	kind: MovePartKind,
	jobs: readonly Pick<InviteJob, 'name'>[],
	locale: Language
): { name: string; needed: number }[] =>
	JOB_IDEAS[kind]
		.map(({ name, needed }) => ({ name: name({}, { locale }), needed }))
		.filter(({ name }) => !jobs.some((job) => nameKey(job.name) === nameKey(name)));

/** "2 behövs", "1 till behövs", or that it has who it takes. */
export function jobStands(
	{ taken, needed }: Pick<MoveJob, 'taken' | 'needed'>,
	locale: Language
): string {
	const options = { locale };
	const missing = needed - taken;
	if (missing <= 0) return m.invite_job_full({}, options);
	return taken > 0
		? m.invite_missing({ count: missing }, options)
		: m.invite_needed({ count: missing }, options);
}

export type JobProblem = 'name' | 'note' | 'needed' | 'many' | 'left';

/** A job as the members write it. */
export function parseJobForm(form: FormData): {
	job: Pick<InviteJob, 'name' | 'note' | 'needed'>;
	error: 'name' | 'note' | 'needed' | null;
} {
	const name = formText(form, 'name').replace(/\s+/g, ' ');
	const note = formText(form, 'note');
	const needed = Number(formText(form, 'needed') || 1);
	return {
		job: { name, note: note || null, needed },
		error:
			!name || name.length > INVITE_LIMITS.jobName || hasPersonnummer(name)
				? 'name'
				: note.length > INVITE_LIMITS.note || hasPersonnummer(note)
					? 'note'
					: !Number.isInteger(needed) || needed < 1 || needed > INVITE_LIMITS.needed
						? 'needed'
						: null
	};
}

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
	/** When they can, for those of the parts they come to only part of the time. */
	stays: Record<string, MoveStay>;
	/** Those of them that have another time since this person said yes, which still counts. */
	moved: string[];
	/** Those that have another day: a yes was for its day, so they do not count until they say it again. */
	unconfirmed: string[];
	/** Today: the parts they have come to, or are late for and when they come. */
	onDay?: { part_id: string; late: string | null }[];
};

/** What a friend said yes to beside what the part is now. */
type SaidYes = { part_id: string; day: string; starts_at: string | null; time_known: boolean };
type Dated = Pick<MovePartFields, 'day' | 'starts_at'> & { id: string };

/** Which parts have another day, or only another time, than the one that was said yes to. */
export function sinceYes(
	said: readonly SaidYes[],
	parts: readonly Dated[]
): Pick<InvitePerson, 'moved' | 'unconfirmed'> {
	const moved: string[] = [];
	const unconfirmed: string[] = [];
	for (const one of said) {
		const part = parts.find(({ id }) => id === one.part_id);
		if (!part) continue;
		if (part.day !== one.day) unconfirmed.push(part.id);
		else if (one.time_known && part.starts_at !== one.starts_at) moved.push(part.id);
	}
	return { moved, unconfirmed };
}

/** On a friend's page: the part has another day, which their yes was not for. */
export const newDay = ({ day, was }: Pick<AnsweredPart, 'day' | 'was'>) =>
	was !== null && was.day !== day;

/** Who comes, who can't, and who has not said. */
export const standing = ({
	declined,
	parts,
	unconfirmed
}: Pick<InvitePerson, 'declined' | 'parts' | 'unconfirmed'>) =>
	parts.some((id) => !unconfirmed.includes(id)) ? 'coming' : declined ? 'declined' : 'waiting';

export const nameKey = (name: string) => name.trim().replace(/\s+/g, ' ').toLocaleLowerCase('sv');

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
export function countPeople(
	people: readonly (Named & Pick<InvitePerson, 'declined' | 'parts' | 'unconfirmed'>)[]
) {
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
	Record<
		'name' | 'day' | 'starts_at' | 'ends_at' | 'needed' | 'floor' | 'street' | 'parking',
		'missing' | 'wrong'
	>
>;

const TIME = /^(?:[01]\d|2[0-3]):[0-5]\d/;

/** A part as the members write it. */
export function parsePartForm(
	form: FormData
): { ok: true; part: MovePartFields & MovePartPlace } | { ok: false; errors: PartErrors } {
	const errors: PartErrors = {};
	const kind = PART_KINDS.find((one) => one === formText(form, 'kind')) ?? 'other';
	const short = (field: string) => formText(form, field).replace(/\s+/g, ' ');
	const name = short('name');
	// A trip's towns are those of moving out and moving in.
	const town = kind === 'trip' ? '' : short('town');
	if (kind === 'other' && !name) errors.name = 'missing';
	if (name.length > INVITE_LIMITS.partName || hasPersonnummer(name)) errors.name = 'wrong';
	/** A trip goes between the addresses of the two homes. */
	const place = (field: 'street' | 'parking') => {
		const typed = kind === 'trip' ? '' : short(field);
		if (typed.length > INVITE_LIMITS[field] || hasPersonnummer(typed)) errors[field] = 'wrong';
		return typed || null;
	};
	const street = place('street');
	const parking = place('parking');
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
			street,
			parking,
			floor,
			lift: lift === 'yes' ? true : lift === 'no' ? false : null,
			needed
		}
	};
}

export type AnswerValues = {
	name: string;
	note: string;
	parts: string[];
	/** When they can, for the parts they come to only part of the time. */
	stays: Record<string, MoveStay>;
	declined: boolean;
};
export type AnswerError = 'name' | 'note' | 'parts' | 'stay';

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
		stays: {} as Record<string, MoveStay>,
		declined
	};
	let wrongStay = false;
	for (const id of values.parts) {
		const [from, until] = ['from', 'until'].map((end) => {
			const typed = formText(form, `${end}-${id}`);
			if (typed && !TIME.test(typed)) wrongStay = true;
			return typed.slice(0, 5) || null;
		});
		if (!from && !until) continue;
		values.stays[id] = { from, until };
		// Whether the part is on then, the database knows.
		if (from && until && until <= from) wrongStay = true;
	}
	const { name, note, parts } = values;
	const error =
		!name || name.length > INVITE_LIMITS.name || hasPersonnummer(name)
			? 'name'
			: note.length > INVITE_LIMITS.note || hasPersonnummer(note)
				? 'note'
				: !declined && answer !== 'unknown' && parts.length === 0
					? 'parts'
					: wrongStay
						? 'stay'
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
	const rest = {
		url: invitePath(listing_id),
		tag: `helpers-${listing_id}`,
		kind: 'helper_answer',
		listingId: null
	} as const;
	/** What they do and bring, beside coming. */
	const extras = ({ jobs, things, own, items }: (typeof answers)[number]) => {
		const brings = broughtBy({ things, own, items }, language);
		return [
			jobs.length > 0 && m.invite_jobs_of({ jobs: list.format(jobs) }, options),
			brings.length > 0 && m.bring_notice_body({ things: list.format(brings) }, options)
		]
			.filter(Boolean)
			.join('. ');
	};
	// Nobody's answer is new, only who does or brings what.
	if (answers.every(({ jobs_only }) => jobs_only)) {
		if (answers.some(({ bring_new }) => bring_new))
			return {
				title: one
					? m.bring_notice_title({ name: first.name }, options)
					: m.bring_notice_title_many({ count: answers.length }, options),
				body: (one && extras(first)) || m.bring_notice_see({}, options),
				...rest
			};
		return {
			title: !one
				? m.invite_notice_jobs_title({ count: answers.length }, options)
				: first.jobs.length > 0
					? m.invite_notice_job_taken({ name: first.name }, options)
					: m.invite_notice_job_left({ name: first.name }, options),
			body:
				one && first.jobs.length > 0
					? list.format(first.jobs)
					: m.invite_notice_jobs_see({}, options),
			...rest
		};
	}
	const more = one ? extras(first) : '';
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
				? list.format(
						first.parts.map((part) => {
							const stay = partStay(part, part.stay);
							return stay
								? `${partName(part, language)} (${staySays(stay, language)})`
								: partName(part, language);
						})
					) + (more && `. ${more}`)
				: m.invite_notice_see({}, options),
		...rest
	};
}

/** To a message that is ready to send. */
const messagePath = (listingId: string, kind: 'addresses' | 'reminder' | 'change' | 'weather') =>
	`/listings/${listingId}/move/helpers?message=${kind}#messages-title`;

/** The evening before, to both members: a message to the friends is ready. */
export function eveNotice({
	language,
	listing_id,
	coming,
	unsaid
}: Pick<PendingMoveEve, 'language' | 'listing_id' | 'coming' | 'unsaid'>): Notice {
	const options = { locale: language };
	return {
		title:
			coming > 0
				? m.invite_eve_notice_title({}, options)
				: m.invite_eve_notice_title_none({}, options),
		body:
			coming === 0
				? m.invite_eve_notice_none({ unsaid }, options)
				: unsaid > 0
					? m.invite_eve_notice_some({ count: coming, unsaid }, options)
					: m.invite_eve_notice_body({ count: coming }, options),
		// Who has not said whether the new day suits them needs to hear of it first.
		url: messagePath(listing_id, coming > 0 ? 'reminder' : 'change'),
		tag: `helper-eve-${listing_id}`,
		kind: 'helper_answer',
		listingId: null
	};
}

/** Two days before, to both members, when there is a clear risk of bad weather. Null without one. */
export function weatherNotice({
	language,
	listing_id,
	friends,
	parts
}: Pick<PendingMoveWeather, 'language' | 'listing_id' | 'friends' | 'parts'>): Notice | null {
	const options = { locale: language };
	const risks = risksIn(parts);
	if (risks.length === 0) return null;
	const what = new Intl.ListFormat(language === 'sv' ? 'sv-SE' : 'en-GB').format(
		risks.map((risk) => riskName(risk, language))
	);
	// Each part with a risk, and only what the risk is: the title never names one without its place.
	const says = parts
		.flatMap((part) => {
			const weather = weatherOf(part);
			const risky = weather ? weatherPieces(weather, language).filter((one) => one.risky) : [];
			return risky.length === 0
				? []
				: m.weather_notice_body(
						{
							part: partName(part, language),
							day: showDay(part.day, language),
							weather: risky.map(({ text }) => text).join(', ')
						},
						options
					);
		})
		.join(' ');
	return {
		title: m.weather_notice_title({ what }, options),
		body: friends ? `${says} ${m.weather_notice_message({}, options)}` : says,
		url: friends ? messagePath(listing_id, 'weather') : `/listings/${listing_id}/move/day`,
		tag: `move-weather-${listing_id}`,
		kind: 'helper_answer',
		listingId: null
	};
}

/** Who is late today, or comes in time after all: to both members, who stand there waiting. */
export function lateNotice({
	language,
	listing_id,
	lates
}: Pick<PendingMoveLate, 'language' | 'listing_id' | 'lates'>): Notice {
	const options = { locale: language };
	const says = ({ name, to }: (typeof lates)[number]) =>
		to
			? m.late_notice_comes({ name, time: to }, options)
			: m.late_notice_in_time({ name }, options);
	const [first] = lates;
	const about = partName({ kind: first.kind, name: first.part }, language);
	return {
		title: lates.length > 1 ? m.late_notice_title({ count: lates.length }, options) : says(first),
		body: lates.length > 1 ? lates.map(says).join('. ') : about,
		url: `/listings/${listing_id}/move/day`,
		// The newest stands for what was said before it.
		tag: `helper-late-${listing_id}`,
		kind: 'helper_answer',
		listingId: null
	};
}

/** Friends can see the addresses from today: said to the members, who may want to tell them. */
export function addressNotice({
	language,
	listing_id,
	to
}: Pick<PendingAddressNotice, 'language' | 'listing_id' | 'to'>): Notice {
	const options = { locale: language };
	return {
		title: m.invite_address_notice_title({}, options),
		body:
			to === 'everyone'
				? m.invite_address_notice_everyone({}, options)
				: m.invite_address_notice_coming({}, options),
		url: messagePath(listing_id, 'addresses'),
		tag: `helper-addresses-${listing_id}`,
		kind: 'helper_answer',
		listingId: null
	};
}

/**
 * What was changed in the form about what is heavy: things are `f:` and a piece of furniture,
 * or `w:` and something they wrote. Null when what is written is too long or too private.
 */
export function parseHeavyForm(
	form: FormData
): { added: ({ furniture_id: string } | { name: string })[]; removed: string[] } | null {
	const all = (field: string) => form.getAll(field).filter((one) => typeof one === 'string');
	const [had, things] = [all('had'), all('thing')];
	const written = [
		...new Set(
			formText(form, 'written')
				.split(',')
				.map((one) => one.trim().replace(/\s+/g, ' '))
				.filter(Boolean)
		)
	];
	if (written.some((one) => one.length > INVITE_LIMITS.heavyName || hasPersonnummer(one)))
		return null;
	return {
		added: [
			...things
				.filter((one) => one.startsWith('f:') && !had.includes(one))
				.map((one) => ({ furniture_id: one.slice(2) })),
			...written.map((name) => ({ name }))
		],
		removed: had.filter((one) => !things.includes(one))
	};
}

/** What the invite shows, as the members choose it; what is not a choice is as from the start. */
export function parseInviteSettings(form: FormData, prefix = ''): InviteSettings {
	const pick = <T extends string | number>(field: string, choices: readonly T[], or: T) =>
		choices.find((one) => String(one) === formText(form, prefix + field)) ?? or;
	return {
		show_times: pick('show_times', SHOW_CHOICES, INVITE_DEFAULTS.show_times),
		show_addresses: pick('show_addresses', SHOW_CHOICES, INVITE_DEFAULTS.show_addresses),
		addresses_to: pick('addresses_to', ['coming', 'everyone'], INVITE_DEFAULTS.addresses_to),
		show_names: formText(form, `${prefix}show_names`) === 'yes',
		keep_days: pick('keep_days', KEEP_CHOICES, INVITE_DEFAULTS.keep_days),
		photos: pick('photos', ['yes', 'no'], 'yes') === 'yes'
	};
}

/**
 * The choices to save: what this page changed, over what is saved now. The page sends all of
 * them, and one left open must not show an address again that the other member has hidden.
 */
export const changedSettings = (
	picked: InviteSettings,
	was: InviteSettings,
	now: InviteSettings
): InviteSettings => ({
	...now,
	...Object.fromEntries(
		Object.entries(picked).filter(([key, value]) => value !== was[key as keyof InviteSettings])
	)
});

const showFrom: Record<InviteShowFrom, () => string> = {
	now: m.invite_show_now,
	'14': m.invite_show_14,
	'7': m.invite_show_7,
	'3': m.invite_show_3,
	'1': m.invite_show_1,
	never: m.invite_show_never
};
/** "1 vecka före", in the app's language. */
export const showLabel = (choice: InviteShowFrom) => showFrom[choice]();

type Shown = Pick<MovePartFields, 'kind' | 'day' | 'name' | 'starts_at'> &
	Pick<MovePartPlace, 'street'>;
/** What a choice is about, when a part has one. */
const has = {
	times: (part: Shown) => part.starts_at !== null,
	addresses: (part: Shown) => part.street !== null
};

/** The day a part shows something, as private.shown_from() counts it. Null: now or never. */
export function showsFrom(
	choice: InviteShowFrom,
	day: string,
	parts: readonly Pick<MovePartFields, 'kind' | 'day'>[]
): string | null {
	if (choice === 'now' || choice === 'never') return null;
	const carrying = parts
		.filter(({ kind }) => ['out', 'trip', 'in'].includes(kind))
		.map((part) => part.day);
	return addDays([day, ...carrying].sort()[0], -Number(choice));
}

/** Whether friends see some of it today, or could have. */
export const showsToday = (
	choice: InviteShowFrom,
	what: keyof typeof has,
	parts: readonly Shown[],
	today: string
) =>
	choice === 'now' ||
	parts.filter(has[what]).some(({ day }) => (showsFrom(choice, day, parts) ?? '9999') <= today);

/**
 * "från 13 januari", "visas nu", or both when a part comes long before the rest:
 * an address must never show earlier than the page says.
 */
export function showSays(
	choice: InviteShowFrom,
	what: keyof typeof has,
	parts: readonly Shown[],
	today: string,
	locale: Language
): string | null {
	const some = parts.filter(has[what]);
	const dated = (some.length > 0 ? some : parts).flatMap((part) => {
		const from = showsFrom(choice, part.day, parts);
		return from ? [{ part, from: from <= today ? '' : from }] : [];
	});
	if (dated.length === 0) return null;
	const say = (from: string) =>
		from ? m.invite_shows_from({ date: showDay(from, locale) }) : m.invite_shows_already();
	const last = dated.map(({ from }) => from).sort()[dated.length - 1];
	const early = dated.filter(({ from }) => from !== last);
	return new Intl.ListFormat(locale === 'sv' ? 'sv-SE' : 'en-GB', { type: 'unit' }).format([
		...early.map(({ part, from }) =>
			m.invite_shows_part({ part: partName(part, locale), when: say(from) })
		),
		early.length > 0
			? m.invite_shows_part({ part: m.invite_shows_rest(), when: say(last) })
			: say(last)
	]);
}

/** When friends see the address of a part with this day, for the form where it is written. */
export function addressRule(
	settings: Pick<InviteSettings, 'show_addresses' | 'addresses_to'>,
	day: string,
	others: readonly Pick<MovePartFields, 'kind' | 'day'>[],
	today: string,
	locale: Language
): string {
	const { show_addresses: choice, addresses_to: to } = settings;
	if (choice === 'never') return m.invite_address_rule_never();
	const from = isDay(day) ? showsFrom(choice, day, others) : null;
	const coming = to === 'coming';
	if (from && from > today) {
		const date = showDay(from, locale);
		return coming ? m.invite_address_rule_coming({ date }) : m.invite_address_rule({ date });
	}
	if (choice !== 'now' && !from) return '';
	return coming ? m.invite_address_rule_coming_now() : m.invite_address_rule_now();
}

/** What friends see, a line each, on the Helpers page. */
export function settingsSay(
	settings: InviteSettings,
	parts: readonly Shown[],
	today: string,
	locale: Language
): string[] {
	const when = (choice: InviteShowFrom, what: keyof typeof has) =>
		[showLabel(choice), showSays(choice, what, parts, today, locale)].filter(Boolean).join(', ');
	const to =
		settings.addresses_to === 'coming' ? m.invite_say_to_coming() : m.invite_say_to_everyone();
	const addresses = !parts.some(({ street }) => street)
		? m.invite_say_no_street()
		: settings.show_addresses === 'never'
			? showLabel('never')
			: `${when(settings.show_addresses, 'addresses')}, ${to}`;
	return [
		`${m.invite_set_times()}: ${when(settings.show_times, 'times')}`,
		`${m.invite_set_addresses()}: ${addresses}`,
		`${m.invite_say_who()}: ${settings.show_names ? m.invite_say_names() : m.invite_say_count()}`
	];
}

/** When the names and answers are deleted. */
export const keptUntil = (
	parts: readonly Pick<MovePartFields, 'day'>[],
	moveOn: string,
	keepDays: number
) =>
	addDays(
		parts.length > 0 ? parts.reduce((last, { day }) => (day > last ? day : last), '') : moveOn,
		keepDays
	);
