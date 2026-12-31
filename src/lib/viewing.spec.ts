import { describe, expect, it } from 'vitest';
import {
	CHECK_ITEMS,
	dropKeptViewings,
	hasArrived,
	isViewingKept,
	isViewingStep,
	isViewingTime,
	itemLabel,
	keepViewing,
	keptViewingKey,
	keptViewings,
	MAX_ANSWER_CHARS,
	MAX_ITEM_CHARS,
	nothingPending,
	parseKeptViewing,
	parsePhotoItem,
	parseViewingChange,
	pendingCount,
	sameItem,
	signRows,
	viewingAt,
	viewingFindings,
	viewingItems,
	type Pending,
	type ViewingRow
} from './viewing.ts';

describe('isViewingStep', () => {
	it('takes only a step the page has, so an odd address opens the first', () => {
		expect(isViewingStep('measure')).toBe(true);
		expect(isViewingStep('photos')).toBe(false);
		expect(isViewingStep(null)).toBe(false);
	});
});

const row = (over: Partial<ViewingRow>): ViewingRow => ({
	kind: 'check',
	item: 'noise',
	done: false,
	mark: null,
	answer: null,
	updated_by: 'sam',
	updated_at: '2027-01-15T13:00:00Z',
	...over
});
const flag = { item: 'Ingår elen?', text: 'Is electricity included?', quote: 'el tillkommer' };

describe('viewingItems', () => {
	it('starts from the standard checks and the summary questions', () => {
		const items = viewingItems([], [flag], nothingPending());
		expect(items.map((i) => i.item)).toEqual([...CHECK_ITEMS, 'Ingår elen?']);
		expect(items.at(-1)).toMatchObject({
			kind: 'question',
			text: 'Is electricity included?',
			own: false,
			done: false
		});
	});

	it('shows saved rows, and what members added last', () => {
		const items = viewingItems(
			[
				row({ done: true, answer: 'Tyst' }),
				row({ item: 'Hiss?', kind: 'question' }),
				row({ item: flag.item, kind: 'question', answer: 'Nej' })
			],
			[flag],
			nothingPending()
		);
		expect(items.find((i) => i.item === 'noise')).toMatchObject({ done: true, answer: 'Tyst' });
		expect(items.find((i) => i.item === flag.item)).toMatchObject({ answer: 'Nej', own: false });
		expect(items.at(-1)).toMatchObject({ item: 'Hiss?', kind: 'question', own: true });
	});

	it('keeps an answered question when the summary no longer has it', () => {
		const items = viewingItems(
			[row({ item: flag.item, kind: 'question', answer: 'Nej' })],
			[],
			nothingPending()
		);
		expect(items.at(-1)).toMatchObject({ text: flag.item, answer: 'Nej', own: true });
	});

	it('puts unsaved changes over the saved row, one field at a time', () => {
		const pending: Pending = {
			...nothingPending(),
			items: { noise: { kind: 'check', mark: 'good' } }
		};
		const items = viewingItems([row({ answer: 'Tyst' })], [], pending);
		expect(items.find((i) => i.item === 'noise')).toMatchObject({
			mark: 'good',
			answer: 'Tyst',
			unsaved: true
		});
	});

	it('hides an item on its way out, and copes with any text as a name', () => {
		const pending = nothingPending();
		pending.items['Hiss?'] = { kind: 'check', remove: true };
		const items = viewingItems([row({ item: 'Hiss?' }), row({ item: 'constructor' })], [], pending);
		expect(items.some((i) => i.item === 'Hiss?')).toBe(false);
		expect(items.at(-1)).toMatchObject({ item: 'constructor', unsaved: false });
	});

	it('counts a check once marked, not for its note alone, and a question once ticked', () => {
		const done = (rows: ViewingRow[], pending = nothingPending()) =>
			viewingItems(rows, [], pending)
				.filter((i) => i.done)
				.map((i) => i.item);
		expect(
			done([
				row({ mark: 'poor' }),
				row({ item: 'damp', answer: 'Torrt' }),
				row({ item: 'storage' }),
				row({ item: 'Hiss?', kind: 'question', done: true }),
				row({ item: 'Katt?', kind: 'question', answer: 'Ja' })
			])
		).toEqual(['noise', 'Hiss?']);
		// A mark taken back, not saved yet.
		const pending: Pending = {
			...nothingPending(),
			items: { noise: { kind: 'check', mark: null } }
		};
		expect(done([row({ mark: 'poor' })], pending)).toEqual([]);
	});

	it('keeps what was found out for the rating: marks and answers, not bare ticks', () => {
		const rows = [
			row({ mark: 'fair' }),
			row({ item: 'storage' }),
			row({ item: 'Hiss?', kind: 'question', done: true }),
			row({ item: flag.item, kind: 'question', answer: 'Nej' })
		];
		expect(viewingFindings(rows, [flag]).map((i) => i.text)).toEqual([
			viewingItems(rows, [], nothingPending()).find((i) => i.item === 'noise')!.text,
			flag.text
		]);
	});

	it('finds an item that is already there', () => {
		const items = viewingItems([row({ item: 'Hiss?' })], [], nothingPending());
		expect(sameItem(items, ' hiss? ')?.item).toBe('Hiss?');
		expect(sameItem(items, 'Balkong')).toBeUndefined();
	});
});

