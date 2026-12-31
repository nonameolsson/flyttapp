import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WhatsNew } from './seen.svelte.ts';

const KEY = 'flyttapp:changelog-seen';
const anchors = ['d', 'c', 'b', 'a'];

let kept: Map<string, string>;
/** What the account is asked to save, in order. */
let saved: string[];
let online: boolean;

beforeEach(() => {
	kept = new Map();
	saved = [];
	online = true;
	vi.stubGlobal('localStorage', {
		getItem: (key: string) => kept.get(key) ?? null,
		setItem: (key: string, value: string) => kept.set(key, value),
		removeItem: (key: string) => kept.delete(key)
	});
	vi.stubGlobal('fetch', (_: string, init?: RequestInit) => {
		if (!online) return Promise.reject(new TypeError('offline'));
		if (!init) return Promise.resolve(Response.json({ anchors, seen: 'd' }));
		saved.push((JSON.parse(init.body as string) as { anchor: string }).anchor);
		return Promise.resolve(new Response(null, { status: 204 }));
	});
});
afterEach(() => vi.unstubAllGlobals());

const settled = () => new Promise((done) => setTimeout(done));

describe('WhatsNew', () => {
	it('counts what the account has not seen, and saves nothing', () => {
		const news = new WhatsNew();
		news.follow(anchors, 'b');
		expect(news.count).toBe(2);
		expect(saved).toEqual([]);
	});

	it('marks nothing for a new member, who starts from the newest entry', () => {
		const news = new WhatsNew();
		news.follow(anchors, null);
		expect(news.count).toBe(0);
		expect(saved).toEqual(['d']);
	});

	it('moves what a device kept before to the account, without marking old entries', async () => {
		kept.set(KEY, 'c');
		const news = new WhatsNew();
		news.follow(anchors, null);
		expect(news.count).toBe(1);
		expect(saved).toEqual(['c']);
		await settled();
		expect(kept.size).toBe(0);
	});

	it('lets the account win over a device that has seen less', () => {
		kept.set(KEY, 'a');
		const news = new WhatsNew();
		news.follow(anchors, 'd');
		expect(news.count).toBe(0);
		expect(saved).toEqual([]);
		expect(kept.size).toBe(0);
	});

	it('says what was new when the page opens, also before the layout has counted', () => {
		const news = new WhatsNew();
		expect(news.open(anchors, 'b')).toEqual(['d', 'c']);
		// The layout still has the data the page came with.
		news.follow(anchors, 'b');
		expect(news.count).toBe(0);
		expect(saved).toEqual(['d']);
	});

	it('keeps what was unread stamped while the app is open', () => {
		const news = new WhatsNew();
		expect(news.fresh(anchors, 'b')).toEqual(['d', 'c']);
		news.open(anchors, 'b');
		// Opened again, with page data from before and after the save.
		expect(news.open(anchors, 'b')).toEqual(['d', 'c']);
		expect(news.fresh(anchors, 'd')).toEqual(['d', 'c']);
		expect(news.count).toBe(0);
		// The next time the app is opened, nothing is.
		expect(new WhatsNew().fresh(anchors, 'd')).toEqual([]);
	});

	it('keeps a save that failed and tries again on the next visit', async () => {
		online = false;
		new WhatsNew().open(anchors, 'b');
		await settled();
		expect(kept.get(KEY)).toBe('d');

		online = true;
		const next = new WhatsNew();
		next.follow(anchors, 'b');
		expect(next.count).toBe(0);
		await settled();
		expect(saved).toEqual(['d']);
		expect(kept.size).toBe(0);
	});

	it('drops the mark when another device has opened the page', async () => {
		const news = new WhatsNew();
		news.follow(anchors, 'b');
		await news.refresh();
		expect(news.count).toBe(0);
	});
});
