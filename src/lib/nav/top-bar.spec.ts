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
			// As a transition asks, before the page's data has come.
			expect(() => topBar(route, {}), route).not.toThrow();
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
		expect(
			topBar('/(app)/listings/[id]/move/boxes', { listing, box: true, unpacking: true })?.back?.href
		).toBe('/listings/a/move/boxes?unpack');
	});

	it('leads a home back to På gång when it belongs there', () => {
		expect(topBar('/(app)/listings/[id]', { listing, tab: 'ongoing' })?.back?.href).toBe(
			'/ongoing'
		);
	});

	it('leads the moving plan and the home back to Flytten when they belong there', () => {
		for (const page of ['', '/move'])
			expect(topBar(`/(app)/listings/[id]${page}`, { listing, tab: 'move' })?.back?.href).toBe(
				'/move'
			);
	});

	it('has no way back on a tab, and leads every page under one back to it', () => {
		for (const tab of ['/(app)', '/(app)/move', '/(app)/ongoing', '/(app)/us'])
			expect(topBar(tab, {})?.back, tab).toBeUndefined();
		expect(topBar('/(app)/search/areas', {})?.back?.href).toBe('/');
		expect(topBar('/(app)/search/places', {})?.back?.href).toBe('/us');
		expect(topBar('/(app)/settings/account', {})?.back?.href).toBe('/us');
	});

	it('knows which of the views of Hitta is open', () => {
		expect(topBar('/(app)', { view: 'saved' })?.back?.href).toBe('/ongoing');
		expect(topBar('/(app)', { view: 'not-interested' })).toMatchObject({
			title: 'Dolda bostäder',
			back: { href: '/', within: true }
		});
	});

	it('names each page under Vi, which has no section menu on a phone', () => {
		expect(topBar('/(app)/settings', {})?.title).not.toBe(
			topBar('/(app)/settings/account', {})?.title
		);
		expect(topBar('/(app)/search', {})?.title).toBe(topBar('/(app)/search/areas', {})?.title);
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
		expect(name('/(app)')).toBe('Hitta');
		expect(name('/(app)', 'view=saved')).toBe('På gång på kartan');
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
		expect(compareBackHref([{ id: 'a' }, { id: 'b' }])).toBe('/ongoing?compare=a,b');
		expect(compareBackHref([])).toBe('/ongoing');
	});
});

describe('hidesTabs', () => {
	it('only leaves the pages with their own bar without tabs', () => {
		expect(hidesTabs('/(app)/listings/[id]/viewing')).toBe(true);
		expect(hidesTabs('/(app)/listings/[id]/move/inspection')).toBe(true);
		expect(hidesTabs('/(app)/listings/[id]/move/boxes')).toBe(true);
		expect(hidesTabs('/(app)/listings/new')).toBe(true);
		expect(hidesTabs('/(app)/listings/[id]')).toBe(false);
	});
});

describe('a search that is over', () => {
	const back = (route: string, data = {}) => topBar(route, { ...data, searchOver: true })?.back;

	it('finds På gång under Vi', () => {
		expect(back('/(app)/ongoing')?.href).toBe('/us');
		expect(
			back('/(app)/listings/[id]', { listing: { id: 'a', address: 'Storgatan 1' }, tab: 'us' })
				?.href
		).toBe('/ongoing');
	});

	it('finds Hitta under Vi, and its hidden homes under Hitta', () => {
		expect(back('/(app)')?.href).toBe('/us');
		expect(back('/(app)', { view: 'not-interested' })?.href).toBe('/');
		expect(back('/(app)/search')?.href).toBe('/');
		expect(back('/(app)/search/areas')?.href).toBe('/');
	});

	it('never leads to Hitta, which has no tab', () => {
		expect(back('/(app)/notifications')?.href).toBe('/move');
		expect(back('/(app)/listings/new')).toMatchObject({ href: '/move', cancels: true });
	});
});

describe('the plan of a move', () => {
	it('stands on Flytten, or on its own page for another home', () => {
		const listing = { id: 'a' } as never;
		for (const page of ['boxes', 'inspection']) {
			const route = `/(app)/listings/[id]/move/${page}`;
			expect(topBar(route, { listing, tab: 'move' })?.back?.href).toBe('/move');
			expect(topBar(route, { listing, tab: 'ongoing' })?.back?.href).toBe('/listings/a/move');
		}
	});
});
