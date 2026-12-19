import { describe, expect, it } from 'vitest';
import { pageMove } from './page-transition.ts';

const at = (routeId: string, path: string) => ({ routeId, path });

describe('pageMove', () => {
	it('slides forward when a thing is opened from a list', () => {
		expect(pageMove(at('/(app)', '/'), at('/(app)/listings/[id]', '/listings/a'))).toBe('forward');
		expect(
			pageMove(
				at('/(app)/household/areas', '/household/areas'),
				at('/(app)/household/areas/[id]', '/household/areas/b')
			)
		).toBe('forward');
	});

	it('slides back on the way out', () => {
		expect(pageMove(at('/(app)/listings/[id]', '/listings/a'), at('/(app)', '/'))).toBe('back');
	});

	it('crossfades between tabs and sections', () => {
		expect(pageMove(at('/(app)', '/'), at('/(app)/household', '/household'))).toBe('switch');
		expect(
			pageMove(
				at('/(app)/household', '/household'),
				at('/(app)/household/areas', '/household/areas')
			)
		).toBe('switch');
	});

	it('stays still for filters on the same page and without a previous page', () => {
		expect(pageMove(at('/(app)', '/'), at('/(app)', '/'))).toBe('none');
		expect(pageMove(null, at('/(app)', '/'))).toBe('none');
		expect(pageMove(at('/(app)', '/'), { routeId: null, path: '/x' })).toBe('none');
	});
});
