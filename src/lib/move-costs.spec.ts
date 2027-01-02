import { describe, expect, it } from 'vitest';
import type { MoveInCost } from '#lib/costs.ts';
import {
	balanceOf,
	costNamesNotice,
	costsOf,
	knownFriend,
	parseCostForm,
	settledWith,
	type CostForm,
	payerValue,
	rentForDays,
	sumCosts,
	type CostInput,
	type CostRow
} from './move-costs.ts';
import type { OverlapTask } from './move-plan.ts';

const ALEX = '00000000-0000-4000-8000-00000000000a';
const SAM = '00000000-0000-4000-8000-00000000000b';
const KIM = '00000000-0000-4000-8000-00000000000c';
let n = 0;
const row = (change: Partial<CostRow>): CostRow => ({
	id: `row-${++n}`,
	kind: 'custom',
	home_of: null,
	name: 'Tull',
	amount: null,
	old_rent: null,
	paid_amount: null,
	payer: null,
	payer_id: null,
	payer_helper: null,
	payer_name: null,
	repaid_at: null,
	repaid_by: null,
	settled_at: null,
	created_at: `2027-01-01T00:00:${String(n).padStart(2, '0')}Z`,
	updated_at: '2027-01-01T00:00:00Z',
	helper: null,
	...change
});
const paidBy = (id: string, paid_amount: number, change: Partial<CostRow> = {}) =>
	row({ paid_amount, payer: 'member', payer_id: id, ...change });
const byKim = (paid_amount: number, change: Partial<CostRow> = {}) =>
	row({ paid_amount, payer: 'friend', payer_helper: KIM, helper: { name: 'Kim' }, ...change });

const notice = (change: Partial<OverlapTask> = {}): OverlapTask => ({
	kind: 'notice',
	notice_months: 3,
	home_of: null,
	due_on: '2026-12-31',
	due_changed: false,
	done_at: null,
	...change
});
const AD: MoveInCost = {
	lines: [
		{ item: 'first_rent', amount: 11_000, basis: 'first_rent' },
		{ item: 'deposit', amount: 22_000, basis: 'stated', months: 2 }
	],
	total: 33_000,
	refundable: 22_000,
	incomplete: false
};
const thing = (change: Partial<CostInput['items'][number]>): CostInput['items'][number] => ({
	list: 'buy',
	price: null,
	done_at: null,
	how: null,
	sold_for: null,
	from_friends: false,
	bringer: null,
	...change
});
// Notice in December ends the lease on 31 March, and they move in on the 17th: 15 days.
const input = (change: Partial<CostInput> = {}): CostInput => ({
	moveIn: '2027-03-17',
	today: '2026-12-20',
	tasks: [notice()],
	rows: [],
	moveInCost: AD,
	items: [],
	...change
});
const lineOf = (change: Partial<CostInput>, key: string) =>
	costsOf(input(change)).lines.find((line) => line.key === key);

describe('rentForDays', () => {
	it('counts a day as its share of that month', () => {
		expect(rentForDays(9300, '2027-03-17', '2027-03-31')).toBe(4500);
		expect(rentForDays(2800, '2027-02-27', '2027-03-31')).toBe(3000);
		expect(rentForDays(9000, '2027-03-01', '2027-04-30')).toBe(18_000);
	});
});

