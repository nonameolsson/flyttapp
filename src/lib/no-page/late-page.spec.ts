import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LATE_KEPT_MS, LatePage, mayBeSlow, SLOW_AFTER_MS, START_AFTER_MS } from './late-page.ts';

const never = () => new Promise<string>(() => {});
const after = (ms: number, answer: string) =>
	new Promise<string>((resolve) => setTimeout(() => resolve(answer), ms));

describe('mayBeSlow', () => {
	it('stands in for pages', () => {
		expect(mayBeSlow('/')).toBe(true);
		expect(mayBeSlow('/listings/0b6f/viewing')).toBe(true);
	});

	it('leaves files and one-time links alone', () => {
		expect(mayBeSlow('/finances/summary.pdf')).toBe(false);
		expect(mayBeSlow('/settings/account/export.json')).toBe(false);
		expect(mayBeSlow('/listings/0b6f/viewing.ics')).toBe(false);
		expect(mayBeSlow('/auth/confirm')).toBe(false);
	});
});

describe('LatePage', () => {
	beforeEach(() => void vi.useFakeTimers());
	afterEach(() => void vi.useRealTimers());

	it('passes on a page that comes in time', async () => {
		const page = new LatePage<string>().within('/', () => after(9_000, 'feed'));
		await vi.advanceTimersByTimeAsync(9_000);
		expect(await page).toBe('feed');
	});

	it('gives up after ten seconds', async () => {
		const page = new LatePage<string>().within('/', never);
		await vi.advanceTimersByTimeAsync(SLOW_AFTER_MS);
		expect(await page).toBeNull();
	});

	it('fails at once without a connection', async () => {
		const failed = () => Promise.reject(new TypeError('offline'));
		await expect(new LatePage<string>().within('/', failed)).rejects.toThrow('offline');
	});

	it('hands over the late page without asking again', async () => {
		const pages = new LatePage<string>();
		const first = pages.within('/', () => after(12_000, 'late'));
		await vi.advanceTimersByTimeAsync(SLOW_AFTER_MS);
		expect(await first).toBeNull();

		const told = vi.fn();
		void pages.settled('/').then(told);
		await vi.advanceTimersByTimeAsync(1_000);
		expect(told).not.toHaveBeenCalled();
		await vi.advanceTimersByTimeAsync(1_000);
		expect(told).toHaveBeenCalled();

		const ask = vi.fn(never);
		expect(await pages.within('/', ask)).toBe('late');
		expect(ask).not.toHaveBeenCalled();
	});

	it('takes the first of the late page and a new try', async () => {
		const pages = new LatePage<string>();
		const first = pages.within('/', never);
		await vi.advanceTimersByTimeAsync(SLOW_AFTER_MS);
		await first;
		const ask = vi.fn(() => after(500, 'new'));
		const second = pages.within('/', ask);
		await vi.advanceTimersByTimeAsync(500);
		expect(await second).toBe('new');
		expect(ask).toHaveBeenCalledWith(true);
	});

	it('says so at once when a new try finds no connection', async () => {
		const pages = new LatePage<string>();
		const first = pages.within('/', never);
		await vi.advanceTimersByTimeAsync(SLOW_AFTER_MS);
		await first;
		const failed = () => Promise.reject(new TypeError('offline'));
		await expect(pages.within('/', failed)).rejects.toThrow('offline');
	});

	it('forgets the late page when another is opened, or after a minute', async () => {
		const pages = new LatePage<string>();
		const late = async () => {
			const first = pages.within('/', () => after(12_000, 'late'));
			await vi.advanceTimersByTimeAsync(12_000);
			await first;
		};
		await late();
		await pages.within('/search', () => Promise.resolve('search'));
		expect(await pages.within('/', () => Promise.resolve('new'))).toBe('new');

		await late();
		await vi.advanceTimersByTimeAsync(LATE_KEPT_MS);
		expect(await pages.within('/', () => Promise.resolve('new'))).toBe('new');
	});

	it('asks anew when the late page failed', async () => {
		const pages = new LatePage<string>();
		const first = pages.within(
			'/',
			() => new Promise((_, reject) => setTimeout(() => reject(new TypeError('lost')), 11_000))
		);
		await vi.advanceTimersByTimeAsync(SLOW_AFTER_MS);
		await first;
		await vi.advanceTimersByTimeAsync(1_000);
		expect(await pages.within('/', () => Promise.resolve('new'))).toBe('new');
	});

	describe('while the app starts', () => {
		const start = async (pages: LatePage<string>, ask: () => Promise<string>) => {
			const first = pages.within('/', ask, true);
			await vi.advanceTimersByTimeAsync(START_AFTER_MS);
			return first;
		};

		it('skips the start page when the first page is quick', async () => {
			expect(await start(new LatePage<string>(), () => after(50, 'feed'))).toBe('feed');
		});

		it('hands the page over once it has come, asked for only once', async () => {
			const pages = new LatePage<string>();
			expect(await start(pages, () => after(2_000, 'feed'))).toBeNull();
			const told = vi.fn();
			void pages.settled('/').then(told);
			await vi.advanceTimersByTimeAsync(2_000);
			expect(told).toHaveBeenCalled();
			const ask = vi.fn(never);
			expect(await pages.within('/', ask)).toBe('feed');
			expect(ask).not.toHaveBeenCalled();
		});

		it('gives up ten seconds after the tap, not ten more, and then asks anew', async () => {
			const pages = new LatePage<string>();
			await start(pages, never);
			await vi.advanceTimersByTimeAsync(SLOW_AFTER_MS);
			const ask = vi.fn(never);
			const second = pages.within('/', ask);
			await vi.advanceTimersByTimeAsync(0);
			expect(await second).toBeNull();
			expect(ask).not.toHaveBeenCalled();

			expect(await pages.within('/', () => Promise.resolve('new'))).toBe('new');
		});
	});
});