describe('parseViewingChange', () => {
	it('keeps only the fields that were sent', () => {
		expect(parseViewingChange({ type: 'item', kind: 'check', item: 'noise', done: true })).toEqual({
			ok: true,
			change: { type: 'item', kind: 'check', item: 'noise', done: true }
		});
		expect(parseViewingChange({ type: 'item', kind: 'check', item: 'noise', answer: ' ' })).toEqual(
			{
				ok: true,
				change: { type: 'item', kind: 'check', item: 'noise', answer: null }
			}
		);
	});

	it('takes a mark, its removal, and the answer the member had seen', () => {
		const item = { type: 'item', kind: 'check', item: 'noise' };
		for (const mark of ['good', null])
			expect(parseViewingChange({ ...item, mark })).toEqual({
				ok: true,
				change: { ...item, mark }
			});
		expect(parseViewingChange({ ...item, answer: 'Tyst', was: ' Högt ' })).toEqual({
			ok: true,
			change: { ...item, answer: 'Tyst', was: 'Högt' }
		});
	});

	it('refuses personal identity numbers anywhere', () => {
		const refused = { ok: false, problem: 'personnummer' };
		const text = 'Ring 19900101-1234';
		expect(parseViewingChange({ type: 'note', body: text })).toEqual(refused);
		expect(parseViewingChange({ type: 'item', kind: 'question', item: text })).toEqual(refused);
		expect(
			parseViewingChange({ type: 'item', kind: 'check', item: 'noise', answer: text })
		).toEqual(refused);
	});

	it('refuses what does not fit', () => {
		for (const raw of [
			null,
			'x',
			{},
			{ type: 'item', kind: 'other', item: 'x' },
			{ type: 'item', kind: 'check', item: ' ' },
			{ type: 'item', kind: 'check', item: 'x', done: 'yes' },
			{ type: 'item', kind: 'check', item: 'x', mark: 'great' },
			{ type: 'item', kind: 'check', item: 'x', answer: 'a', was: 1 },
			{ type: 'item', kind: 'check', item: 'x', answer: 'a'.repeat(MAX_ANSWER_CHARS + 1) },
			{ type: 'note', body: ' ' },
			{ type: 'remove' }
		])
			expect(parseViewingChange(raw)).toEqual({ ok: false, problem: 'invalid' });
	});
});

function storage(entries: Record<string, string>) {
	const map = new Map(Object.entries(entries));
	return {
		get length() {
			return map.size;
		},
		key: (i: number) => [...map.keys()][i] ?? null,
		getItem: (key: string) => map.get(key) ?? null,
		removeItem: (key: string) => void map.delete(key)
	};
}

