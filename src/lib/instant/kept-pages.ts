/**
 * The data of pages opened or fetched ahead, kept in memory so that a page
 * shows at the tap and is checked for news behind it (spec 9, "Instant
 * pages"). SvelteKit asks for a page's data with `window.fetch`, on purpose, so
 * that it can be answered here (`src/hooks.client.ts` puts this in between).
 *
 * The data is personal: it lives in this tab's memory only, never in the
 * service worker's cache or on disk, and is gone when the app is closed or
 * the member signs out (a full page load).
 */

/** Kept data older than this is not shown; the tap waits for the server. */
export const MAX_AGE_MS = 10 * 60_000;
const MAX_KEPT = 40;
/** A reload the member asked for gives up after this long without an answer. */
const RELOAD_TIMEOUT_MS = 15_000;

/** Tells the server that nobody is looking yet, so nothing costly is made for the page. */
export const WARM_HEADER = 'x-flyttapp-warm';

const DATA_SUFFIX = '/__data.json';
const INVALIDATED = 'x-sveltekit-invalidated';
const TRAILING_SLASH = 'x-sveltekit-trailing-slash';

/**
 * Pages that may be shown from memory, and how many layouts lie above them:
 * SvelteKit asks for the page's own data with a 0 per layout and a 1. Pages
 * left out always wait for the server: forms that start from another
 * member's data (an area), the viewing checklist, the move-in inspection and
 * the moving boxes with their own syncing, and
 * the notification list. Admin's health page has no data of its own.
 */
const KEPT_ROUTES: { path: RegExp; layouts: number }[] = [
	{ path: /^\/$/, layouts: 2 },
	{ path: /^\/listings\/[0-9a-f]{8}-[0-9a-f-]{27}$/, layouts: 2 },
	{ path: /^\/(ongoing|us|move)$/, layouts: 2 },
	{ path: /^\/us\/(furniture|features)$/, layouts: 3 },
	{ path: /^\/compare(\/plans)?$/, layouts: 2 },
	{ path: /^\/search(\/(areas|places|landlords|queues))?$/, layouts: 3 },
	{ path: /^\/finances(\/summary)?$/, layouts: 3 },
	{ path: /^\/settings(\/(household|device|account))?$/, layouts: 3 },
	{
		path: /^\/admin(\/(fetch|alerts|ai|listings|households|landlords|admins|log))?$/,
		layouts: 3
	}
];

/** Requests that are not GET but change nothing a kept page shows. */
const HARMLESS = new Set([
	'/listings/search',
	'/listings/ask',
	'/api/push-subscription',
	'/api/changelog-seen',
	'/api/notifications/read',
	'/api/notifications/open'
]);

export function layoutsAbove(pathname: string): number | null {
	return KEPT_ROUTES.find((route) => route.path.test(pathname))?.layouts ?? null;
}

type Params = { get(name: string): string | null; readonly size: number; toString(): string };

/**
 * What a page's data is kept under. The feed's filters and views are the
 * browser's own business; only a search's words change what the server sends.
 */
function keyOf(pathname: string, params: Params): string {
	// Only the homes picked to compare, which the page itself keeps there.
	if (pathname === '/ongoing') return pathname;
	if (pathname !== '/') return params.size > 0 ? `${pathname}?${params.toString()}` : pathname;
	const words = params.get('words');
	return words ? `/?${new URLSearchParams({ words })}` : '/';
}

export function pageKey(url: { pathname: string; searchParams: Params }): string {
	return keyOf(url.pathname, url.searchParams);
}

/** The key of a request for one page's own data, or null for any other request. */
function dataKey(url: URL): string | null {
	if (!url.pathname.endsWith(DATA_SUFFIX)) return null;
	const pathname = url.pathname.slice(0, -DATA_SUFFIX.length) || '/';
	const layouts = layoutsAbove(pathname);
	if (layouts === null) return null;
	const params = new URLSearchParams(url.searchParams);
	// A reload asks for the layouts' data too, and must reach the server.
	if (params.get(INVALIDATED) !== `${'0'.repeat(layouts)}1`) return null;
	params.delete(INVALIDATED);
	params.delete(TRAILING_SLASH);
	return keyOf(pathname, params);
}

