import type { Notice } from '#lib/alerts.ts';
import type { MoveInCost } from '#lib/costs.ts';
import { hasPersonnummer } from '#lib/finance/finance.ts';
import { formText } from '#lib/form.ts';
import { broughtItem, type MoveItem } from '#lib/move-lists.ts';
import { addDays, leaseOverlaps, type OverlapTask } from '#lib/move-plan.ts';
import { m } from '#lib/paraglide/messages.js';
import { daysBetween, formatQueueDate } from '#lib/queues.ts';
import type { Database, MoveCostKind, PendingCostNames } from '#lib/supabase/database.types.ts';
import { isBlank, wholeNumber } from '#lib/typed-number.ts';

/**
 * What a move costs, as one running total (issue #425, spec 7.19). What the app
 * already knows is worked out here each time and never copied; a row in the
 * database is only what a member has said about a line. Pure, so the page and
 * the line on Flytten say the same.
 */

export type CostRow = Omit<
	Database['public']['Tables']['move_cost']['Row'],
	'plan_id' | 'household_id'
> & {
	/** The friend from the invite who paid, while the name is kept. */
	helper: { name: string } | null;
};

export const MAX_COST = 1_000_000;
export const MAX_COST_NAME = 80;
export const MAX_PAYER_NAME = 40;

/** The lines every move has, in the order they are shown; the members' own come after. */
const STANDARD = ['first_rent', 'double_rent', 'movers', 'things', 'cleaning'] as const;

/** One line as the page shows it. */
export type CostLine = {
	key: string;
	kind: MoveCostKind;
	home_of: string | null;
	row: CostRow | null;
	/** What the app makes of it, without what a member has written; null when it does not know. */
	guess: number | null;
	/** What counts: what was paid, else what a member wrote, else the guess. */
	amount: number | null;
	/** How much of it is paid. */
	paid: number;
	/** Nothing of it is left to pay. */
	done: boolean;
	/** Things on the list that have no price, so the line is only the least it can be. */
	unpriced: number;
	/** For double rent: the days both homes are paid for, and the lease's last; null when a date was set by hand. */
	overlap: { days: number; ends: string } | null;
	/** How the app knows the amount, for the deposit. */
	months?: number;
};

export type CostInput = {
	moveIn: string;
	today: string;
	tasks: readonly OverlapTask[];
	rows: readonly CostRow[];
	/** The first rent and the deposit, from the home's ad. */
	moveInCost: MoveInCost | null;
	items: readonly Pick<
		MoveItem,
		'list' | 'price' | 'done_at' | 'how' | 'sold_for' | 'from_friends' | 'bringer'
	>[];
};

export type Costs = {
	/** What the move costs. */
	lines: CostLine[];
	/** Paid for the new home, and normally paid back. */
	deposit: CostLine;
	/** The deposits for the old homes; `paid` is what has come back. */
	returns: CostLine[];
	/** What has been sold, from the shared list; `missing` has no price written. */
	sold: { total: number; missing: number } | null;
};

/**
 * The old home's rent for the days both homes are paid for, month by month: a
 * day in February costs more than one in March.
 */
export function rentForDays(monthly: number, from: string, ends: string): number {
	let sum = 0;
	for (let day = from; day <= ends;) {
		const [year, month] = day.split('-').map(Number);
		const length = new Date(Date.UTC(year, month, 0)).getUTCDate();
		const last = `${day.slice(0, 7)}-${String(length).padStart(2, '0')}`;
		const until = last < ends ? last : ends;
		sum += (monthly * (daysBetween(day, until) + 1)) / length;
		day = addDays(until, 1);
	}
	return Math.round(sum);
}

const keyOf = (kind: MoveCostKind, home: string | null) => (home ? `${kind}-${home}` : kind);