describe('changes kept on the device', () => {
	const now = Date.parse('2027-01-15T13:00:00Z');
	const pending = {
		items: {
			noise: { kind: 'check' as const, mark: 'good' as const, answer: 'Tyst', was: 'Högt' }
		},
		measures: {
			'p\nHall': { plan_url: 'p', room: 'Hall', x: 0.5, y: 0.5, width_cm: 180, width_ok: false }
		},
		rooms: ['Klädkammare'],
		notes: ['Ljust'],
		draft: 'Kök'
	};

	it('comes back as it was, for a month', () => {
		const kept = keepViewing(pending, now);
		expect(parseKeptViewing(kept, now + 1000)).toEqual(pending);
		expect(pendingCount(pending)).toBe(3);
		expect(parseKeptViewing(kept, now + 31 * 24 * 60 * 60 * 1000)).toBeNull();
	});

	it('reads what was kept before there were measurements, and drops one that is not right', () => {
		const old = JSON.stringify({ at: now, items: {}, notes: [], draft: '' });
		expect(parseKeptViewing(old, now)?.measures).toEqual({});
		const { Hall } = { Hall: { ...pending.measures['p\nHall'], width_cm: 9 } };
		const wrong = keepViewing({ ...pending, measures: { Hall } }, now);
		expect(parseKeptViewing(wrong, now)?.measures).toEqual({});
	});

	it('ignores anything else', () => {
		for (const raw of [null, '', '{', 'null', '1', '{"at":1}', `{"at":${now},"items":null}`])
			expect(parseKeptViewing(raw, now)).toBeNull();
	});

	it('finds the member’s own listings, and clears them at sign-out', () => {
		const store = storage({
			[keptViewingKey('alex', 'l1')]: keepViewing(pending, now),
			[keptViewingKey('sam', 'l2')]: keepViewing(pending, now),
			[keptViewingKey('alex', 'l3')]: keepViewing(pending, 0),
			other: 'x'
		});
		expect(keptViewings(store, 'alex', now)).toEqual(['l1']);
		dropKeptViewings(store, 'old', now);
		expect(store.length).toBe(3);
		dropKeptViewings(store, 'all', now);
		expect(store.key(0)).toBe('other');
		expect(store.length).toBe(1);
	});
});

describe('when the page is offered', () => {
	it('from an hour before to three hours after', () => {
		const at = '2027-01-15T13:00:00Z';
		const time = (clock: string) => isViewingTime(at, Date.parse(`2027-01-15T${clock}Z`));
		expect(time('11:59:00')).toBe(false);
		expect(time('12:00:00')).toBe(true);
		expect(time('16:00:00')).toBe(true);
		expect(time('16:01:00')).toBe(false);
	});

	it('within about 200 metres, with an exact enough position', () => {
		const home = { lat: 55.55, lng: 14.35 };
		const near = { lat: 55.551, lng: 14.35, accuracy: 20 };
		expect(hasArrived(near, home)).toBe(true);
		expect(hasArrived({ ...near, lat: 55.553 }, home)).toBe(false);
		expect(hasArrived({ ...near, accuracy: 3000 }, home)).toBe(false);
		expect(hasArrived(near, { lat: null, lng: null })).toBe(false);
	});
});

describe('a photo of a check', () => {
	it('is named by the standard check, or by the text a member wrote', () => {
		expect(itemLabel('damp')).not.toBe('damp');
		expect(itemLabel('Får sängen plats?')).toBe('Får sängen plats?');
		expect(itemLabel('constructor')).toBe('constructor');
	});

	it('is saved without its check when that cannot be stored', () => {
		expect(parsePhotoItem(' damp ')).toBe('damp');
		for (const raw of [null, '', '  ', 7, 'a'.repeat(MAX_ITEM_CHARS + 1), '19811218-9876'])
			expect(parsePhotoItem(raw)).toBeNull();
	});
});