/** The address SvelteKit would ask for the page's own data. */
export function dataAddress(path: string): string | null {
	const layouts = layoutsAbove(path);
	if (layouts === null) return null;
	const mask = `${INVALIDATED}=${'0'.repeat(layouts)}1`;
	return path === '/'
		? `${DATA_SUFFIX}?${TRAILING_SLASH}=1&${mask}`
		: `${path}${DATA_SUFFIX}?${mask}`;
}

/**
 * The address SvelteKit asks for when everything on a page is reloaded: every
 * layout with data of its own and the page. The root layout has none.
 */
export function reloadAddress(url: URL): string | null {
	const layouts = layoutsAbove(url.pathname);
	if (layouts === null) return null;
	const address = new URL(url);
	address.hash = '';
	address.pathname = url.pathname.replace(/\/$/, '') + DATA_SUFFIX;
	if (url.pathname.endsWith('/')) address.searchParams.append(TRAILING_SLASH, '1');
	address.searchParams.append(INVALIDATED, `0${'1'.repeat(layouts)}`);
	return address.href;
}

type Kept = { text: string; type: string; at: number };

/** Whether an answer is a page's data, rather than a redirect or an error. */
function isPageData(text: string): boolean {
	const end = text.indexOf('\n');
	try {
		const first = JSON.parse(end === -1 ? text : text.slice(0, end)) as {
			type?: string;
			nodes?: ({ type?: string } | null)[];
		};
		return first.type === 'data' && !first.nodes?.some((node) => node?.type === 'error');
	} catch {
		return false;
	}
}

function isRedirect(text: string): boolean {
	try {
		return (JSON.parse(text) as { type?: string }).type === 'redirect';
	} catch {
		return false;
	}
}

type Options = {
	fetch: typeof fetch;
	origin: string;
	now?: () => number;
	/** Called once a change has reached the server, when everything kept was dropped. */
	onchanged?: () => void;
	/** Asks for a page the member may be waiting for, and hands over an answer that is here already. */
	awaited?: {
		answer(key: string, ask: () => Promise<Response>): Promise<Response>;
		taken(key: string): Response | null;
	};
};

export class KeptPages {
	#kept = new Map<string, Kept>();
	/** Pages answered from memory: whether the server turned out to have something else. */
	#checks = new Map<string, Promise<boolean>>();
	/** The checks still on their way to the server. */
	#asking = new Map<string, Promise<boolean>>();
	/** Counts changes. An answer asked for before a change is not kept after it. */
	#changes = 0;
	/** A reload already asked for by `reload()`, handed to SvelteKit when it asks. */
	#reloaded: { address: string; answer: Omit<Kept, 'at'> } | null = null;
	#fetch: typeof fetch;
	#origin: string;
	#now: () => number;
	#onchanged: () => void;
	#awaited: Options['awaited'];

	constructor({ fetch, origin, now = Date.now, onchanged = () => {}, awaited }: Options) {
		this.#awaited = awaited;
		this.#fetch = fetch;
		this.#origin = origin;
		this.#now = now;
		this.#onchanged = onchanged;
	}

	has(key: string, maxAge = MAX_AGE_MS): boolean {
		const kept = this.#kept.get(key);
		return kept !== undefined && this.#now() - kept.at < maxAge;
	}