describe('costsOf', () => {
	it('opens with what the app knows', () => {
		const { lines, deposit, returns, sold } = costsOf(input());
		expect(lines.map(({ key, amount }) => [key, amount])).toEqual([
			['first_rent', 11_000],
			['double_rent', null],
			['movers', null],
			['things', null],
			['cleaning', null]
		]);
		expect(lines[1].overlap).toEqual({ days: 15, ends: '2027-03-31' });
		expect(deposit).toMatchObject({ amount: 22_000, months: 2 });
		expect(returns.map(({ key }) => key)).toEqual(['old_deposit']);
		expect(sold).toBeNull();
	});

	it('follows the rent, the move-in day and the notice', () => {
		const rows = [row({ kind: 'double_rent', name: null, old_rent: 9300 })];
		expect(lineOf({ rows }, 'double_rent')?.amount).toBe(4500);
		expect(lineOf({ rows, moveIn: '2027-03-22' }, 'double_rent')?.amount).toBe(3000);
		// A month later: April is paid for too.
		const tasks = [notice({ due_on: '2027-01-15', due_changed: true })];
		expect(lineOf({ rows, tasks }, 'double_rent')?.amount).toBe(13_800);
	});

	it("keeps a member's own amount, and what was paid, when the plan changes", () => {
		const own = [row({ kind: 'double_rent', name: null, old_rent: 9300, amount: 4000 })];
		expect(lineOf({ rows: own, moveIn: '2027-03-22' }, 'double_rent')).toMatchObject({
			amount: 4000,
			guess: 3000,
			paid: 0
		});
		const paid = [row({ kind: 'double_rent', name: null, old_rent: 9300, paid_amount: 4500 })];
		// The lease ends before the move now, but the money is gone.
		expect(lineOf({ rows: paid, moveIn: '2027-04-10', tasks: [] }, 'double_rent')).toMatchObject({
			amount: 4500,
			paid: 4500,
			done: true
		});
	});

	it('has no double rent when the lease ends first, and one line for each old home', () => {
		expect(lineOf({ moveIn: '2027-04-01' }, 'double_rent')).toBeUndefined();
		const tasks = [notice({ home_of: ALEX }), notice({ home_of: SAM })];
		const { lines, returns } = costsOf(input({ tasks }));
		expect(
			lines.filter(({ kind }) => kind === 'double_rent').map(({ home_of }) => home_of)
		).toEqual([ALEX, SAM]);
		expect(returns).toHaveLength(2);
	});

	it('does not guess the days when the date for the keys was set by hand', () => {
		const tasks = [
			notice({ done_at: '2026-12-20T10:00:00Z' }),
			{ ...notice(), kind: 'keys' as const, due_on: '2027-04-03', due_changed: true }
		];
		expect(lineOf({ tasks }, 'double_rent')).toMatchObject({ amount: null, overlap: null });
	});

	it('takes what to buy from the list, without what a friend brings', () => {
		const items = [
			thing({ price: 800, done_at: '2027-03-01T10:00:00Z' }),
			thing({ price: 200 }),
			thing({}),
			thing({ price: 999, from_friends: true, bringer: { name: 'Kim' } })
		];
		expect(lineOf({ items }, 'things')).toMatchObject({
			amount: 1000,
			paid: 800,
			unpriced: 1,
			done: false
		});
		const rows = [row({ kind: 'things', name: null, amount: 1500 })];
		expect(lineOf({ items, rows }, 'things')).toMatchObject({
			amount: 1500,
			paid: 800,
			unpriced: 0
		});
	});

	it('says what has been sold, and how much of it has no price', () => {
		const sell = { list: 'part' as const, how: 'sell' as const };
		const items = [
			thing({ ...sell, done_at: '2027-03-01T10:00:00Z', sold_for: 700 }),
			thing({ ...sell, done_at: '2027-03-01T10:00:00Z' }),
			thing({ ...sell, price: 400 })
		];
		expect(costsOf(input({ items })).sold).toEqual({ total: 700, missing: 1 });
	});

	it('works for an ad without a rent or a word about a deposit', () => {
		const { lines, deposit } = costsOf(input({ moveInCost: null }));
		expect(lines[0].amount).toBeNull();
		expect(deposit.amount).toBeNull();
		const silent: MoveInCost = {
			...AD,
			lines: [AD.lines[0], { item: 'deposit', amount: 0, basis: 'not_stated' }]
		};
		expect(costsOf(input({ moveInCost: silent })).deposit.amount).toBeNull();
	});
});

