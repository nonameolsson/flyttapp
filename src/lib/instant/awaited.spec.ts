import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Awaited, LONG_WAIT_MS } from './awaited.svelte.ts';

const path = '/listings/a';
const ok = () => new Response('home');
const settle = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe('Awaited', () => {
	it('holds a question that fails, and asks again when told to', async () => {
		const awaited = new Awaited();
		const ask = vi.fn<() => Promise<Response>>().mockRejectedValueOnce(new TypeError('offline'));
		ask.mockResolvedValue(ok());
		awaited.expect(path);
		awaited.start(path);
		const answer = awaited.answer(path, ask);
		await settle();
		expect(awaited.wait).toBe('failed');
		awaited.again();
		expect(awaited.wait).toBe('loading');
		expect(await (await answer).text()).toBe('home');
		expect(ask).toHaveBeenCalledTimes(2);
	});

	it('holds one that failed before anything was shown', async () => {
		const awaited = new Awaited();
		const answer = awaited.answer(path, () => Promise.resolve(new Response('', { status: 503 })));
		await settle();
		awaited.expect(path);
		awaited.start(path);
		expect(awaited.wait).toBe('failed');
		await vi.advanceTimersByTimeAsync(1_000);
		awaited.end();
		expect((await answer).status).toBe(503);
	});

	it('lets a page nobody waits for fail as before', async () => {
		const awaited = new Awaited();
		const answer = awaited.answer(path, () => Promise.reject(new TypeError('offline')));
		const failed = expect(answer).rejects.toThrow('offline');
		await vi.advanceTimersByTimeAsync(1_000);
		await failed;
	});

	it('lets go of a failed question when the member goes back', async () => {
		const awaited = new Awaited();
		awaited.expect(path);
		awaited.start(path);
		const answer = awaited.answer(path, () => Promise.reject(new TypeError('offline')));
		const failed = expect(answer).rejects.toThrow('offline');
		await settle();
		awaited.end();
		await failed;
		expect(awaited.path).toBeNull();
	});

	it('says when the wait is long, and can then ask anew', async () => {
		const awaited = new Awaited();
		const ask = vi
			.fn<() => Promise<Response>>()
			.mockReturnValueOnce(new Promise(() => {}))
			.mockResolvedValue(ok());
		awaited.start(path);
		const answer = awaited.answer(path, ask);
		await vi.advanceTimersByTimeAsync(LONG_WAIT_MS);
		expect(awaited.wait).toBe('slow');
		awaited.again();
		expect(await (await answer).text()).toBe('home');
	});

	it('hands the answer over once to the page that is opened anew', async () => {
		const awaited = new Awaited();
		let taken: Response | null = null;
		awaited.start(path, () => {
			taken = awaited.taken(path);
			expect(awaited.taken(path)).toBeNull();
			return Promise.resolve();
		});
		const answer = await awaited.answer(path, () => Promise.resolve(ok()));
		expect(await taken!.text()).toBe('home');
		expect(await answer.text()).toBe('home');
	});
});
