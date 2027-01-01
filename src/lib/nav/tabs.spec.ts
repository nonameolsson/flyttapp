import { globSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { homeTabFor, menuOf, tabOf, tabsShown } from './tabs.ts';

const routes = globSync('src/routes/(app)/**/+page.svelte')
	.map((file) => file.replaceAll('\\', '/').slice('src/routes'.length, -'/+page.svelte'.length))
	// Always answers 404.
	.filter((route) => !route.includes('[...rest]'));

describe('tabOf', () => {
	it('knows a tab for every page but those that belong to none', () => {
		expect(routes.filter((route) => tabOf(route) === null).sort()).toEqual([
			'/(app)/landlords/[id]/vacancies',
			'/(app)/notifications'
		]);
	});

	it('places the pages by what they are for, not by their address', () => {
		expect(tabOf('/(app)/search/areas/[id]')).toBe('find');
		expect(tabOf('/(app)/search/places')).toBe('us');
		expect(tabOf('/(app)/search/queues')).toBe('us');
		expect(tabOf('/(app)/compare')).toBe('ongoing');
		expect(tabOf('/(app)/compare/plans')).toBe('ongoing');
		expect(tabOf('/(app)/listings/new')).toBe('find');
		expect(tabOf('/(app)/admin/log')).toBe('us');
	});

	it('keeps a home, and the pages under it, in the tab it was opened from', () => {
		expect(tabOf('/(app)/listings/[id]', { homeTab: 'ongoing' })).toBe('ongoing');
		expect(tabOf('/(app)/listings/[id]/move/boxes', { homeTab: 'ongoing' })).toBe('ongoing');
		expect(tabOf('/(app)/listings/[id]', { homeTab: 'find' })).toBe('find');
		expect(tabOf('/(app)/listings/new', { homeTab: 'ongoing' })).toBe('find');
	});

	it('counts the map of the own homes to På gång', () => {
		expect(tabOf('/(app)', { view: 'saved' })).toBe('ongoing');
		expect(tabOf('/(app)', { view: 'not-interested' })).toBe('find');
		expect(tabOf('/(app)')).toBe('find');
	});
});

describe('Flytten', () => {
	it('stands first, and only while there is a move', () => {
		expect(tabsShown(true)).toEqual(['move', 'find', 'ongoing', 'us']);
		expect(tabsShown(false)).toEqual(['find', 'ongoing', 'us']);
	});

	it('has the moving pages of its own home, wherever they were opened from', () => {
		for (const page of ['move', 'move/boxes', 'move/inspection'])
			expect(tabOf(`/(app)/listings/[id]/${page}`, { homeTab: 'ongoing', moving: true })).toBe(
				'move'
			);
		expect(tabOf('/(app)/listings/[id]', { homeTab: 'ongoing', moving: true })).toBe('ongoing');
		expect(tabOf('/(app)/listings/[id]/furniture', { homeTab: 'move', moving: true })).toBe('move');
	});
});

describe('a search that is over', () => {
	it('leaves only Flytten and Vi, for as long as there is a move', () => {
		expect(tabsShown(true, true)).toEqual(['move', 'us']);
		expect(tabsShown(false, true)).toEqual(['find', 'ongoing', 'us']);
	});

	it('has every page in a tab that shows', () => {
		const shown = tabsShown(true, true);
		for (const route of routes) {
			const tab = tabOf(route, { searchOver: true });
			if (tab) expect(shown).toContain(tab);
		}
		expect(tabOf('/(app)/ongoing', { searchOver: true })).toBe('us');
		expect(tabOf('/(app)/listings/[id]', { homeTab: 'move', searchOver: true })).toBe('move');
	});
});

describe('homeTabFor', () => {
	it('goes by how far the household has come', () => {
		expect(homeTabFor(undefined)).toBe('find');
		expect(homeTabFor('new')).toBe('find');
		expect(homeTabFor('applied')).toBe('ongoing');
	});
});

describe('menuOf', () => {
	it('has only pages that exist', () => {
		for (const route of routes) if (menuOf(route, false)) expect(tabOf(route)).not.toBeNull();
		const listed = routes.filter((route) => menuOf(route, false));
		expect(listed).toHaveLength(3 + 10 + 10);
	});

	it('leaves out the pages under Vi on a phone, where the tab lists them', () => {
		expect(menuOf('/(app)/settings', false)).toBe('us');
		expect(menuOf('/(app)/settings', true)).toBeNull();
		expect(menuOf('/(app)/search/areas', true)).toBe('search');
		expect(menuOf('/(app)/search/areas/[id]', false)).toBeNull();
	});
});
