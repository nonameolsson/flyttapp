/**
 * What `scripts/landlords/evidence.mjs` works out before it reads a landlord's
 * site for Nightjar (docs/landlord-adapters.md): which issue a branch builds,
 * what that issue asks to have read, what robots.txt allows and which links are
 * worth following. Pure, so it is tested here; the script does the reading.
 */

/** The label the app puts on an adapter issue (`src/lib/server/adapter-issue.ts`). */
export const ADAPTER_LABEL = 'landlord-adapter';

/** The issue a Nightjar branch builds: `factory/45-landlord-adapter-…` is issue 45. */
export function issueOfBranch(branch: string): number | null {
	const number = /^factory\/(\d+)(?:-|$)/.exec(branch.trim())?.[1];
	return number ? Number(number) : null;
}

/** An address as the issue may give it: http or https on the ordinary port, without a login. */
export function publicUrl(text: string, base?: string): URL | null {
	const url = URL.parse(text, base);
	if (!url || (url.protocol !== 'https:' && url.protocol !== 'http:')) return null;
	if (url.port || url.username || url.password) return null;
	// A name without a dot is a machine on the local network.
	if (!url.hostname.includes('.') || /\.(local|localhost|internal|lan)$/.test(url.hostname))
		return null;
	url.hash = '';
	return url;
}

/** Whether an address a name leads to is one on the internet, not on this machine or its network. */
export function isPublicAddress(address: string): boolean {
	const v4 = /^(?:::ffff:)?(\d+)\.(\d+)\.\d+\.\d+$/i.exec(address);
	if (v4) {
		const [a, b] = [Number(v4[1]), Number(v4[2])];
		return !(
			a === 0 ||
			a === 10 ||
			a === 127 ||
			a >= 224 ||
			(a === 100 && b >= 64 && b < 128) ||
			(a === 169 && b === 254) ||
			(a === 172 && b >= 16 && b < 32) ||
			(a === 192 && b === 168)
		);
	}
	// Of IPv6, only the global addresses (2000::/3).
	return /^[23][0-9a-f]{3}:/i.test(address);
}

/** What an adapter issue asks to have read. */
export type EvidenceRequest = { website: URL | null; also: URL[]; municipality: string | null };

/**
 * Reads the issue's list. `Website` is written by the app; a person can add
 * lines with `Also read` for pages the script did not find by itself.
 */
export function evidenceRequest(body: string): EvidenceRequest {
	const values = (name: string) =>
		[...body.matchAll(new RegExp(`^- \\*\\*${name}:\\*\\*[ \\t]*(.+?)[ \\t]*\\r?$`, 'gm'))].map(
			(match) => match[1].replace(/^<(.*)>$/, '$1')
		);
	return {
		website: publicUrl(values('Website')[0] ?? ''),
		also: values('Also read').flatMap((text) => publicUrl(text) ?? []),
		municipality: values('Municipality')[0] ?? null
	};
}

/** Boio's page for a town, as docs/landlord-adapters.md spells it. */
export function boioTownUrl(town: string): string {
	const slug = town
		.toLowerCase()
		.normalize('NFD')
		.replace(/\p{M}/gu, '')
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '');
	return `https://boio.se/hyra/${slug}`;
}

type Rule = { allow: boolean; path: string };

