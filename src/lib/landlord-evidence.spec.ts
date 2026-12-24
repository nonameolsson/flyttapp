import { describe, expect, it } from 'vitest';
import {
	boioTownUrl,
	evidenceRequest,
	folderOf,
	isPublicAddress,
	issueOfBranch,
	pageLinks,
	publicUrl,
	robotsAllow,
	robotsRules,
	sameSite
} from './landlord-evidence.ts';

const at = (path: string) => new URL(path, 'https://exempel.example');

describe('issueOfBranch', () => {
	it('reads the issue off a Nightjar branch, and nothing off any other', () => {
		expect(issueOfBranch('factory/45-landlord-adapter-exempel\n')).toBe(45);
		expect(issueOfBranch('factory/45')).toBe(45);
		expect(issueOfBranch('main')).toBeNull();
		expect(issueOfBranch('claude/45-something')).toBeNull();
		// A detached worktree has no branch.
		expect(issueOfBranch('')).toBeNull();
	});
});

describe('evidenceRequest', () => {
	it('reads the website, the town and the pages a person added', () => {
		const body = [
			'- **Municipality:** Exempelstad',
			'- **Website:** <https://exempel.example>\r',
			'- **Also read:** https://portal.example/lediga',
			'- **Also read:** not an address'
		].join('\n');
		expect(evidenceRequest(body)).toEqual({
			website: at('/'),
			also: [new URL('https://portal.example/lediga')],
			municipality: 'Exempelstad'
		});
	});
});

describe('addresses it may read', () => {
	it('refuses this machine, its network and odd ports', () => {
		expect(publicUrl('https://exempel.example/a#b')?.href).toBe('https://exempel.example/a');
		for (const text of [
			'http://localhost/',
			'http://router.local/',
			'https://exempel.example:8443/',
			'https://user:pass@exempel.example/',
			'file:///etc/passwd',
			'javascript:alert(1)'
		])
			expect(publicUrl(text), text).toBeNull();
	});

	it('knows a public address from a private one', () => {
		for (const address of ['192.0.78.1', '100.20.0.1', '172.15.0.1', '2a00:1450::1'])
			expect(isPublicAddress(address), address).toBe(true);
		for (const address of [
			'127.0.0.1',
			'10.1.2.3',
			'172.16.0.1',
			'192.168.1.1',
			'169.254.169.254',
			'100.64.0.1',
			'0.0.0.0',
			'::1',
			'fe80::1',
			'fd00::1',
			'::ffff:127.0.0.1'
		])
			expect(isPublicAddress(address), address).toBe(false);
	});
});

describe('robots.txt', () => {
	it('uses the longest rule of the group for everyone', () => {
		const rules = robotsRules(
			[
				'User-agent: OtherBot',
				'Disallow: /',
				'',
				'User-agent: *',
				'Disallow: /api/ # data',
				'Allow: /api/public',
				'Disallow: /*.pdf$',
				'Disallow:'
			].join('\n')
		);
		expect(robotsAllow(rules, at('/lediga'))).toBe(true);
		expect(robotsAllow(rules, at('/api/homes'))).toBe(false);
		expect(robotsAllow(rules, at('/api/public/homes'))).toBe(true);
		expect(robotsAllow(rules, at('/a/b.pdf'))).toBe(false);
		expect(robotsAllow(rules, at('/a/b.pdf?x=1'))).toBe(true);
	});

	it('prefers a group of its own, which several names can share', () => {
		const rules = robotsRules(
			'User-agent: *\nDisallow:\n\nUser-agent: Other\nUser-agent: Flyttapp\nDisallow: /'
		);
		expect(robotsAllow(rules, at('/lediga'))).toBe(false);
	});

	it('allows everything when there are no rules', () => {
		expect(robotsAllow(robotsRules(''), at('/'))).toBe(true);
	});
});

describe('pageLinks', () => {
	const page = at('/start');
	const kinds = (html: string) => pageLinks(html, page).map((link) => [link.url.href, link.kind]);

	it('tells vacancies and terms from the rest, each address once', () => {
		expect(
			kinds(`
				<a class="[&>svg]:w-4" href="/lediga-l%C3%A4genheter">Visa</a>
				<a href='/lediga-l%C3%A4genheter#top'>Visa igen</a>
				<a href="/sida/7"><b>Lediga</b> bostäder</a>
				<a href="/lediga-lokaler">Lediga lokaler</a>
				<a href="/gdpr">Så hanterar vi uppgifter</a>
				<a href="/villkor.pdf">Villkor</a>
				<a href="/kontakt">Kontakt</a>
				<a href="mailto:a@exempel.example">Mejla</a>`)
		).toEqual([
			['https://exempel.example/lediga-l%C3%A4genheter', 'vacancies'],
			['https://exempel.example/sida/7', 'vacancies'],
			['https://exempel.example/lediga-lokaler', null],
			['https://exempel.example/gdpr', 'terms'],
			['https://exempel.example/villkor.pdf', null],
			['https://exempel.example/kontakt', null]
		]);
	});

	it('keeps the words of a link and says whether it leaves the site', () => {
		const [own, other] = pageLinks(
			'<a href="https://marknad.exempel.example/lediga"><span title="a>b">Lediga</span> hem</a><a href="https://portal.example/%E0%A4%A">Ledigt</a>',
			page
		);
		expect(own).toMatchObject({ text: 'Lediga hem', sameSite: true });
		// An address with a broken escape is listed, never followed.
		expect(other).toMatchObject({ sameSite: false, kind: null });
	});
});

it('tells sites and folders apart', () => {
	expect(sameSite(at('/'), new URL('https://www.exempel.example/a'))).toBe(true);
	expect(sameSite(at('/'), new URL('https://annatexempel.example/'))).toBe(false);
	expect(folderOf(at('/lediga/hem-1/'))).toBe('https://exempel.example/lediga/');
	expect(folderOf(at('/lediga/hem-2?a=1'))).toBe('https://exempel.example/lediga/');
});

it('spells a town as Boio does', () => {
	expect(boioTownUrl('Västra Åmål')).toBe('https://boio.se/hyra/vastra-amal');
});
