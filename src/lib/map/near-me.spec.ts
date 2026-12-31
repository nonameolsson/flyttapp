import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { forgetNearMe, NearMe } from './near-me.svelte.ts';

/** A stand-in for the browser's geolocation, answered by hand. Made-up positions. */
function fakeGeolocation() {
	let found: PositionCallback = () => {};
	let failed: PositionErrorCallback = () => {};
	const geolocation = {
		watchPosition: vi.fn((success: PositionCallback, error: PositionErrorCallback) => {
			[found, failed] = [success, error];
			return 7;
		}),
		clearWatch: vi.fn()
	};
	return {
		geolocation,
		find: (latitude: number, accuracy = 10) =>
			found({ coords: { latitude, longitude: 14.35, accuracy } } as GeolocationPosition),
		fail: (code: number) => failed({ code, PERMISSION_DENIED: 1 } as GeolocationPositionError)
	};
}

let fake: ReturnType<typeof fakeGeolocation>;

beforeEach(() => {
	forgetNearMe();
	fake = fakeGeolocation();
	vi.stubGlobal('navigator', { geolocation: fake.geolocation });
});

afterEach(() => vi.unstubAllGlobals());

describe('NearMe', () => {
	it('asks only when the button is tapped', () => {
		const near = new NearMe();
		near.resume();
		expect(fake.geolocation.watchPosition).not.toHaveBeenCalled();
		near.toggle();
		expect(near.asking).toBe(true);
		fake.find(55.55);
		expect(near.fix).toEqual({ lat: 55.55, lng: 14.35, accuracy: 10, heading: null });
		expect(near.following).toBe(true);
		expect(near.asking).toBe(false);
	});

	it('follows again on a tap after the map was moved, and stops on the next', () => {
		const near = new NearMe();
		near.toggle();
		fake.find(55.55);
		near.unfollow();
		near.toggle();
		expect(near.following).toBe(true);
		expect(near.on).toBe(true);
		near.toggle();
		expect(near.on).toBe(false);
		expect(near.fix).toBeNull();
		expect(fake.geolocation.clearWatch).toHaveBeenCalledWith(7);
	});

	it('says when the member said no, and can be asked again', () => {
		const near = new NearMe();
		near.toggle();
		fake.fail(1);
		expect(near.problem).toBe('denied');
		expect(near.on).toBe(false);
		near.toggle();
		expect(near.problem).toBeNull();
		expect(near.on).toBe(true);
	});

	it('says when the position is still refused after a new try', () => {
		const near = new NearMe();
		near.toggle();
		fake.fail(1);
		expect(near.stillDenied).toBe(false);
		near.toggle();
		fake.fail(1);
		expect(near.stillDenied).toBe(true);
	});

	it('forgets a zoom made by hand when it follows again', () => {
		const near = new NearMe();
		near.toggle();
		fake.find(55.55);
		near.ownZoom = true;
		near.unfollow();
		near.toggle();
		expect(near.ownZoom).toBe(false);
	});

	it('says when the position could not be found', () => {
		const near = new NearMe();
		near.toggle();
		fake.fail(3);
		expect(near.problem).toBe('unavailable');
	});

	it('keeps the last position when the signal is lost', () => {
		const near = new NearMe();
		near.toggle();
		fake.find(55.55);
		fake.fail(2);
		expect(near.problem).toBeNull();
		expect(near.fix?.lat).toBe(55.55);
	});

	it('picks up on a new map without moving it, and keeps no position meanwhile', () => {
		const first = new NearMe();
		first.toggle();
		fake.find(55.55);
		first.leave();
		const second = new NearMe();
		expect(second.wanted).toBe(true);
		second.resume();
		expect(second.fix).toBeNull();
		expect(second.following).toBe(false);
		fake.find(55.56);
		expect(second.fix?.lat).toBe(55.56);
	});

	it('remembers over a reload that it was on, but never where', async () => {
		const stored = new Map<string, string>();
		vi.stubGlobal('sessionStorage', {
			getItem: (key: string) => stored.get(key) ?? null,
			setItem: (key: string, value: string) => stored.set(key, value),
			removeItem: (key: string) => stored.delete(key)
		});
		const near = new NearMe();
		near.toggle();
		fake.find(55.55);
		expect([...stored.values()]).toEqual(['1']);
		vi.resetModules();
		const reloaded = await import('./near-me.svelte.ts');
		expect(new reloaded.NearMe().wanted).toBe(true);
		reloaded.forgetNearMe();
		expect(stored.size).toBe(0);
	});

	it('stays off on a new map once turned off', () => {
		const first = new NearMe();
		first.toggle();
		first.toggle();
		const second = new NearMe();
		second.resume();
		expect(second.on).toBe(false);
	});

	it('says so without geolocation', () => {
		vi.stubGlobal('navigator', {});
		const near = new NearMe();
		near.toggle();
		expect(near.problem).toBe('unavailable');
		expect(near.on).toBe(false);
	});
});
