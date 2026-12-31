import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { follow } from './follow.ts';

const SECOND = 1000;
const MINUTE = 60 * SECOND;

describe('follow', () => {
	let page: EventTarget;

	beforeEach(() => {
		vi.useFakeTimers();
		page = new EventTarget();
		vi.stubGlobal('window', page);
	});
	afterEach(() => {
		vi.useRealTimers();
		vi.unstubAllGlobals();
	});

	it('asks every five seconds, then less often while nothing happens', async () => {
		const read = vi.fn(() => Promise.resolve(false));
		const { stop } = follow(read);
		await vi.advanceTimersByTimeAsync(MINUTE);
		expect(read).toHaveBeenCalledTimes(12);
		read.mockClear();
		await vi.advanceTimersByTimeAsync(4 * MINUTE);
		expect(read).toHaveBeenCalledTimes(16);
		read.mockClear();
		await vi.advanceTimersByTimeAsync(10 * MINUTE);
		expect(read).toHaveBeenCalledTimes(10);
		stop();
		await vi.advanceTimersByTimeAsync(10 * MINUTE);
		expect(read).toHaveBeenCalledTimes(10);
	});

	it('goes on often while there is news', async () => {
		const read = vi.fn(() => Promise.resolve(true));
		const { stop } = follow(read);
		await vi.advanceTimersByTimeAsync(10 * MINUTE);
		expect(read).toHaveBeenCalledTimes(120);
		stop();
	});

	it('asks at once when the phone is picked up again', async () => {
		const read = vi.fn(() => Promise.resolve(false));
		const { stop } = follow(read);
		await vi.advanceTimersByTimeAsync(10 * MINUTE);
		read.mockClear();
		page.dispatchEvent(new Event('pointerdown'));
		expect(read).toHaveBeenCalledTimes(1);
		await vi.advanceTimersByTimeAsync(5 * SECOND);
		expect(read).toHaveBeenCalledTimes(2);
		stop();
	});
});
