import { describe, expect, it } from 'vitest';
import {
	joinUrl,
	missingText,
	queueSuggestions,
	type QueueLandlord
} from '#lib/queue-suggestions.ts';
import { overwriteGetLocale } from '#lib/paraglide/runtime.js';

const landlord = (id: string, more: Partial<QueueLandlord> = {}): QueueLandlord => ({
	id,
	name: id,
	municipality: 'Exempelstad',
	municipalities: [],
	website: 'https://example.se',
	has_queue: true,
	queue_url: null,
	queue_renew_months: null,
	queue_costs: false,
	...more
});
const base = {
	municipalities: ['Exempelstad'],
	queues: [],
	members: ['me', 'sam'],
	hidden: []
};
const ids = (list: { landlord: QueueLandlord }[]) => list.map((s) => s.landlord.id);

describe('queueSuggestions', () => {
	it('suggests only landlords known to have a queue, in the household’s municipalities', () => {
		const catalog = [
			landlord('yes'),
			landlord('no', { has_queue: false }),
			landlord('unknown', { has_queue: null }),
			landlord('elsewhere', { municipality: 'Annanstad' }),
			landlord('also_here', { municipality: 'Annanstad', municipalities: ['exempelstad'] })
		];
		expect(ids(queueSuggestions({ ...base, catalog }).shown)).toEqual(['also_here', 'yes']);
		expect(queueSuggestions({ ...base, catalog, municipalities: [] }).shown).toEqual([]);
	});

	it('leaves out a queue everyone is in and puts the member’s own missing ones first', () => {
		const catalog = [landlord('a'), landlord('b'), landlord('c')];
		const queue = (user_id: string, landlord_id: string) => ({ user_id, landlord_id, name: null });
		const queues = [queue('me', 'a'), queue('me', 'b'), queue('sam', 'b'), queue('sam', 'c')];
		const { shown } = queueSuggestions({ ...base, catalog, queues });
		expect(shown.map((s) => [s.landlord.id, s.missing])).toEqual([
			['c', ['me']],
			['a', ['sam']]
		]);
	});

	it('recognises a queue that was typed by name', () => {
		const catalog = [
			landlord('agency', { name: 'Bostadsförmedlingen i Exempelstad' }),
			landlord('tallbo', { name: 'Tallbo' }),
			landlord('tall', { name: 'Tall' })
		];
		const queue = (name: string) => ({ user_id: 'me', landlord_id: null, name });
		const queues = [queue('bostadsformedlingen'), queue('Tallbo kö'), queue('!')];
		const { shown } = queueSuggestions({ ...base, members: ['me'], catalog, queues });
		expect(ids(shown)).toEqual(['tall']);
	});

	it('keeps hidden ones apart, so they can be shown again', () => {
		const catalog = [landlord('a'), landlord('b')];
		const result = queueSuggestions({ ...base, catalog, hidden: ['b', 'gone'] });
		expect(ids(result.shown)).toEqual(['a']);
		expect(ids(result.hidden)).toEqual(['b']);
	});
});

describe('missingText', () => {
	const members = [
		{ id: 'me', name: 'Alex' },
		{ id: 'sam', name: 'Sam' }
	];
	it('says who is not in the queue, only when someone is', () => {
		overwriteGetLocale(() => 'sv');
		expect(missingText(['me'], 'me', members)).toBe('Du står inte i kön.');
		expect(missingText(['me', 'sam'], 'me', members)).toBeNull();
		expect(missingText(['me'], 'me', members.slice(0, 1))).toBeNull();
		expect(missingText(['sam'], 'me', members)).toBe('Sam står inte i kön.');
	});
});

it('links to the page to join, else the website', () => {
	expect(joinUrl(landlord('a', { queue_url: 'https://example.se/ko' }))).toBe(
		'https://example.se/ko'
	);
	expect(joinUrl(landlord('a'))).toBe('https://example.se');
});