/** The rules of robots.txt that hold for Flyttapp: its own group if there is one, else everyone's. */
export function robotsRules(text: string): Rule[] {
	const groups: { agents: string[]; rules: Rule[] }[] = [];
	let open = false;
	for (const line of text.split(/\r?\n/)) {
		const [, key, value] = /^\s*([a-z-]+)\s*:\s*([^#]*?)\s*(?:#.*)?$/i.exec(line) ?? [];
		if (!key) continue;
		const field = key.toLowerCase();
		if (field === 'user-agent') {
			// Several names in a row share the rules that follow them.
			if (!open) groups.push({ agents: [], rules: [] });
			open = true;
			groups.at(-1)?.agents.push(value.toLowerCase());
		} else if (field === 'allow' || field === 'disallow') {
			open = false;
			if (value) groups.at(-1)?.rules.push({ allow: field === 'allow', path: value });
		}
	}
	const own = groups.filter((group) => group.agents.includes('flyttapp'));
	const used = own.length > 0 ? own : groups.filter((group) => group.agents.includes('*'));
	return used.flatMap((group) => group.rules);
}

/** Whether robots.txt lets an address be read: the longest rule that fits wins, and Allow a tie. */
export function robotsAllow(rules: readonly Rule[], url: URL): boolean {
	const path = url.pathname + url.search;
	let best: Rule | null = null;
	for (const rule of rules) {
		const pattern = rule.path
			.replace(/[.+?^{}()|[\]\\]/g, '\\$&')
			.replace(/\*+/g, '.*')
			.replace(/\$(?!$)/g, '\\$');
		if (!new RegExp(`^${pattern}`).test(path)) continue;
		if (
			!best ||
			rule.path.length > best.path.length ||
			(rule.path.length === best.path.length && rule.allow)
		)
			best = rule;
	}
	return best?.allow ?? true;
}

const siteOf = (url: URL) => url.hostname.replace(/^www\./, '');

/** Whether two addresses are on one site, a subdomain of it included. */
export function sameSite(a: URL, b: URL): boolean {
	const [one, other] = [siteOf(a), siteOf(b)];
	return one === other || one.endsWith(`.${other}`) || other.endsWith(`.${one}`);
}

/** What a link seems to lead to: the vacancies, the terms, or nothing the adapter needs. */
export type LinkKind = 'vacancies' | 'terms' | null;

// A home, not an office, a garage or a page about living there already.
const OTHER_LETS = /lokal|parkering|garage|p-plats|forrad|kontor/;
const VACANCIES = /ledig|lagenhet|vakan|objekt|hyresratt|hyr-|att-hyra|sok-bostad|bostader/;
const TERMS = /villkor|integritet|gdpr|personuppgift|terms|privacy|policy|cookie|om-webbplatsen/;
const FILES = /\.(pdf|docx?|xlsx?|zip|jpe?g|png|gif|svg|webp|mp4|ics|css|js)$/i;

function linkKind(url: URL, text: string): LinkKind {
	if (FILES.test(url.pathname)) return null;
	const words = `${decodeURI(url.pathname)} ${text}`
		.toLowerCase()
		.normalize('NFD')
		.replace(/\p{M}/gu, '')
		.replace(/[\s_]+/g, '-');
	if (TERMS.test(words)) return 'terms';
	return VACANCIES.test(words) && !OTHER_LETS.test(words) ? 'vacancies' : null;
}

// A tag's attributes, whose quoted values may hold a ">" of their own.
const ATTRIBUTES = `(?:"[^"]*"|'[^']*'|[^'">])*`;
const ANCHOR = new RegExp(`<a\\s(${ATTRIBUTES})>([\\s\\S]*?)</a>`, 'gi');
const TAG = new RegExp(`<${ATTRIBUTES}>`, 'g');

/** The folder a page is in: homes in one list share it, so a few of them are enough. */
export function folderOf(url: URL): string {
	return url.origin + url.pathname.replace(/[^/]*\/?$/, '');
}

export type EvidenceLink = { url: URL; text: string; kind: LinkKind; sameSite: boolean };

/** The links of a page, each address once, in the page's order. */
export function pageLinks(html: string, page: URL): EvidenceLink[] {
	const links = new Map<string, EvidenceLink>();
	for (const [, attributes, inner] of html.matchAll(ANCHOR)) {
		const href = /(?:^|\s)href\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(attributes);
		const url = publicUrl((href?.[1] ?? href?.[2] ?? '').replaceAll('&amp;', '&'), page.href);
		if (!url || links.has(url.href)) continue;
		const text = inner.replace(TAG, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
		let kind: LinkKind = null;
		try {
			kind = linkKind(url, text);
		} catch {
			// An address with broken escapes is not one to follow.
		}
		links.set(url.href, { url, text, kind, sameSite: sameSite(url, page) });
	}
	return [...links.values()];
}