describe('signRows', () => {
	const row = (over: Partial<ViewingRow>): ViewingRow => ({
		kind: 'check',
		item: 'damp',
		done: false,
		mark: null,
		answer: null,
		updated_by: 'sam',
		updated_at: '10:00',
		...over
	});

	it('knows who did the only thing there is', () => {
		expect(signRows([row({ mark: 'fair' })], null).get('damp')).toEqual({
			mark: { by: 'sam', at: '10:00' }
		});
		expect(signRows([row({ answer: 'Dry' })], null).get('damp')).toEqual({
			answer: { by: 'sam', at: '10:00' }
		});
	});

	it('does not guess who wrote the note of a check that is also marked', () => {
		expect(signRows([row({ mark: 'fair', answer: 'Dry' })], null).get('damp')).toEqual({});
	});

	it("keeps the note's name when the other one changes the mark, and tells what it was", () => {
		const first = [row({ mark: 'fair' })];
		const noted = [row({ mark: 'fair', answer: 'Dry', updated_at: '10:01' })];
		const changed = [row({ mark: 'good', answer: 'Dry', updated_by: 'alex', updated_at: '10:05' })];
		const signed = signRows(changed, noted, signRows(noted, first, signRows(first, null)));
		expect(signed.get('damp')).toEqual({
			mark: { by: 'alex', at: '10:05' },
			answer: { by: 'sam', at: '10:01' },
			before: { by: 'sam', mark: 'fair' }
		});
	});

	it('forgets a mark that is taken away', () => {
		const first = [row({ mark: 'fair' })];
		expect(
			signRows([row({ updated_by: 'alex' })], first, signRows(first, null)).get('damp')
		).toEqual({});
	});
});

describe('a check that the home has none of', () => {
	const absent: ViewingRow = {
		kind: 'check',
		item: 'parking',
		done: true,
		mark: null,
		answer: null,
		updated_by: 'sam',
		updated_at: '10:00'
	};
	const parking = (items: ReturnType<typeof viewingItems>) =>
		items.find(({ item }) => item === 'parking');

	it('is done, and is told on the home’s page', () => {
		expect(parking(viewingItems([absent], [], nothingPending()))).toMatchObject({
			done: true,
			absent: true
		});
		expect(viewingFindings([absent], []).map(({ item }) => item)).toEqual(['parking']);
	});

	it('is there after all once it is marked', () => {
		const pending = nothingPending();
		pending.items.parking = { kind: 'check', mark: 'good', done: false };
		expect(parking(viewingItems([absent], [], pending))).toMatchObject({
			mark: 'good',
			absent: false
		});
	});

	it('is not done by a note alone, which can be written the evening before', () => {
		const pending = nothingPending();
		pending.items.damp = { kind: 'check', answer: 'Look under the sink' };
		const damp = viewingItems([], [], pending).find(({ item }) => item === 'damp');
		expect(damp).toMatchObject({ done: false, absent: false });
	});
});

describe('the page without a connection', () => {
	const storage = (entries: Record<string, string>) => ({
		length: Object.keys(entries).length,
		key: (i: number) => Object.keys(entries)[i] ?? null,
		getItem: (key: string) => entries[key] ?? null,
		removeItem: () => {}
	});

	it('knows a viewing by its address', () => {
		expect(viewingAt('/listings/abc/viewing')).toBe('abc');
		expect(viewingAt('/listings/abc')).toBeNull();
	});

	it('knows whether anything of it is still on the device', () => {
		const pending = nothingPending();
		pending.items.damp = { kind: 'check', mark: 'good' };
		const kept = keepViewing(pending, 1000);
		const nothing = keepViewing(nothingPending(), 1000);
		const key = keptViewingKey('sam', 'abc');
		expect(isViewingKept(storage({ [key]: kept }), 'abc', 2000)).toBe(true);
		expect(isViewingKept(storage({ [key]: kept }), 'other', 2000)).toBe(false);
		expect(isViewingKept(storage({ [key]: nothing }), 'abc', 2000)).toBe(false);
		expect(isViewingKept(storage({ 'flyttapp:rating:sam:abc': '{}' }), 'abc', 2000)).toBe(true);
	});
});
