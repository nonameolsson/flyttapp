import { describe, expect, it } from 'vitest';
import { rememberTabPlace } from './tab-places.ts';

const feed = { path: '/', name: 'Alla bostäder', y: 700, steps: 1 };

describe('rememberTabPlace', () => {
	it('keeps each tab by itself', () => {
		const one = rememberTabPlace({}, '/search', { path: '/search/areas', y: 40, opener: null });
		const both = rememberTabPlace(one, '/', { path: '/?view=saved', y: 0, opener: null });
		expect(Object.keys(both)).toEqual(['/search', '/']);
		expect(both['/search'].path).toBe('/search/areas');
	});

	it('no longer counts the page behind it as a step back', () => {
		const { '/': place } = rememberTabPlace({}, '/', {
			path: '/listings/a',
			y: 300,
			opener: feed
		});
		expect(place.opener).toEqual({ ...feed, steps: 0 });
	});
});
