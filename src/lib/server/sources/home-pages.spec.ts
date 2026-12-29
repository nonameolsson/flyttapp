import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readHomePages } from './home-pages.ts';
import { parseRentalObjectPage } from './rental-object-list.ts';

const HOUR = 60 * 60_000;
const NOW = Date.parse('2026-12-29T12:00:00Z');
const homes = Array.from({ length: 7 }, (_, i) => ({
	id: `h${i}`,
	url: `https://example.com/${i}`
}));
const parse = () => ({ images: [], floorPlans: ['https://example.com/plan.png'] });

function run(status: number, saved?: Map<string, never>, only = homes) {
	const fetcher = vi.fn(() => Promise.resolve(new Response('x', { status })));
	return readHomePages({
		homes: only,
		saved,
		fetcher: fetcher,
		parse,
		pauseMs: 0,
		now: () => NOW
	}).then((pages) => ({ pages, calls: fetcher.mock.calls.length }));
}

const saved = (floorPlans: string[], age: number) =>
	new Map([
		['h0', { page: { readAt: new Date(NOW - age).toISOString(), images: [], floorPlans } } as never]
	]);

describe('readHomePages', () => {
	beforeEach(() => void vi.spyOn(console, 'warn').mockImplementation(() => {}));
	afterEach(() => vi.restoreAllMocks());

	it('reads a few new homes a run', async () => {
		const { pages, calls } = await run(200);
		expect(calls).toBe(5);
		expect(pages.get('h0')?.floorPlans).toEqual(['https://example.com/plan.png']);
		expect(pages.has('h6')).toBe(false);
	});

	it('reads a home again only when it had no plan, a day later', async () => {
		const one = homes.slice(0, 1);
		expect((await run(200, saved(['https://example.com/p.png'], 90 * HOUR), one)).calls).toBe(0);
		expect((await run(200, saved([], HOUR), one)).calls).toBe(0);
		expect((await run(200, saved([], 25 * HOUR), one)).calls).toBe(1);
	});

	it('stops when the site is busy, and keeps what was saved', async () => {
		const { pages, calls } = await run(429, saved([], 25 * HOUR));
		expect(calls).toBe(1);
		expect([...pages.keys()]).toEqual(['h0']);
	});

	it('goes on past a broken page, which then waits a day', async () => {
		const { pages, calls } = await run(500);
		expect(calls).toBe(5);
		expect(pages.get('h0')).toEqual({
			readAt: new Date(NOW).toISOString(),
			images: [],
			floorPlans: []
		});
	});
});

describe('parseRentalObjectPage', () => {
	const page = (description: string) =>
		`<img src="/Content/ImageUrl?guid=photo&amp;extension=.jpg"><h4>Beskrivning</h4><p>${description}</p><h4>Område</h4><img src="/Content/ImageUrl?guid=other&amp;extension=.jpg">`;

	it('takes the picture in the description, uncut', () => {
		const html = page(
			'<img src="/Content/ImageUrl?guid=ab-1&amp;width=0&amp;height=0&amp;crop=False&amp;extension=.gif&amp;datechanged=x">'
		);
		expect(parseRentalObjectPage('https://example.com', html).floorPlans).toEqual([
			'https://example.com/Content/ImageUrl?guid=ab-1&width=0&height=0&crop=False&extension=.gif'
		]);
	});

	it('finds none in a description without a picture', () => {
		expect(parseRentalObjectPage('https://example.com', page('Text')).floorPlans).toEqual([]);
	});
});
