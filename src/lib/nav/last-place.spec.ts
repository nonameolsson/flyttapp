import { afterEach, describe, expect, it, vi } from 'vitest';
import { isRecent, LAST_PLACE_MS, lastPath, lastPlaceAt } from './last-place.ts';

const NOON = new Date(2027, 0, 1, 12).getTime();
afterEach(() => {
	vi.unstubAllGlobals();
	vi.useRealTimers();
});

describe('isRecent', () => {
	it('is for a few hours', () => {
		expect(isRecent(NOON - 60_000, NOON)).toBe(true);
		expect(isRecent(NOON - LAST_PLACE_MS - 1, NOON)).toBe(false);
		expect(isRecent(undefined, NOON)).toBe(false);
	});

	it('is not on the next day, which starts with what is due', () => {
		const midnight = new Date(2027, 0, 2, 0, 5).getTime();
		expect(isRecent(midnight - 10 * 60_000, midnight)).toBe(false);
	});
});

describe('lastPath', () => {
	const kept = (place: unknown) => {
		vi.useFakeTimers({ now: NOON });
		vi.stubGlobal('caches', { match: () => Promise.resolve(new Response(JSON.stringify(place))) });
	};

	it('is the page the member was on', async () => {
		kept({ at: NOON - 1000, path: '/listings/a?x=1' });
		expect(await lastPath()).toBe('/listings/a?x=1');
	});

	it('is nothing for the first page, an old one or an address elsewhere', async () => {
		for (const place of [
			{ at: NOON - 1000, path: '/' },
			{ at: NOON - LAST_PLACE_MS - 1, path: '/us' },
			{ at: NOON - 1000, path: '//example.com' },
			{ at: NOON - 1000, path: '/\\example.com' },
			null
		]) {
			kept(place);
			expect(await lastPath()).toBeNull();
		}
	});

	it('is nothing when the phone keeps nothing', async () => {
		vi.stubGlobal('caches', { match: () => Promise.reject(new Error('off')) });
		expect(await lastPath()).toBeNull();
	});
});

describe('lastPlaceAt', () => {
	const place = { at: NOON - 1000, path: '/us', y: 40, opener: null, tabs: {} };
	const phone = (standalone: boolean) => {
		vi.useFakeTimers({ now: NOON });
		vi.stubGlobal('navigator', { standalone });
		vi.stubGlobal('localStorage', { getItem: () => JSON.stringify(place) });
	};

	it('is the place when the app started on its page', () => {
		phone(true);
		expect(lastPlaceAt('/us')).toEqual(place);
		expect(lastPlaceAt('/ongoing?opened=today')).toBeNull();
	});

	it('is nothing in a browser tab', () => {
		phone(false);
		expect(lastPlaceAt('/us')).toBeNull();
	});
});
