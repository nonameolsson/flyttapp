import { globSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { compareBackHref, hidesTabs, topBar } from './top-bar.ts';

const listing = { id: 'a', address: 'Exempelgatan 12', title: null, type: 'apartment' as const };

describe('topBar', () => {
	it('has a title for every page inside the app', () => {
		const routes = globSync('src/routes/(app)/**/+page.svelte')
			.map((file) => file.replaceAll('\\', '/').slice('src/routes'.length, -'/+page.svelte'.length))
			// Always answers 404.
			.filter((route) => !route.includes('[...rest]'));
		expect(routes.length).toBeGreaterThan(20);
		for (const route of routes) {
			const data = { listing, landlord: { name: 'Hyreshus' } };
			expect(topBar(route, data)?.title, route).toBeTruthy();
		}
	});

	it('leads a listing back to the feed, and its own pages back to the listing', () => {
		expect(topBar('/(app)/listings/[id]', { listing })).toMatchObject({
			title: 'Exempelgatan 12',
			back: { href: '/' },
			ownHeading: true
		});
		for (const page of ['move', 'viewing']) {
			expect(topBar(`/(app)/listings/[id]/${page}`, { listing })?.back?.href).toBe('/listings/a');
		}
	});

	it('has no way back on a tab or a section: the menus lead there', () => {
		expect(topBar('/(app)', {})?.back).toBeUndefined();
		expect(topBar('/(app)/search/areas', {})?.back).toBeUndefined();
	});

	it('knows nothing of other pages', () => {
		expect(topBar(null, {})).toBeNull();
		expect(topBar('/(app)/[...rest]', {})).toBeNull();
	});
});

describe('compareBackHref', () => {
	it('keeps the compared listings picked', () => {
		expect(compareBackHref([{ id: 'a' }, { id: 'b' }])).toBe('/?view=saved&compare=a,b');
	});
});

describe('hidesTabs', () => {
	it('only leaves the viewing checklist to its own bar', () => {
		expect(hidesTabs('/(app)/listings/[id]/viewing')).toBe(true);
		expect(hidesTabs('/(app)/listings/[id]')).toBe(false);
	});
});
