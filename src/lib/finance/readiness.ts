import { formText } from '#lib/form.ts';
import type {
	ApplicationCheckRow,
	ApplicationItem,
	FinanceFields
} from '#lib/supabase/database.types.ts';
import { hasPersonnummer, housingReference, WITH_EMPLOYER } from './finance.ts';

/**
 * "Ready to apply" (spec 7.5): which documents each member has ready for a
 * landlord. The app never stores the documents (spec 10), only whether they
 * are ready, since when and a short note. Pure, so it is easy to test.
 */

/**
 * The checklist in the order it is shown. `references` is the housing
 * reference; the database still knows `previous_landlord`, which became part
 * of it.
 */
export const APPLICATION_ITEMS = [
	'employment_certificate',
	'income_proof',
	'references',
	'id',
	'credit_check'
] as const satisfies readonly ApplicationItem[];

/** Shown and tickable, but not counted: landlords run their own credit check. */
export const OPTIONAL_ITEMS: readonly ApplicationItem[] = ['credit_check'];

/** Shown when the contract is signed and never sent before, so it is no part of being ready to apply. */
const AT_CONTRACT: readonly ApplicationItem[] = ['id'];

/** 🟡 Default: the months after which a document is stale; the others have no date that matters. */
export const STALE_MONTHS: Partial<Record<ApplicationItem, number>> = {
	// Some landlords want a certificate that is at most a month old.
	employment_certificate: 1,
	income_proof: 3
};

/** Room for the two notes that became one on the housing reference. */
export const CHECK_NOTE_MAX = 700;

export type ItemState = 'ready' | 'stale' | 'missing' | 'not_needed';

export type ReadinessItem = {
	item: ApplicationItem;
	state: ItemState;
	optional: boolean;
	/** For the signing of the contract: shown, but not counted. */
	atContract: boolean;
	/** Ready because the finance profile has the reference, not because it was ticked. */
	derived: boolean;
	check: ApplicationCheckRow | null;
};

export type MemberReadiness = {
	userId: string;
	items: ReadinessItem[];
	/** Counted items that are ready (stale ones are not). */
	done: number;
	/** Counted items: needed to apply and not optional. */
	total: number;
};

export type Readiness = { members: MemberReadiness[]; done: number; total: number };

type Profile = FinanceFields & { user_id: string };

/** The date `months` before `today` (YYYY-MM-DD); a short month ends on its last day. */
function monthsBefore(today: string, months: number): string {
	const [year, month, day] = today.split('-').map(Number);
	const target = new Date(Date.UTC(year, month - 1 - months, 1));
	const last = new Date(
		Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)
	).getUTCDate();
	target.setUTCDate(Math.min(day, last));
	return target.toISOString().slice(0, 10);
}

/**
 * Whether a member needs the item at all, from their finance profile. What the
 * profile does not say yet counts as needed: the app never says that a paper
 * is not needed because it does not know.
 */
function needed(item: ApplicationItem, profile: FinanceFields | undefined): boolean {
	const employed = Boolean(
		profile?.employer ||
		(profile?.employment_type && WITH_EMPLOYER.includes(profile.employment_type))
	);
	if (item === 'employment_certificate') return employed || !profile?.employment_type;
	if (item === 'income_proof') return employed || profile?.monthly_income !== 0;
	return true;
}

function itemState(
	item: ApplicationItem,
	check: ApplicationCheckRow | null,
	profile: FinanceFields | undefined,
	today: string
): { state: ItemState; derived: boolean } {
	if (check?.ready) {
		const months = STALE_MONTHS[item];
		const stale =
			months !== undefined &&
			check.ready_on !== null &&
			check.ready_on < monthsBefore(today, months);
		return { state: stale ? 'stale' : 'ready', derived: false };
	}
	if (
		item === 'references' &&
		housingReference(profile?.current_housing, profile?.reference_info)
	) {
		return { state: 'ready', derived: true };
	}
	if (!needed(item, profile)) return { state: 'not_needed', derived: false };
	return { state: 'missing', derived: false };
}

