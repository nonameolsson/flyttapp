import { globSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { compareBackHref, hidesTabs, pageName, topBar } from './top-bar.ts';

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
		for (const page of ['edit', 'move', 'viewing']) {
			expect(topBar(`/(app)/listings/[id]/${page}`, { listing })?.back?.href).toBe('/listings/a');
		}
	});

	it('leads an open box back to the boxes, and those to the moving plan', () => {
		const back = (box: boolean) =>
			topBar('/(app)/listings/[id]/move/boxes', { listing, box })?.back?.href;
		expect(back(true)).toBe('/listings/a/move/boxes');
		expect(back(false)).toBe('/listings/a/move');
	});

	it('has no way back on a tab or a section: the menus lead there', () => {
		expect(topBar('/(app)', {})?.back).toBeUndefined();
		expect(topBar('/(app)/search/areas', {})?.back).toBeUndefined();
	});

	it('gives a section its tab as the title: the section menu says the rest', () => {
		expect(topBar('/(app)/settings', {})?.title).toBe(topBar('/(app)/settings/account', {})?.title);
		expect(topBar('/(app)/settings', {})?.title).not.toBe(
			topBar('/(app)/notifications', {})?.title
		);
	});

	it('knows nothing of other pages', () => {
		expect(topBar(null, {})).toBeNull();
		expect(topBar('/(app)/[...rest]', {})).toBeNull();
	});
});

describe('pageName', () => {
	const name = (route: string, query = '') =>
		pageName(route, { listing }, new URLSearchParams(query));

	it('names what an arrow leads back to', () => {
		expect(name('/(app)')).toBe('Alla bostäder');
		expect(name('/(app)', 'view=saved')).toBe('Sparade');
		expect(name('/(app)/listings/[id]')).toBe('Exempelgatan 12');
		expect(name('/(app)/search/areas')).toBe('Sökområden');
	});

	it('has none for a page it does not know, or without its data', () => {
		expect(name('/(app)/[...rest]')).toBeNull();
		expect(pageName('/(app)/listings/[id]', {}, new URLSearchParams())).toBeNull();
	});
});

describe('compareBackHref', () => {
	it('keeps the compared listings picked', () => {
		expect(compareBackHref([{ id: 'a' }, { id: 'b' }])).toBe('/?view=saved&compare=a,b');
	});
});

describe('hidesTabs', () => {
	it('only leaves the pages with their own bar without tabs', () => {
		expect(hidesTabs('/(app)/listings/[id]/viewing')).toBe(true);
		expect(hidesTabs('/(app)/listings/[id]/move/inspection')).toBe(true);
		expect(hidesTabs('/(app)/listings/[id]/move/boxes')).toBe(true);
		expect(hidesTabs('/(app)/listings/[id]')).toBe(false);
	});
});
