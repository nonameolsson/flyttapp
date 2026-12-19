import { describe, expect, it } from 'vitest';
import { pageMove } from './page-transition.ts';

const at = (routeId: string, path: string) => ({ routeId, path });

describe('pageMove', () => {
	it('slides forward when a thing is opened from a list', () => {
		expect(pageMove(at('/(app)', '/'), at('/(app)/listings/[id]', '/listings/a'))).toBe('forward');
		expect(
			pageMove(
				at('/(app)/search/areas', '/search/areas'),
				at('/(app)/search/areas/[id]', '/search/areas/b')
			)
		).toBe('forward');
	});

	it('slides back on the way out', () => {
		expect(pageMove(at('/(app)/listings/[id]', '/listings/a'), at('/(app)', '/'))).toBe('back');
	});

	it('crossfades between tabs and sections', () => {
		expect(pageMove(at('/(app)', '/'), at('/(app)/search', '/search'))).toBe('switch');
		expect(
			pageMove(at('/(app)/search', '/search'), at('/(app)/search/areas', '/search/areas'))
		).toBe('switch');
	});

	it('stays still for filters on the same page and without a previous page', () => {
		expect(pageMove(at('/(app)', '/'), at('/(app)', '/'))).toBe('none');
		expect(pageMove(null, at('/(app)', '/'))).toBe('none');
		expect(pageMove(at('/(app)', '/'), { routeId: null, path: '/x' })).toBe('none');
	});
});
