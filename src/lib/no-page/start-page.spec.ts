import { afterEach, describe, expect, it, vi } from 'vitest';
import { isStarting, startPage } from './start-page.ts';

describe('isStarting', () => {
	afterEach(() => vi.unstubAllGlobals());
	const marked = (answer: Response | undefined) =>
		vi.stubGlobal('caches', { match: () => Promise.resolve(answer) });
	const windows = (open: number) => ({ matchAll: () => Promise.resolve(Array(open).fill({})) });

	it('is when the home screen app has nothing on the screen yet', async () => {
		marked(new Response());
		expect(await isStarting(windows(0))).toBe(true);
	});

	it('is not on a reload, or outside the home screen app', async () => {
		marked(new Response());
		expect(await isStarting(windows(1))).toBe(false);
		marked(undefined);
		expect(await isStarting(windows(0))).toBe(false);
	});

	it('is not when the phone keeps nothing', async () => {
		vi.stubGlobal('caches', { match: () => Promise.reject(new Error('off')) });
		expect(await isStarting(windows(0))).toBe(false);
	});
});

describe('startPage', () => {
	it('needs no other file, which may not be there', async () => {
		expect(await startPage().text()).not.toMatch(/src=|href=|url\(/);
	});

	it('goes on to another page, whose address cannot end the script', async () => {
		expect(await startPage().text()).toContain('var elsewhere = null;');
		const html = await startPage('/search?q=</script>$&').text();
		expect(html).toContain('var elsewhere = "/search?q=\\u003c/script>$&";');
	});
});
