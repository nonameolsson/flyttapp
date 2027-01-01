import { describe, expect, it } from 'vitest';
import {
	changeOf,
	dropKeptLists,
	alreadyOn,
	groupItems,
	hasKeptLists,
	keepLists,
	keptListsKey,
	leftToBuy,
	listCounts,
	nameProblem,
	parseItemChange,
	pastedNames,
	parseKeptLists,
	shownItems,
	withoutOwn,
	soldFor,
	toldAnyway,
	webAddress,
	withoutSent,
	type MoveItem,
	type PendingItems
} from './move-lists.ts';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const thing = (n: number, fields: Partial<MoveItem> = {}): MoveItem => ({
	id: id(n),
	list: 'buy',
	name: `Sak ${n}`,
	quantity: null,
	price: null,
	sold_for: null,
	link: null,
	room: null,
	needed: null,
	how: null,
	assignee_id: null,
	note: null,
	created_at: `2027-01-01T10:00:${String(n).padStart(2, '0')}Z`,
	done_at: null,
	done_by: null,
	furniture_id: null,
	furniture: null,
	from_friends: false,
	brought_by: null,
	bringer: null,
	...fields
});
const at = '2027-01-02T10:00:00.000Z';

describe('parseItemChange', () => {
	it('takes whether friends are asked for it', () => {
		expect(parseItemChange({ id: id(1), from_friends: true })).toEqual({
			ok: true,
			change: { id: id(1), from_friends: true }
		});
		expect(parseItemChange({ id: id(1), from_friends: 'yes' }).ok).toBe(false);
	});

	it('takes a new thing, and only what was changed of an old one', () => {
		expect(parseItemChange({ id: id(1), list: 'buy', name: ' Tejp ' })).toEqual({
			ok: true,
			change: { id: id(1), list: 'buy', name: 'Tejp' }
		});
		expect(parseItemChange({ id: id(1), price: 200, room: ' ', needed: null, extra: 1 })).toEqual({
			ok: true,
			change: { id: id(1), price: 200, room: null, needed: null }
		});
		expect(parseItemChange({ id: id(1), remove: true, name: 'x' })).toEqual({
			ok: true,
			change: { id: id(1), remove: true }
		});
	});

	it('refuses what the database would', () => {
		for (const wrong of [
			null,
			{ id: 'x', name: 'Tejp' },
			{ id: id(1), list: 'buy' },
			{ id: id(1), list: 'sell', name: 'Tejp' },
			{ id: id(1), name: ' ' },
			{ id: id(1), price: -1 },
			{ id: id(1), price: 1.5 },
			{ id: id(1), quantity: 0 },
			{ id: id(1), needed: 'soon' },
			{ id: id(1), how: 'burn' },
			{ id: id(1), link: 'javascript:alert(1)' },
			{ id: id(1), assignee_id: 'me' },
			{ id: id(1), tick: { at: 'now' } }
		])
			expect(parseItemChange(wrong), JSON.stringify(wrong)).toEqual({
				ok: false,
				problem: 'invalid'
			});
		for (const field of ['name', 'room', 'note'])
			expect(parseItemChange({ id: id(1), [field]: 'Anna 900101-1234' })).toEqual({
				ok: false,
				problem: 'personnummer'
			});
	});
});

describe('texts', () => {
	it('completes a web address and refuses what is none', () => {
		expect(webAddress(' www.example.com/soffa ')).toBe('https://www.example.com/soffa');
		expect(webAddress('http://example.com')).toBe('http://example.com');
		for (const wrong of ['soffa', 'två ord.se', 'https://', 'x'.repeat(600) + '.se'])
			expect(webAddress(wrong), wrong).toBeNull();
	});

	it('needs a name', () => {
		expect(nameProblem('  ')).toBe('invalid');
		expect(nameProblem('x'.repeat(81))).toBe('invalid');
		expect(nameProblem('Duschdraperi')).toBeNull();
	});
});

