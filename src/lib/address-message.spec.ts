import { describe, expect, it } from 'vitest';
import {
	addressMessageKey,
	dropAddressMessages,
	keepAddressMessage,
	parseAddressMessage
} from './address-message.ts';

const start = { sv: 'Hej! Storgatan 1', en: 'Hi! Storgatan 1' };
const DAY = 24 * 60 * 60 * 1000;

describe('the message with the new address', () => {
	it('keeps only what was changed', () => {
		expect(keepAddressMessage(start, start, 'Storgatan 1', 1)).toBeNull();
		expect(keepAddressMessage({ ...start, sv: ' ' }, start, 'Storgatan 1', 1)).toBeNull();
		const kept = keepAddressMessage(
			{ ...start, sv: 'Hej! Storgatan 1, 123 45 Byen' },
			start,
			'Storgatan 1',
			1
		);
		expect(parseAddressMessage(kept, 'Storgatan 1', 2)).toEqual({
			sv: 'Hej! Storgatan 1, 123 45 Byen'
		});
	});

	it('follows the address when the other member has changed it', () => {
		const kept = keepAddressMessage(
			{ ...start, sv: 'Nu bor vi på Storgatan 1!' },
			start,
			'Storgatan 1',
			1
		);
		expect(parseAddressMessage(kept, 'Storgatan 1 $& B', 2)).toEqual({
			sv: 'Nu bor vi på Storgatan 1 $& B!'
		});
	});

	it('reads nothing old, broken or missing', () => {
		const kept = keepAddressMessage({ ...start, en: 'Hi!' }, start, 'Storgatan 1', 0);
		expect(parseAddressMessage(kept, 'Storgatan 1', 89 * DAY)).toEqual({ en: 'Hi!' });
		expect(parseAddressMessage(kept, 'Storgatan 1', 90 * DAY)).toBeNull();
		for (const raw of [null, '{', '[]', '{"at":"x"}'])
			expect(parseAddressMessage(raw, 'Storgatan 1', 0)).toBeNull();
	});

	it('is removed when it is old, and always at sign-out', () => {
		const held = new Map([
			[
				addressMessageKey('a', 'old'),
				keepAddressMessage({ ...start, sv: 'x' }, start, 'Storgatan 1', 0)!
			],
			[
				addressMessageKey('a', 'new'),
				keepAddressMessage({ ...start, sv: 'x' }, start, 'Storgatan 1', 90 * DAY)!
			],
			['other', '1']
		]);
		const storage = {
			get length() {
				return held.size;
			},
			key: (at: number) => [...held.keys()][at] ?? null,
			getItem: (key: string) => held.get(key) ?? null,
			removeItem: (key: string) => void held.delete(key)
		};
		dropAddressMessages(storage, 'old', 91 * DAY);
		expect([...held.keys()]).toEqual([addressMessageKey('a', 'new'), 'other']);
		dropAddressMessages(storage, 'all', 91 * DAY);
		expect([...held.keys()]).toEqual(['other']);
	});
});
