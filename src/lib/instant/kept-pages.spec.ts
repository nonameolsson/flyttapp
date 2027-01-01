import { existsSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { nextPages } from './ahead.ts';
import {
	dataAddress,
	KeptPages,
	layoutsAbove,
	MAX_AGE_MS,
	pageKey,
	reloadAddress,
	WARM_HEADER
} from './kept-pages.ts';

const HOME = '/listings/bbbbbbbb-0000-0000-0000-000000000001';
const ORIGIN = 'https://app.example';
const body = (value: string) =>
	`${JSON.stringify({ type: 'data', nodes: [null, { type: 'skip' }, { type: 'data', data: [value] }] })}\n`;

/** Kept pages over a server whose answer the test sets. */
function setup() {
	const server = { body: body('one'), status: 200, offline: false, time: 1_000 };
	const network = vi.fn<typeof fetch>(() =>
		server.offline
			? Promise.reject(new TypeError('offline'))
			: Promise.resolve(new Response(server.body, { status: server.status }))
	);
	const onchanged = vi.fn();
	const pages = new KeptPages({
		fetch: network,
		origin: ORIGIN,
		now: () => server.time,
		onchanged
	});
	const open = async (path: string) => (await pages.fetch(ORIGIN + dataAddress(path)!)).text();
	/** Opens a page and waits until it is kept. */
	const visit = async (path: string) => {
		const text = await open(path);
		await vi.waitFor(() => expect(pages.has(path)).toBe(true));
		return text;
	};
	return { server, network, onchanged, pages, open, visit };
}

describe('reload', () => {
	const FEED = new URL(`${ORIGIN}/?view=saved#listings`);

	it('asks for the layouts with data and the page', () => {
		expect(reloadAddress(FEED)).toBe(
			`${ORIGIN}/__data.json?view=saved&x-sveltekit-trailing-slash=1&x-sveltekit-invalidated=011`
		);
		expect(reloadAddress(new URL(`${ORIGIN}/notifications`))).toBeNull();
		// The first 0: a root layout with data would need a 1.
		expect(existsSync('src/routes/+layout.server.ts')).toBe(false);
	});

	it('hands its answer to SvelteKit once, and drops the pages kept before', async () => {
		const { server, network, pages, visit } = setup();
		await visit('/search');
		server.body = body('two');
		expect(await pages.reload(FEED)).toBe(true);
		expect(pages.has('/search')).toBe(false);
		const asked = network.mock.calls.length;
		const ask = async () => (await pages.fetch(reloadAddress(FEED)!)).text();
		expect(await ask()).toBe(body('two'));
		expect(network).toHaveBeenCalledTimes(asked);
		server.body = body('three');
		expect(await ask()).toBe(body('three'));
	});

	it('leaves everything as it was without a usable answer', async () => {
		const { server, pages, visit } = setup();
		await visit('/search');
		server.offline = true;
		expect(await pages.reload(FEED)).toBe(false);
		server.offline = false;
		server.status = 503;
		expect(await pages.reload(FEED)).toBe(false);
		server.status = 200;
		server.body = JSON.stringify({ type: 'data', nodes: [null, null, { type: 'error' }] });
		expect(await pages.reload(FEED)).toBe(false);
		expect(pages.has('/search')).toBe(true);
	});

	it('lets SvelteKit follow a redirect to sign-in', async () => {
		const { server, pages } = setup();
		server.body = JSON.stringify({ type: 'redirect', location: '/login' });
		expect(await pages.reload(FEED)).toBe(true);
	});

	it('does not hand over an answer from before a change', async () => {
		const { server, pages } = setup();
		const reloading = pages.reload(FEED);
		await pages.fetch(`${ORIGIN}/?/status`, { method: 'POST' });
		expect(await reloading).toBe(true);
		server.body = body('after');
		expect(await (await pages.fetch(reloadAddress(FEED)!)).text()).toBe(body('after'));
	});
});

describe('KeptPages', () => {
	it('shows an opened page from memory and says when the server has news', async () => {
		const { server, pages, open, visit } = setup();
		expect(await visit('/search')).toBe(body('one'));
		expect(await pages.outdated('/search')).toBe(false);

		server.body = body('two');
		expect(await open('/search')).toBe(body('one'));
		expect(await pages.outdated('/search')).toBe(true);

		expect(await open('/search')).toBe(body('two'));
		expect(await pages.outdated('/search')).toBe(false);
	});

	it('asks the server on every opening, also when it shows from memory', async () => {
		const { network, pages, open } = setup();
		await pages.warm('/settings');
		await open('/settings');
		expect(network).toHaveBeenCalledTimes(2);
		expect(new Headers(network.mock.calls[0][1]?.headers).has(WARM_HEADER)).toBe(true);
		expect(new Headers(network.mock.calls[1][1]?.headers).has(WARM_HEADER)).toBe(false);
	});

	it('checks once when one tap asks twice, and still tells', async () => {
		const { server, network, pages, open, visit } = setup();
		await visit('/search');
		server.body = '{"type":"redirect","location":"/login"}\n';
		await Promise.all([open('/search'), open('/search')]);
		expect(network).toHaveBeenCalledTimes(2);
		// Asked again after the answer dropped the page: the first check still counts.
		await vi.waitFor(() => expect(pages.has('/search')).toBe(false));
		await open('/search');
		expect(await pages.outdated('/search')).toBe(true);
	});

	it('still tells when the news came in before a second question', async () => {
		const { server, pages, open, visit } = setup();
		await visit('/search');
		server.body = body('two');
		expect(await open('/search')).toBe(body('one'));
		await vi.waitFor(async () => expect(await open('/search')).toBe(body('two')));
		expect(await pages.outdated('/search')).toBe(true);
	});

	it('keeps what it has when a change never reached the server', async () => {
		const { server, pages, open, visit } = setup();
		await visit('/ongoing');
		server.offline = true;
		await expect(pages.fetch(`${ORIGIN}/?/status`, { method: 'POST' })).rejects.toThrow();
		expect(pages.has('/ongoing')).toBe(true);
		expect(await open('/ongoing')).toBe(body('one'));
	});

	it('drops everything on a change, and what was asked for before it', async () => {
		const { pages, onchanged, visit } = setup();
		await visit('/');
		const warming = pages.warm('/search');
		await pages.fetch(`${ORIGIN}/?/hide`, { method: 'POST' });
		await warming;
		expect(pages.has('/')).toBe(false);
		expect(pages.has('/search')).toBe(false);
		expect(onchanged).toHaveBeenCalledOnce();
	});

	it('keeps the pages when a request that is not GET changes nothing', async () => {
		const { pages, onchanged, visit } = setup();
		await visit('/');
		await pages.fetch('/listings/search', { method: 'POST' });
		expect(pages.has('/')).toBe(true);
		expect(onchanged).not.toHaveBeenCalled();
	});

	it('does not show what is too old', async () => {
		const { server, open, visit } = setup();
		await visit('/finances');
		server.time += MAX_AGE_MS;
		server.body = body('two');
		expect(await open('/finances')).toBe(body('two'));
	});

	it('never keeps a redirect, an error or a failed answer', async () => {
		const { server, pages } = setup();
		server.body = '{"type":"redirect","location":"/login"}\n';
		await pages.warm('/search');
		server.body = '{"type":"data","nodes":[null,{"type":"error","error":{},"status":404}]}\n';
		await pages.warm(HOME);
		server.body = body('one');
		server.status = 500;
		await pages.warm('/finances');
		expect(['/search', HOME, '/finances'].map((path) => pages.has(path))).toEqual([
			false,
			false,
			false
		]);
	});

	it('forgets a page the server now redirects, and reloads it', async () => {
		const { server, pages, open, visit } = setup();
		await visit('/search');
		server.body = '{"type":"redirect","location":"/login"}\n';
		await open('/search');
		expect(await pages.outdated('/search')).toBe(true);
		expect(pages.has('/search')).toBe(false);
	});

	it('leaves the shown page alone when the server cannot be reached', async () => {
		const { server, pages, open, visit } = setup();
		await visit('/search');
		server.offline = true;
		expect(await open('/search')).toBe(body('one'));
		expect(await pages.outdated('/search')).toBe(false);
	});

	it('lets reloads and other requests through', async () => {
		const { network, pages, visit } = setup();
		await visit('/');
		await pages.fetch(
			`${ORIGIN}/__data.json?x-sveltekit-trailing-slash=1&x-sveltekit-invalidated=011`
		);
		await pages.fetch(`${ORIGIN}/listings/x/travel`);
		await pages.fetch('https://tiles.example/1.pbf');
		expect(network).toHaveBeenCalledTimes(4);
	});
});

describe('pageKey', () => {
	const key = (path: string) => pageKey(new URL(path, ORIGIN));

	it("tells the feed apart by a search's words only", () => {
		expect(key('/?view=saved&layout=map')).toBe('/');
		expect(key('/?words=balkong+sj%C3%B6&max_rent=9000')).toBe('/?words=balkong+sj%C3%B6');
	});

	it('keeps other addresses apart', () => {
		expect(key('/compare?ids=a,b')).not.toBe(key('/compare?ids=a,c'));
	});
});

describe('the pages kept', () => {
	it('leaves out pages that must wait for the server', () => {
		for (const path of [
			`${HOME}/viewing`,
			'/search/areas/a1',
			'/notifications',
			'/admin/health',
			'/listings/new',
			'/login'
		])
			expect(layoutsAbove(path), path).toBeNull();
	});

	it("fetches admin's pages ahead only from inside admin, its sections first", () => {
		for (const path of ['/', '/search', '/settings/account'])
			expect(nextPages(path).filter((next) => next.startsWith('/admin'))).toEqual([]);
		expect(nextPages('/admin/fetch').slice(0, 2)).toEqual(['/admin', '/admin/alerts']);
		expect(nextPages('/admin/fetch').slice(-3)).toEqual(['/', '/ongoing', '/us']);
	});

	it('fetches what each tab leads on to ahead', () => {
		expect(nextPages('/')).toEqual(['/ongoing', '/us', '/search']);
		expect(nextPages('/', true)).toEqual(['/move', '/ongoing', '/us', '/search']);
		expect(nextPages('/move', true, false)).toEqual(['/us']);
		expect(nextPages('/us')).toContain('/finances/summary');
		expect(nextPages('/search')).toEqual([
			'/',
			'/ongoing',
			'/us',
			'/search/areas',
			'/search/landlords'
		]);
	});

	// SvelteKit asks for a page's data by its place under the layouts. A layout
	// added or removed without changing KEPT_ROUTES would turn this off unnoticed.
	it('counts the layouts as they are in src/routes', () => {
		const paths = [
			'/',
			'/compare',
			'/compare/plans',
			'/listings/[id]',
			...['/', '/search', '/us'].flatMap((path) => nextPages(path)),
			'/admin',
			'/admin/log',
			...nextPages('/admin').filter((path) => path.startsWith('/admin/'))
		];
		for (const path of paths) {
			const segments = ['', '(app)', ...path.split('/').filter(Boolean)];
			const layouts = segments.filter((_, i) =>
				existsSync(`src/routes${segments.slice(0, i + 1).join('/')}/+layout.svelte`)
			).length;
			expect(existsSync(`src/routes${segments.join('/')}/+page.server.ts`), path).toBe(true);
			expect(layoutsAbove(path.replace('[id]', HOME.split('/')[2])), path).toBe(layouts);
		}
	});
});