/**
 * Each member's checklist and the household's total ("6 av 8 klart").
 * `today` is a date (YYYY-MM-DD) in the household's time zone.
 */
export function applicationReadiness(
	memberIds: readonly string[],
	profiles: readonly Profile[],
	checks: readonly ApplicationCheckRow[],
	today: string = new Date().toISOString().slice(0, 10)
): Readiness {
	const members = memberIds.map((userId): MemberReadiness => {
		const profile = profiles.find((row) => row.user_id === userId);
		const items = APPLICATION_ITEMS.map((item): ReadinessItem => {
			const check = checks.find((row) => row.user_id === userId && row.item === item) ?? null;
			const optional = OPTIONAL_ITEMS.includes(item);
			return {
				item,
				optional,
				atContract: AT_CONTRACT.includes(item),
				check,
				...itemState(item, check, profile, today)
			};
		});
		const counted = items.filter(
			(entry) => !entry.optional && !entry.atContract && entry.state !== 'not_needed'
		);
		return {
			userId,
			items,
			done: counted.filter((entry) => entry.state === 'ready').length,
			total: counted.length
		};
	});
	return {
		members,
		done: members.reduce((sum, member) => sum + member.done, 0),
		total: members.reduce((sum, member) => sum + member.total, 0)
	};
}

/** A counted paper a member lacks, or has one that is too old. */
export type PaperToFix = {
	userId: string;
	item: ApplicationItem;
	state: Extract<ItemState, 'missing' | 'stale'>;
};

/** What to get before applying (spec 7.2), paper by paper in the checklist's order. */
export function papersToFix({ members }: Readiness): PaperToFix[] {
	return APPLICATION_ITEMS.flatMap((item) =>
		members.flatMap(({ userId, items }) => {
			const entry = items.find((one) => one.item === item);
			if (!entry || entry.optional || entry.atContract) return [];
			const { state } = entry;
			return state === 'missing' || state === 'stale' ? [{ userId, item, state }] : [];
		})
	);
}

/** What is left of the household's papers, for the row on Vi: never what a paper says. */
export type PapersLeft = {
	done: number;
	total: number;
	/** Ready once, but older than landlords accept. */
	stale: number;
	/** Per member, only those with something left. */
	left: { userId: string; count: number }[];
};

export function papersLeft(readiness: Readiness): PapersLeft {
	const { members, done, total } = readiness;
	return {
		done,
		total,
		stale: papersToFix(readiness).filter(({ state }) => state === 'stale').length,
		left: members
			.map((member) => ({ userId: member.userId, count: member.total - member.done }))
			.filter(({ count }) => count > 0)
	};
}

export type ParsedCheck =
	| {
			ok: true;
			value: {
				user_id: string;
				item: ApplicationItem;
				ready: boolean;
				ready_on: string | null;
				note: string | null;
			};
	  }
	| { ok: false; problem: 'invalid' | 'date' | 'too_long' | 'personnummer' };

function isDate(raw: string): boolean {
	return /^\d{4}-\d{2}-\d{2}$/.test(raw) && !Number.isNaN(Date.parse(`${raw}T00:00:00Z`));
}

/** Reads one checklist row's form: member, item, ready, date and note. */
export function parseCheckForm(form: FormData): ParsedCheck {
	const user_id = formText(form, 'member');
	const item = formText(form, 'item') as ApplicationItem;
	if (!user_id || !(APPLICATION_ITEMS as readonly ApplicationItem[]).includes(item)) {
		return { ok: false, problem: 'invalid' };
	}

	const rawDate = formText(form, 'ready_on');
	if (rawDate !== '' && !isDate(rawDate)) return { ok: false, problem: 'date' };

	const note = formText(form, 'note');
	if (note.length > CHECK_NOTE_MAX) return { ok: false, problem: 'too_long' };
	if (hasPersonnummer(note)) return { ok: false, problem: 'personnummer' };

	return {
		ok: true,
		value: {
			user_id,
			item,
			ready: form.get('ready') === 'on',
			ready_on: rawDate === '' ? null : rawDate,
			note: note === '' ? null : note
		}
	};
}