describe('shownItems', () => {
	it('lays what waits over what is saved, newest first', () => {
		const pending: PendingItems = {
			[id(1)]: { tick: { at }, price: 50 },
			[id(2)]: { remove: true },
			[id(3)]: { list: 'part', name: 'Hylla', added: '2027-01-01T11:00:00Z', how: 'sell' },
			[id(4)]: { price: 10 }
		};
		const shown = shownItems([thing(1), thing(2)], pending, 'me');
		expect(shown.map((item) => item.id)).toEqual([id(3), id(1)]);
		expect(shown[0]).toMatchObject({ name: 'Hylla', how: 'sell', done_at: null });
		expect(shown[1]).toMatchObject({ price: 50, done_at: at, done_by: 'me' });
	});

	it("keeps the other member's tick when both ticked, and takes one back", () => {
		const theirs = thing(1, { done_at: '2027-01-01T12:00:00Z', done_by: 'sam' });
		expect(shownItems([theirs], { [id(1)]: { tick: { at } } }, 'me')[0].done_by).toBe('sam');
		expect(shownItems([theirs], { [id(1)]: { tick: { at: null } } }, 'me')[0]).toMatchObject({
			done_at: null,
			done_by: null
		});
	});
});

describe('withoutSent', () => {
	it('leaves only what was changed while the rest was sent', () => {
		const sent = { list: 'buy' as const, name: 'Tejp', added: at, price: 10 };
		expect(withoutSent(sent, sent)).toBeNull();
		expect(withoutSent({ ...sent, problem: undefined, of: 'Tejp' }, sent)).toBeNull();
		expect(withoutSent({ ...sent, price: 20, of: 'Tejp' }, sent)).toEqual({
			price: 20,
			of: 'Tejp'
		});
		expect(changeOf(id(1), { ...sent, of: 'x', problem: 'full' })).toEqual({
			id: id(1),
			list: 'buy',
			name: 'Tejp',
			price: 10
		});
	});
});

describe('what the lists say', () => {
	const done = { done_at: at, done_by: 'me' };

	it('groups what to buy by when it is needed, with what is done last', () => {
		const items = [
			thing(1, { needed: 'later' }),
			thing(2, done),
			thing(3, { needed: 'before' }),
			thing(4),
			thing(5, { list: 'part' })
		];
		expect(groupItems(items, 'buy').map(({ key, items }) => [key, items.length])).toEqual([
			['open', 1],
			['before', 1],
			['later', 1],
			['done', 1]
		]);
		expect(groupItems(items, 'buy', { [id(2)]: 'open' })[0].items).toHaveLength(2);
		expect(groupItems([], 'part')).toEqual([]);
	});

	it('knows a thing that is left on the list, however it is written', () => {
		const items = [thing(1, { name: 'Soffbord' }), thing(2, { name: 'Lampa', ...done })];
		expect(alreadyOn(items, 'buy', '  soffbord ')?.id).toBe(id(1));
		expect(alreadyOn(items, 'part', 'Soffbord')).toBeUndefined();
		// What is bought already can be needed again.
		expect(alreadyOn(items, 'buy', 'Lampa')).toBeUndefined();
	});

	it('reads a pasted list, one thing per line', () => {
		expect(pastedNames('- Byrå\r\n\n• Lampa\n- [ ] Stol\n2. Matta\n3 rullar tejp')).toEqual([
			'Byrå',
			'Lampa',
			'Stol',
			'Matta',
			'3 rullar tejp'
		]);
	});

	it('sums only what has a price, and counts what has none', () => {
		const items = [
			thing(1, { price: 200 }),
			thing(2),
			thing(3, { price: 900, ...done }),
			thing(4, { list: 'part', how: 'sell', price: 400, sold_for: 350, ...done }),
			thing(5, { list: 'part', how: 'sell', ...done }),
			thing(6, { list: 'part', how: 'give', ...done }),
			thing(7, { list: 'part', how: 'sell', price: 100 })
		];
		expect(leftToBuy(items)).toEqual({ total: 200, missing: 1 });
		expect(soldFor(items)).toEqual({ total: 350, missing: 1 });
		expect(listCounts(items)).toEqual({ buy: 2, part: 1, tell: 0, total: 7 });
		expect(leftToBuy([])).toBeNull();
		// A friend brings it, until it is taken off the link.
		const brought = { from_friends: true, brought_by: id(9), bringer: { name: 'Kim' } };
		expect(leftToBuy([thing(1, { price: 200, ...brought })])).toBeNull();
		expect(leftToBuy([thing(1, { price: 200, ...brought, from_friends: false })])).toEqual({
			total: 200,
			missing: 0
		});
		expect(soldFor([])).toBeNull();
	});
});