	/** Stands in for `window.fetch`. */
	fetch: typeof fetch = async (input, init) => {
		const request = input instanceof Request ? input : null;
		const url = new URL(input instanceof Request ? input.url : input, this.#origin);
		if (url.origin !== this.#origin) return this.#fetch(input, init);

		const method = (init?.method ?? request?.method ?? 'GET').toUpperCase();
		if (method !== 'GET' && method !== 'HEAD') {
			if (HARMLESS.has(url.pathname)) return this.#fetch(input, init);
			// What is kept may be out of date from here on, and so may anything
			// the server answers until the change is done.
			const before = new Map(this.#kept);
			this.#drop();
			try {
				const response = await this.#fetch(input, init);
				this.#drop();
				return response;
			} catch (err) {
				// No reception: most likely nothing changed, and the pages around are
				// needed the more. Each is checked with the server when it opens.
				for (const [key, kept] of before) if (!this.#kept.has(key)) this.#kept.set(key, kept);
				throw err;
			} finally {
				this.#onchanged();
			}
		}

		if (method === 'GET' && this.#reloaded?.address === url.href) {
			const { answer } = this.#reloaded;
			this.#reloaded = null;
			return new Response(answer.text, { headers: { 'content-type': answer.type } });
		}

		const key = method === 'GET' ? dataKey(url) : null;
		if (key === null) return this.#fetch(input, init);

		const taken = this.#awaited?.taken(key);
		if (taken) return taken;

		if (!this.has(key)) {
			// A check still waiting stays: it is about the page on screen, and this
			// may be another link to it being hovered.
			const changes = this.#changes;
			const ask = () => this.#fetch(input, init);
			const response = await (this.#awaited?.answer(key, ask) ?? ask());
			// Read beside the page, which shows streamed parts as they arrive.
			void this.#read(response.clone())
				.then((answer) => this.#keep(key, answer, changes))
				.catch(() => {});
			return response;
		}

		const kept = this.#kept.get(key)!;
		// One tap can ask twice: a phone reports the touch, then a hover.
		let check = this.#asking.get(key);
		if (!check) {
			check = this.#check(key, kept.text, () => this.#fetch(input, init));
			this.#asking.set(key, check);
			const mine = check;
			void check.then(() => {
				if (this.#asking.get(key) === mine) this.#asking.delete(key);
			});
		}
		// A check nobody has asked about yet still counts: a second question may
		// be answered from what the first one brought, while the page shows older.
		const before = this.#checks.get(key);
		this.#checks.set(
			key,
			before && before !== check
				? Promise.all([before, check]).then((news) => news.includes(true))
				: check
		);
		return new Response(kept.text, { headers: { 'content-type': kept.type } });
	};

	/** Fetches a page's data ahead of the tap, unless it is already kept. */
	async warm(path: string): Promise<void> {
		const address = dataAddress(path);
		if (!address || this.has(path, MAX_AGE_MS / 2)) return;
		const changes = this.#changes;
		try {
			const answer = await this.#read(
				await this.#fetch(address, { headers: { [WARM_HEADER]: '1' }, priority: 'low' })
			);
			this.#keep(path, answer, changes);
		} catch {
			// Offline: the tap asks again.
		}
	}

	/**
	 * Asks the server for everything on the page anew. False when no usable
	 * answer came (offline, trouble on the server): everything is then left as
	 * it was. SvelteKit would show its error page instead, so the question is
	 * asked here first, and the answer waits for SvelteKit's own reload.
	 */
	async reload(url: URL): Promise<boolean> {
		const address = reloadAddress(url);
		if (!address) return false;
		const changes = this.#changes;
		try {
			const answer = await this.#read(
				await this.#fetch(address, { signal: AbortSignal.timeout(RELOAD_TIMEOUT_MS) })
			);
			if (!answer.ok) return false;
			// A redirect (signed out) is for SvelteKit to follow.
			if (!isPageData(answer.text) && !isRedirect(answer.text)) return false;
			// A change was made meanwhile: SvelteKit asks again, for data with it.
			if (changes !== this.#changes) return true;
			// The other pages are to be as new as this one.
			this.#drop();
			this.#reloaded = { address, answer };
			return true;
		} catch {
			return false;
		}
	}

	/**
	 * Whether the page just opened was shown from memory and the server has
	 * something else. Asked once per opening.
	 */
	async outdated(key: string): Promise<boolean> {
		const check = this.#checks.get(key);
		this.#checks.delete(key);
		return (await check) ?? false;
	}

	async #check(key: string, shown: string, ask: () => Promise<Response>): Promise<boolean> {
		const changes = this.#changes;
		try {
			const response = await ask();
			// The server has trouble: what is shown is the best there is.
			if (response.status >= 500) return false;
			const answer = await this.#read(response);
			this.#keep(key, answer, changes);
			return answer.text !== shown;
		} catch {
			return false;
		}
	}

	async #read(response: Response): Promise<Omit<Kept, 'at'> & { ok: boolean }> {
		return {
			text: await response.text(),
			type: response.headers.get('content-type') ?? 'text/sveltekit-data',
			ok: response.ok
		};
	}

	#keep(key: string, answer: Omit<Kept, 'at'> & { ok: boolean }, changes: number) {
		if (changes !== this.#changes) return;
		this.#kept.delete(key);
		// A redirect (signed out) or an error (a removed home) is never shown from memory.
		if (!answer.ok || !isPageData(answer.text)) return;
		this.#kept.set(key, { text: answer.text, type: answer.type, at: this.#now() });
		if (this.#kept.size > MAX_KEPT) this.#kept.delete(this.#kept.keys().next().value!);
	}

	#drop() {
		this.#changes++;
		this.#kept.clear();
		this.#asking.clear();
		this.#reloaded = null;
	}
}
