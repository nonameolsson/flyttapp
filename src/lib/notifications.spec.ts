import { describe, expect, it } from 'vitest';
import { groupByDay, safeNotificationPath, unreadBadge } from './notifications.ts';

describe('groupByDay', () => {
	it('groups by the day in the member’s time zone, keeping the order', () => {
		const items = [
			// 00:30 on the 20th in Stockholm, still the 19th in UTC.
			{ id: 'a', created_at: '2026-12-19T23:30:00Z' },
			{ id: 'b', created_at: '2026-12-19T12:00:00Z' },
			{ id: 'c', created_at: '2026-12-19T08:00:00Z' },
			{ id: 'd', created_at: '2026-12-17T08:00:00Z' }
		];
		const days = groupByDay(items, 'Europe/Stockholm');
		expect(days.map((day) => [day.day, day.items.map((item) => item.id)])).toEqual([
			['2026-12-20', ['a']],
			['2026-12-19', ['b', 'c']],
			['2026-12-17', ['d']]
		]);
	});

	it('returns nothing for no notifications', () => {
		expect(groupByDay([], 'Europe/Stockholm')).toEqual([]);
	});
});

describe('unreadBadge', () => {
	it('shows nothing when everything is read, and caps at 9+', () => {
		expect(unreadBadge(0)).toBeNull();
		expect(unreadBadge(3)).toBe('3');
		expect(unreadBadge(12)).toBe('9+');
	});
});

describe('safeNotificationPath', () => {
	it('keeps in-app paths and drops anything else', () => {
		expect(safeNotificationPath('/listings/abc')).toBe('/listings/abc');
		expect(safeNotificationPath('/?new=a,b')).toBe('/?new=a,b');
		expect(safeNotificationPath('https://example.com')).toBe('/');
		expect(safeNotificationPath('//example.com')).toBe('/');
		expect(safeNotificationPath('/\\example.com')).toBe('/');
	});
});