describe('sumCosts', () => {
	it('keeps the deposits apart and says what is missing', () => {
		const rows = [row({ kind: 'movers', name: null, amount: 3000, paid_amount: 2500 })];
		const sum = sumCosts(costsOf(input({ rows })));
		expect(sum).toMatchObject({ total: 13_500, paid: 2500, back: 0, done: false });
		expect(sum.missing.map(({ key }) => key)).toEqual(['double_rent', 'things', 'cleaning']);
	});

	it('is done when each line is paid or costs nothing', () => {
		const standard = (kind: CostRow['kind'], change: Partial<CostRow>) =>
			row({ kind, name: null, ...change });
		const rows = [
			standard('first_rent', { paid_amount: 11_000 }),
			standard('double_rent', { paid_amount: 4500 }),
			standard('movers', { amount: 0 }),
			standard('things', { amount: 0 }),
			standard('cleaning', { paid_amount: 900 })
		];
		expect(sumCosts(costsOf(input({ rows })))).toMatchObject({ total: 16_400, done: true });
	});

	it('takes a deposit off only once it is back', () => {
		const expected = row({ kind: 'old_deposit', name: null, amount: 8000 });
		expect(sumCosts(costsOf(input({ rows: [expected] }))).back).toBe(0);
		expect(sumCosts(costsOf(input({ rows: [{ ...expected, paid_amount: 7500 }] }))).back).toBe(
			7500
		);
	});
});

describe('balanceOf', () => {
	const both = [ALEX, SAM];
	it('shares equally what the members have paid', () => {
		const rows = [paidBy(ALEX, 3000), paidBy(SAM, 1000), row({ paid_amount: 500, payer: 'both' })];
		expect(balanceOf(rows, both)).toMatchObject({
			between: { from: SAM, to: ALEX, amount: 1000, sum: 4000, ids: [rows[0].id, rows[1].id] },
			friends: [],
			nobody: 0
		});
	});

	it('says how many lines do not say who paid, and leaves out what is settled', () => {
		const rows = [
			paidBy(ALEX, 200),
			paidBy(SAM, 9000, { settled_at: '2027-03-20T10:00:00Z' }),
			row({ paid_amount: 300 }),
			row({ amount: 300 }),
			row({ kind: 'old_deposit', name: null, paid_amount: 8000 })
		];
		expect(balanceOf(rows, both)).toMatchObject({
			between: { from: SAM, to: ALEX, amount: 100 },
			nobody: 1
		});
	});

	it('knows when they last were even, and what opens again together', () => {
		const first = { settled_at: '2027-03-10T10:00:00Z' };
		const last = { settled_at: '2027-03-20T10:00:00Z' };
		const rows = [
			paidBy(ALEX, 100, first),
			paidBy(SAM, 200, last),
			paidBy(ALEX, 300, last),
			byKim(50, { repaid_at: '2027-03-25T10:00:00Z', settled_at: '2027-03-25T10:00:00Z' })
		];
		expect(balanceOf(rows, both).settled).toEqual({
			at: last.settled_at,
			ids: [rows[1].id, rows[2].id]
		});
		expect(rows.map((one) => settledWith(rows, one))).toEqual([0, 1, 1, 0]);
		expect(balanceOf([paidBy(ALEX, 100)], both).settled).toBeNull();
	});

	it('takes a written name for the friend in the invite, when only one has it', () => {
		const value = { p_payer: 'friend', p_payer_name: ' kim ' } as CostForm;
		const kim = { id: 'k1', name: 'Kim' };
		expect(knownFriend(value, [kim])).toMatchObject({ p_payer_helper: 'k1', p_payer_name: null });
		expect(knownFriend(value, [kim, { id: 'k2', name: 'kim' }])).toBe(value);
		expect(knownFriend(value, [])).toBe(value);
	});

	it('gives a friend all of it back, and then shares it between the members', () => {
		const rows = [byKim(240), byKim(60), row({ paid_amount: 90, payer: 'friend' })];
		const owed = balanceOf(rows, both);
		expect(owed.between).toBeNull();
		expect(owed.friends.map(({ name, amount }) => [name, amount])).toEqual([
			['Kim', 300],
			[null, 90]
		]);
		const repaid = { repaid_at: '2027-03-20T10:00:00Z', repaid_by: SAM };
		expect(balanceOf([byKim(240, repaid)], both)).toMatchObject({
			between: { from: ALEX, to: SAM, amount: 120 },
			friends: []
		});
		const halves = { repaid_at: '2027-03-20T10:00:00Z', settled_at: '2027-03-20T10:00:00Z' };
		expect(balanceOf([byKim(240, halves)], both)).toMatchObject({ between: null, friends: [] });
	});

	it('takes the same written name for the same friend', () => {
		const rows = ['Robin', ' robin '].map((payer_name) =>
			row({ paid_amount: 50, payer: 'friend', payer_name })
		);
		expect(balanceOf(rows, both).friends).toMatchObject([{ amount: 100 }]);
	});

	it('has nothing between members in a household of one', () => {
		expect(
			balanceOf([paidBy(ALEX, 300), row({ paid_amount: 10 }), byKim(50)], [ALEX])
		).toMatchObject({ between: null, nobody: 0, friends: [{ amount: 50 }] });
	});

	it('says that they are even', () => {
		expect(balanceOf([paidBy(ALEX, 300), paidBy(SAM, 300)], both).between?.amount).toBe(0);
	});
});

