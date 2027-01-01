import { describe, expect, it } from 'vitest';
import { dropQueueVisits, keepVisits, readVisits } from './queue-visits.ts';

function storage() {
	const kept = new Map<string, string>();
	return {
		getItem: (key: string) => kept.get(key) ?? null,
		setItem: (key: string, value: string) => void kept.set(key, value),
		removeItem: (key: string) => void kept.delete(key)
	};
}

describe('queue visits', () => {
	it('are remembered for the day', () => {
		const store = storage();
		keepVisits(store, '2027-01-01', ['a', 'queue:1']);
		expect(readVisits(store, '2027-01-01')).toEqual(['a', 'queue:1']);
		expect(readVisits(store, '2027-01-02')).toEqual([]);
		dropQueueVisits(store);
		expect(readVisits(store, '2027-01-01')).toEqual([]);
	});

	it('survive nonsense and a storage that says no', () => {
		expect(readVisits({ getItem: () => '{' }, '2027-01-01')).toEqual([]);
		const full = {
			setItem: () => {
				throw new Error('full');
			}
		};
		expect(() => keepVisits(full, '2027-01-01', ['a'])).not.toThrow();
	});
});