/** The move's lines: what the app knows with what the members have said laid over it. */
export function costsOf({ moveIn, today, tasks, rows, moveInCost, items }: CostInput): Costs {
	const rowOf = (kind: MoveCostKind, home: string | null = null) =>
		rows.find((row) => row.kind === kind && row.home_of === home) ?? null;

	function line(
		kind: MoveCostKind,
		guess: number | null,
		{
			home = null,
			row = rowOf(kind, home),
			paid = 0,
			unpriced = 0,
			overlap = null,
			months
		}: {
			home?: string | null;
			row?: CostRow | null;
			paid?: number;
			unpriced?: number;
			overlap?: CostLine['overlap'];
			months?: number;
		} = {}
	): CostLine {
		const settled = row?.paid_amount ?? null;
		const own = row?.amount ?? null;
		const amount = settled ?? own ?? guess;
		return {
			key: row && kind === 'custom' ? row.id : keyOf(kind, home),
			kind,
			home_of: home,
			row,
			guess,
			amount,
			paid: settled ?? Math.min(paid, amount ?? paid),
			done:
				settled !== null ||
				amount === 0 ||
				(paid > 0 && own === null && paid === guess && unpriced === 0),
			unpriced: settled === null && own === null ? unpriced : 0,
			overlap,
			...(months ? { months } : {})
		};
	}

	const overlaps = leaseOverlaps(tasks, moveIn, today);
	const homes = new Set([
		...overlaps.filter(({ days }) => days !== 0).map(({ home_of }) => home_of),
		...rows
			.filter((row) => row.kind === 'double_rent' && (row.amount ?? row.paid_amount) !== null)
			.map(({ home_of }) => home_of)
	]);
	const buy = items.filter((item) => item.list === 'buy' && !broughtItem(item as MoveItem));
	const sumUp = (some: typeof buy) => some.reduce((sum, { price }) => sum + (price ?? 0), 0);
	const priced = buy.filter(({ price }) => price !== null);

	const lines = STANDARD.flatMap((kind): CostLine[] => {
		if (kind === 'first_rent')
			return [line(kind, moveInCost?.lines.find(({ item }) => item === kind)?.amount ?? null)];
		if (kind === 'double_rent')
			return [...homes].map((home) => {
				const found = overlaps.find(({ home_of }) => home_of === home);
				const overlap = found?.days && found.ends ? { days: found.days, ends: found.ends } : null;
				const rent = rowOf(kind, home)?.old_rent ?? null;
				return line(
					kind,
					overlap && rent !== null ? rentForDays(rent, moveIn, overlap.ends) : null,
					{
						home,
						overlap
					}
				);
			});
		if (kind === 'things')
			return [
				line(kind, priced.length > 0 ? sumUp(buy) : null, {
					paid: sumUp(buy.filter(({ done_at }) => done_at)),
					unpriced: buy.length - priced.length
				})
			];
		return [line(kind, null)];
	});
	const own = rows
		.filter(({ kind }) => kind === 'custom')
		.sort((a, b) => a.created_at.localeCompare(b.created_at))
		.map((row) => line('custom', null, { row }));

	const stated = moveInCost?.lines.find(({ item }) => item === 'deposit');
	const rented = new Set([
		...tasks.filter(({ kind }) => kind === 'notice').map(({ home_of }) => home_of),
		...rows.filter(({ kind }) => kind === 'old_deposit').map(({ home_of }) => home_of)
	]);
	const sold = items.filter((item) => item.list === 'part' && item.how === 'sell' && item.done_at);
	return {
		lines: [...lines, ...own],
		deposit: line('deposit', stated && stated.basis !== 'not_stated' ? stated.amount : null, {
			months: stated?.months
		}),
		returns: [...rented].map((home) => line('old_deposit', null, { home })),
		sold:
			sold.length > 0
				? {
						total: sold.reduce((sum, item) => sum + (item.sold_for ?? 0), 0),
						missing: sold.filter((item) => item.sold_for === null).length
					}
				: null
	};
}

export type CostSum = {
	/** Every line that has an amount; the deposits are not among them. */
	total: number;
	paid: number;
	/** The lines nobody has an amount for, and the list when things on it have no price. */
	missing: CostLine[];
	/** What has come back: old deposits and what was sold. */
	back: number;
	/** Nothing is missing and everything is paid. */
	done: boolean;
};

export function sumCosts({ lines, returns, sold }: Costs): CostSum {
	const add = (numbers: number[]) => numbers.reduce((sum, n) => sum + n, 0);
	const missing = lines.filter((line) => line.amount === null || line.unpriced > 0);
	return {
		total: add(lines.map(({ amount }) => amount ?? 0)),
		paid: add(lines.map(({ paid }) => paid)),
		missing,
		back: add(returns.map(({ paid }) => paid)) + (sold?.total ?? 0),
		done: missing.length === 0 && lines.every(({ done }) => done)
	};
}

/** The sum as the plan says it in one line. */
export type CostsInShort = { total: number; least: boolean; done: boolean };
export function inShort(input: CostInput): CostsInShort {
	const { total, missing, done } = sumCosts(costsOf(input));
	return { total, done, least: missing.length > 0 };
}