describe('parseCostForm', () => {
	const form = (fields: Record<string, string>) => {
		const data = new FormData();
		for (const [name, value] of Object.entries({ kind: 'movers', ...fields }))
			data.set(name, value);
		return data;
	};
	const value = (fields: Record<string, string>) => {
		const parsed = parseCostForm(form(fields));
		return parsed.ok ? parsed.value : parsed.problem;
	};

	it('reads amounts as people write them', () => {
		expect(value({ amount: '3.500 kr' })).toMatchObject({ p_amount: 3500, p_paid_amount: null });
		expect(value({ amount: '0' })).toMatchObject({ p_amount: 0 });
		expect(value({ amount: 'dyrt' })).toBe('amount');
		expect(value({ amount: '1000001' })).toBe('amount');
	});

	it("does not save the app's own amount as the member's", () => {
		expect(value({ kind: 'first_rent', amount: '11 000', guess: '11000' })).toMatchObject({
			p_amount: null
		});
		expect(value({ kind: 'first_rent', amount: '', guess: '11000' })).toMatchObject({
			p_amount: null
		});
	});

	it('keeps what was paid, also when it is what the app made it', () => {
		expect(
			value({ kind: 'first_rent', amount: '11 000', guess: '11000', paid: 'yes', payer: 'both' })
		).toMatchObject({ p_amount: null, p_paid_amount: 11_000, p_payer: 'both' });
		expect(value({ amount: '', paid: 'yes' })).toBe('paid');
	});

	it('reads who paid, and forgets it when the line is not paid', () => {
		const paid = { amount: '240', paid: 'yes' };
		expect(value({ ...paid, payer: `member:${SAM}` })).toMatchObject({
			p_payer: 'member',
			p_payer_id: SAM
		});
		expect(value({ ...paid, payer: `helper:${KIM}` })).toMatchObject({
			p_payer: 'friend',
			p_payer_helper: KIM,
			p_payer_name: null
		});
		expect(value({ ...paid, payer: 'friend', payer_name: ' Robin ' })).toMatchObject({
			p_payer: 'friend',
			p_payer_name: 'Robin'
		});
		expect(value({ ...paid, payer: 'friend', payer_name: 'R'.repeat(41) })).toBe('payer');
		expect(value({ ...paid, payer: 'member:x' })).toBe('failed');
		expect(value({ amount: '240', payer: `member:${SAM}` })).toMatchObject({ p_payer: null });
	});

	it('wants a name for a line of their own', () => {
		expect(value({ kind: 'custom', id: KIM, name: ' ', amount: '5' })).toBe('name');
		expect(value({ kind: 'custom', id: KIM, name: '19121212-1212', amount: '5' })).toBe(
			'personnummer'
		);
		expect(value({ kind: 'anything', amount: '5' })).toBe('failed');
	});
});

it('opens the form with who paid', () => {
	expect(payerValue(null)).toBe('');
	expect(payerValue(paidBy(SAM, 1))).toBe(`member:${SAM}`);
	expect(payerValue(byKim(1))).toBe(`helper:${KIM}`);
	expect(payerValue(row({ paid_amount: 1, payer: 'friend', payer_name: 'Robin' }))).toBe('friend');
});

it('warns before a name is deleted, without saying the name', () => {
	const notice = costNamesNotice({
		language: 'sv',
		listing_id: 'home',
		day: '2027-04-01',
		friends: [{ name: 'Kim', amount: 240 }]
	});
	expect(notice).toMatchObject({
		title: 'En vän ska ha pengar tillbaka',
		url: '/listings/home/move/costs'
	});
	expect(notice.body).toContain('240 kr');
	expect(notice.body).toContain('1 april 2027');
	expect(`${notice.title} ${notice.body}`).not.toContain('Kim');
});