describe('who to tell', () => {
	const ada = '00000000-0000-4000-8000-0000000000a1';
	const bea = '00000000-0000-4000-8000-0000000000a2';
	const told = (name: string, assignee_id: string | null, list: 'tell' | 'buy' = 'tell') => ({
		list,
		name,
		assignee_id
	});

	it('finds the members who lack their own', () => {
		expect(withoutOwn([], 'Arbetsgivare', [ada, bea])).toEqual([ada, bea]);
		expect(withoutOwn([told('arbetsgivare ', ada)], 'Arbetsgivare', [ada, bea])).toEqual([bea]);
		expect(
			withoutOwn([told('Arbetsgivare', ada), told('Arbetsgivare', bea)], 'Arbetsgivare', [ada, bea])
		).toEqual([]);
	});

	it('takes one that is nobody’s in particular as both’s', () => {
		expect(withoutOwn([told('Arbetsgivare', null)], 'Arbetsgivare', [ada, bea])).toEqual([]);
	});

	it('looks at no other list', () => {
		expect(withoutOwn([told('Arbetsgivare', null, 'buy')], 'Arbetsgivare', [ada])).toEqual([ada]);
	});

	it('counts who is not told', () => {
		const at = '2027-01-01T10:00:00Z';
		expect(
			listCounts([
				{ list: 'tell', done_at: null },
				{ list: 'tell', done_at: at }
			])
		).toEqual({ buy: 0, part: 0, tell: 1, total: 2 });
	});
});

describe('kept on the device', () => {
	const now = Date.parse(at);
	const pending: PendingItems = { [id(1)]: { list: 'buy', name: 'Tejp' } };

	it('comes back until it is too old or does not fit', () => {
		const raw = keepLists(pending, now);
		expect(parseKeptLists(raw, now)).toEqual(pending);
		expect(parseKeptLists(raw, now + 31 * 86_400_000)).toBeNull();
		for (const wrong of [null, '{', '[]', '{"at":1}', keepLists({}, now)])
			expect(parseKeptLists(wrong, now)).toBeNull();
		expect(parseKeptLists(keepLists({ [id(1)]: { price: -5 } }, now), now)).toBeNull();
	});

	it('goes at sign-out', () => {
		const kept = new Map([
			[keptListsKey('me', 'home'), keepLists(pending, now)],
			['other', 'x']
		]);
		const storage = {
			get length() {
				return kept.size;
			},
			key: (i: number) => [...kept.keys()][i] ?? null,
			getItem: (key: string) => kept.get(key) ?? null,
			removeItem: (key: string) => void kept.delete(key)
		};
		expect(hasKeptLists(storage, 'me', 'home', now)).toBe(true);
		dropKeptLists(storage, 'old', now);
		expect(kept.size).toBe(2);
		dropKeptLists(storage, 'all', now);
		expect([...kept.keys()]).toEqual(['other']);
	});
});

describe('toldAnyway', () => {
	it('knows the authorities by their whole name, however it is written', () => {
		expect(toldAnyway(' försäkringskassan ')).toBe('authority');
		expect(toldAnyway('CSN')).toBe('authority');
		expect(toldAnyway('Skatteverket')).toBe('skatteverket');
	});

	it('guesses nothing', () => {
		for (const name of ['Arbetsgivare', 'Banken', 'Min handläggare på CSN', ''])
			expect(toldAnyway(name)).toBeNull();
	});
});