// ---------------------------------------------------------------------------
// Who owes whom
// ---------------------------------------------------------------------------

/** Lines that are settled together: `sum` is what they came to, which the database checks. */
type Debt = { ids: string[]; sum: number };
export type Balance = {
	/** What one member owes the other; `amount` 0 when it evens out. Null when there is nothing between them. */
	between: (Debt & { from: string; to: string; amount: number }) | null;
	/** Friends who have paid for something and not got it back. */
	friends: (Debt & { key: string; name: string | null; amount: number })[];
	/** Paid lines that do not say who paid, so that the sum above may lack something. */
	nobody: number;
	/** When the members last were even, and the lines it was about. */
	settled: { at: string; ids: string[] } | null;
};

const plain = (name: string) => name.trim().replace(/\s+/g, ' ').toLowerCase();
/** The friend's name, or null once it has been deleted. */
export const friendName = (row: Pick<CostRow, 'helper' | 'payer_name'>): string | null =>
	(row.helper?.name ?? row.payer_name)?.trim() || null;

/** The other lines that open again when this one does: all that was settled, or paid back, with it. */
export const settledWith = (rows: readonly CostRow[], row: CostRow): number =>
	rows.filter(
		(one) =>
			one.id !== row.id &&
			((row.settled_at !== null && one.settled_at === row.settled_at) ||
				(row.repaid_at !== null && one.repaid_at === row.repaid_at))
	).length;

/**
 * A friend written by name who is in the invite: the same person, so that what they
 * have paid becomes one sum. Left as written when two friends have that name.
 */
export function knownFriend(
	value: CostForm,
	friends: readonly { id: string; name: string }[]
): CostForm {
	if (!value.p_payer_name) return value;
	const name = plain(value.p_payer_name);
	const same = friends.filter((friend) => plain(friend.name) === name);
	return same.length === 1 ? { ...value, p_payer_helper: same[0].id, p_payer_name: null } : value;
}

/** Everything is shared equally between the two members; `members` is who lives in the household. */
export function balanceOf(rows: readonly CostRow[], members: readonly string[]): Balance {
	const paid = rows.filter((row) => row.paid_amount && row.kind !== 'old_deposit');
	const friends = new Map<string, Balance['friends'][number]>();
	const between: Debt = { ids: [], sum: 0 };
	const by = new Map(members.map((id) => [id, 0]));

	for (const row of paid) {
		const amount = row.paid_amount!;
		if (row.payer === 'friend' && !row.repaid_at) {
			const name = friendName(row);
			const key = row.payer_helper ?? (name ? `name-${plain(name)}` : 'friend');
			const debt = friends.get(key) ?? { key, name, amount: 0, ids: [], sum: 0 };
			friends.set(key, {
				...debt,
				amount: debt.amount + amount,
				sum: debt.sum + amount,
				ids: [...debt.ids, row.id]
			});
			continue;
		}
		const payer = row.payer === 'member' ? row.payer_id : row.repaid_by;
		if (row.settled_at || members.length !== 2 || !payer || !by.has(payer)) continue;
		by.set(payer, by.get(payer)! + amount);
		between.ids.push(row.id);
		between.sum += amount;
	}
	const [a, b] = members;
	const more = (by.get(a) ?? 0) - (by.get(b) ?? 0);
	// Half each to a friend leaves nothing between them, so that was never a settling.
	const even = rows.filter((row) => row.settled_at && (row.payer === 'member' || row.repaid_by));
	const last = even
		.map((row) => row.settled_at!)
		.sort()
		.at(-1);
	return {
		between:
			between.ids.length > 0
				? {
						...between,
						from: more > 0 ? b : a,
						to: more > 0 ? a : b,
						amount: Math.round(Math.abs(more) / 2)
					}
				: null,
		friends: [...friends.values()],
		nobody: members.length === 2 ? paid.filter(({ payer }) => payer === null).length : 0,
		settled:
			last && members.length === 2
				? { at: last, ids: even.filter((row) => row.settled_at === last).map(({ id }) => id) }
				: null
	};
}

// ---------------------------------------------------------------------------
// The form of a line
// ---------------------------------------------------------------------------

export type CostProblem =
	/** Not an amount, or a paid line without one. */
	'amount' | 'paid' | 'rent' | 'name' | 'payer' | 'personnummer' | 'changed' | 'full' | 'failed';

export type CostForm = Omit<
	Database['public']['Functions']['save_move_cost']['Args'],
	'p_listing_id'
