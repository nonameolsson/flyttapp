import { describe, expect, it } from 'vitest';
import { historyIndex, withOpened } from './opened-from.ts';

describe('withOpened', () => {
	it('keeps the steps behind the page', () => {
		const home = withOpened({}, 5, '/');
		expect(withOpened(home, 6, '/listings/a')).toEqual({ 5: '/', 6: '/listings/a' });
	});

	it('forgets the pages that lay ahead, as the browser does', () => {
		const entries = { 5: '/', 6: '/listings/a', 7: '/finances' };
		expect(withOpened(entries, 6, '/listings/b')).toEqual({ 5: '/', 6: '/listings/b' });
	});
});

describe('historyIndex', () => {
	it('reads the count SvelteKit keeps in the entry', () => {
		expect(historyIndex({ 'sveltekit:metadata': { historyIndex: 7 } })).toBe(7);
	});

	it('is unknown for any other entry', () => {
		expect(historyIndex(null)).toBeNull();
		expect(historyIndex({ other: 1 })).toBeNull();
		expect(historyIndex({ 'sveltekit:metadata': {} })).toBeNull();
	});
});
