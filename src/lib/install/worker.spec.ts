import { describe, expect, it } from 'vitest';
import { keepsApp } from './worker.ts';

describe('keepsApp', () => {
	it('does not put the app on the phone of someone who opened a link', () => {
		for (const path of ['/helpers/abc', '/homes/abc', '/3d/abc', '/memories/abc', '/s/abc']) {
			expect(keepsApp(path), path).toBe(false);
		}
	});

	it('does everywhere else, also before signing in', () => {
		for (const path of ['/', '/welcome', '/login', '/signup', '/search', '/listings/abc']) {
			expect(keepsApp(path), path).toBe(true);
		}
	});
});