>;

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const KINDS: readonly string[] = [...STANDARD, 'deposit', 'custom', 'old_deposit'];

/** An amount as typed: undefined when it is none, null when the field is empty. */
function amountIn(form: FormData, field: string): number | null | undefined {
	const raw = formText(form, field);
	if (isBlank(raw)) return null;
	const value = wholeNumber(raw, 'money');
	return value === null || value > MAX_COST ? undefined : value;
}

/**
 * Reads a line's form. An amount that is the app's own, or none, is not saved as
 * the member's: the line goes on following what the app knows. Once paid it is
 * kept as it was.
 */
export function parseCostForm(
	form: FormData
): { ok: true; value: CostForm } | { ok: false; problem: CostProblem } {
	const no = (problem: CostProblem) => ({ ok: false as const, problem });
	const kind = formText(form, 'kind');
	const id = formText(form, 'id') || null;
	const home = formText(form, 'home_of') || null;
	if (!KINDS.includes(kind) || (id && !UUID.test(id)) || (home && !UUID.test(home)))
		return no('failed');

	const name = kind === 'custom' ? formText(form, 'name').replace(/\s+/g, ' ') : null;
	if (name !== null && (!name || name.length > MAX_COST_NAME)) return no('name');
	if (name && hasPersonnummer(name)) return no('personnummer');
	const rent = kind === 'double_rent' ? amountIn(form, 'old_rent') : null;
	if (rent === undefined) return no('rent');
	const typed = amountIn(form, 'amount');
	if (typed === undefined) return no('amount');
	const guess = amountIn(form, 'guess') ?? null;
	const isPaid = formText(form, 'paid') === 'yes';
	const paid = isPaid ? (typed ?? guess) : null;
	if (isPaid && paid === null) return no('paid');

	const who = isPaid && kind !== 'old_deposit' ? formText(form, 'payer') : '';
	const [payer, which = null] = who.split(':');
	if (!['', 'both', 'member', 'helper', 'friend'].includes(payer)) return no('failed');
	if ((payer === 'member' || payer === 'helper') && !UUID.test(which ?? '')) return no('failed');
	const friend = payer === 'friend' ? formText(form, 'payer_name').replace(/\s+/g, ' ') : null;
	// Without a name it is "a friend", as it is when the name has been deleted.
	if (friend && friend.length > MAX_PAYER_NAME) return no('payer');
	if (friend && hasPersonnummer(friend)) return no('personnummer');

	return {
		ok: true,
		value: {
			p_kind: kind as MoveCostKind,
			p_id: id,
			p_home_of: home,
			p_name: name,
			p_amount: typed === guess ? null : typed,
			p_old_rent: rent,
			p_paid_amount: paid,
			p_payer: payer === '' ? null : payer === 'helper' ? 'friend' : (payer as 'both'),
			p_payer_id: payer === 'member' ? which : null,
			p_payer_helper: payer === 'helper' ? which : null,
			p_payer_name: friend || null,
			p_seen: formText(form, 'seen') || null
		}
	};
}

/** What the form's choice of who paid says now. */
export function payerValue(row: CostRow | null): string {
	if (!row?.payer) return '';
	if (row.payer === 'both') return 'both';
	if (row.payer === 'member') return row.payer_id ? `member:${row.payer_id}` : '';
	return row.payer_helper ? `helper:${row.payer_helper}` : 'friend';
}

// ---------------------------------------------------------------------------
// Words
// ---------------------------------------------------------------------------

/** A few days before the names of friends who are owed money are deleted. */
export function costNamesNotice({
	language,
	listing_id,
	day,
	friends
}: Pick<PendingCostNames, 'language' | 'listing_id' | 'day' | 'friends'>): Notice {
	const options = { locale: language };
	const locale = language === 'sv' ? 'sv-SE' : 'en-GB';
	const count = friends.length;
	const amount = new Intl.NumberFormat(locale).format(
		friends.reduce((sum, friend) => sum + friend.amount, 0)
	);
	// No names: the notice is kept longer than they are.
	return {
		title:
			count === 1 ? m.cost_notice_title_one({}, options) : m.cost_notice_title({ count }, options),
		body: m.cost_notice_body({ amount, date: formatQueueDate(day, language) }, options),
		url: `/listings/${listing_id}/move/costs`,
		tag: `move-costs-${listing_id}`,
		kind: 'helper_answer',
		listingId: null
	};
}
