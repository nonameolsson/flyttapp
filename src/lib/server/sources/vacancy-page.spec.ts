import { describe, expect, it, vi } from 'vitest';
import {
	findAddress,
	pageBlocks,
	pageFingerprint,
	pageText,
	MAX_PAGE_TEXT,
	parseVacancyPage,
	vacancyPageAdapter
} from './vacancy-page.ts';

// A made-up vacancy page in the shape a site builder produces: one <p> per
// home, inside nested layout <div>s, with a menu and scripts around it.
const PAGE = `<!doctype html><html><head><title>Lediga lägenheter</title>
<script>window.x = "10 000 kr 3 rum";</script><style>p{}</style></head><body>
<nav><ul><li><a href="/">Hem</a></li><li><a href="/lediga">Lediga lägenheter</a></li></ul></nav>
<div class="row"><div class="col"><div class="text">
<p style="font-size: 32px;"><span>Lediga lägenheter</span></p>
<p><br></p>
<p><span>2 rum och kök på Påhitte Torget 4B, 54 kvm, andra våningen. Diskmaskin, jättefint skick! 10&nbsp;300 kr i varmhyra, ledig 1 februari 2027.</span></p>
<p><span><br></span></p>
<p><span>4 rum och kök på Exempelgatan 9, 88 kvm, nära stationen. Tillgång till trädgård. 12 463 kr i varmhyra, ledig 1 mars 2027.</span></p>
<p><span>Välkomna att boka visning! Ring 0000-00 00 00.</span></p>
</div></div></div>
<footer><p>Påhitte Fastigheter, Exempelgatan 1, 3 rum kontor, 100 kr</p></footer>
</body></html>`;

const landlord = {
	id: 'pahitte_fastigheter',
	name: 'Påhitte Fastigheter',
	municipality: 'Exempelstad',
	website: 'https://pahitte.example',
	vacancy_url: 'https://pahitte.example/lediga'
};

const TODAY = new Date('2026-12-19T12:00:00Z');

describe('pageBlocks', () => {
	it('keeps the text in blocks and drops scripts, styles, navigation and footer', () => {
		const blocks = pageBlocks(PAGE);
		expect(blocks[0]).toBe('Lediga lägenheter');
		expect(blocks.join(' ')).not.toContain('window.x');
		expect(blocks).not.toContain('Hem');
		expect(blocks.join(' ')).not.toContain('kontor');
		expect(blocks.some((b) => b.includes('10 300 kr'))).toBe(true);
	});
});

describe('findAddress', () => {
	it('finds street addresses, also two-word ones', () => {
		expect(findAddress('2 rum på Påhitte Torget 4B, 54 kvm')).toBe('Påhitte Torget 4B');
		expect(findAddress('4 rum på Exempelgatan 9, 88 kvm')).toBe('Exempelgatan 9');
		expect(findAddress('Trea på Storgatan 12 A i centrum')).toBe('Storgatan 12A');
		expect(findAddress('Fin trea, 3 rum, 75 kvm')).toBeNull();
	});
});

describe('parseVacancyPage', () => {
	const listings = parseVacancyPage(PAGE, landlord, landlord.vacancy_url, TODAY);

	it('makes one listing per home paragraph', () => {
		expect(listings).toHaveLength(2);
	});

	it('reads rent, rooms, size, address and move-in date', () => {
		expect(listings[0]).toMatchObject({
			external_id: 'pahitte-torget-4b_2_54',
			url: 'https://pahitte.example/lediga',
			title: '2 rum och kök på Påhitte Torget 4B',
			address: 'Påhitte Torget 4B',
			area: 'Exempelstad',
			type: 'apartment',
			rooms: 2,
			size_m2: 54,
			rent_sek: 10300,
			available_from: '2027-02-01',
			contract_type: 'first_hand',
			images: []
		});
		expect(listings[1]).toMatchObject({
			external_id: 'exempelgatan-9_4_88',
			rooms: 4,
			size_m2: 88,
			rent_sek: 12463,
			garden: true,
			available_from: '2027-03-01'
		});
	});

	it('keeps the id when the rest of the text changes', () => {
		const edited = PAGE.replace('jättefint skick', 'nymålat');
		expect(parseVacancyPage(edited, landlord, landlord.vacancy_url, TODAY)[0].external_id).toBe(
			listings[0].external_id
		);
	});

	it('gives text without an address a stable id', () => {
		const page = '<p>Trea i centrum, 3 rum, 75 kvm, 9 000 kr i månaden.</p>';
		const [first] = parseVacancyPage(page, landlord, landlord.vacancy_url, TODAY);
		const [again] = parseVacancyPage(page, landlord, landlord.vacancy_url, TODAY);
		expect(first.external_id).toMatch(/^text-/);
		expect(again.external_id).toBe(first.external_id);
	});

	it('finds nothing on a page without vacancies', () => {
		const empty = '<p>Just nu har vi inga lediga lägenheter. Ring 0000-00 00 00.</p>';
		expect(parseVacancyPage(empty, landlord, landlord.vacancy_url, TODAY)).toEqual([]);
	});
});

describe('vacancyPageAdapter', () => {
	const adapter = vacancyPageAdapter(landlord);

	it('is named by the landlord and runs for areas that turned it on', () => {
		expect(adapter.name).toBe('pahitte_fastigheter');
		expect(
			adapter.keyFor({ name: 'Exempelstad', qasaArea: null, landlords: ['pahitte_fastigheter'] })
		).toBe('pahitte_fastigheter');
		expect(adapter.keyFor({ name: 'Exempelstad', qasaArea: null, landlords: [] })).toBeNull();
	});

	it('reads the page once with the app user agent', async () => {
		const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(PAGE));
		const listings = await adapter.fetchListings('pahitte_fastigheter', fetcher);
		expect(listings).toHaveLength(2);
		expect(fetcher).toHaveBeenCalledTimes(1);
		const [url, init] = fetcher.mock.calls[0];
		expect(url).toBe('https://pahitte.example/lediga');
		expect((init?.headers as Record<string, string>)['user-agent']).toMatch(/^Flyttapp/);
	});

	it('fails when the page answers with an error', async () => {
		const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response('', { status: 503 }));
		await expect(adapter.fetchListings('pahitte_fastigheter', fetcher)).rejects.toThrow('503');
	});

	it('keeps the fingerprint of the last read, and none after a failed one', async () => {
		const ok = vi.fn<typeof fetch>().mockResolvedValue(new Response(PAGE));
		await adapter.fetchListings('pahitte_fastigheter', ok);
		expect(adapter.fingerprint?.()).toBe(pageFingerprint(PAGE));
		expect(adapter.pageText?.()).toBe(pageText(PAGE));
		const failing = vi.fn<typeof fetch>().mockResolvedValue(new Response('', { status: 503 }));
		await expect(adapter.fetchListings('pahitte_fastigheter', failing)).rejects.toThrow();
		expect(adapter.fingerprint?.()).toBeNull();
		expect(adapter.pageText?.()).toBeNull();
	});
});

describe('pageText', () => {
	it('keeps the text outside the homes, one block per line, as written', () => {
		expect(pageText(PAGE)).toBe(
			'Lediga lägenheter\nVälkomna att boka visning! Ring 0000-00 00 00.'
		);
	});

	it('is cut to what the database keeps', () => {
		const long = `<p>${'Lång text. '.repeat(5_000)}</p>`;
		expect(pageText(long).length).toBe(MAX_PAGE_TEXT);
	});
});

describe('pageFingerprint', () => {
	const fingerprint = pageFingerprint(PAGE);

	it('changes when text outside the homes changes', () => {
		const added = PAGE.replace(
			'<p><span>Välkomna',
			'<p><span>Nyhet: en trea på Påhitte Torget blir ledig i vår, hör av dig!</span></p><p><span>Välkomna'
		);
		expect(pageFingerprint(added)).not.toBe(fingerprint);
	});

	it('stays the same when a home is edited or taken down', () => {
		expect(pageFingerprint(PAGE.replace('10&nbsp;300 kr', '10&nbsp;500 kr'))).toBe(fingerprint);
		const taken = PAGE.replace(/<p><span>4 rum och kök[^]*?<\/p>/, '');
		expect(parseVacancyPage(taken, landlord, landlord.vacancy_url, TODAY)).toHaveLength(1);
		expect(pageFingerprint(taken)).toBe(fingerprint);
	});

	it('ignores dates and times, layout, scripts and the menu', () => {
		const stamped = (stamp: string) => PAGE.replace('<p><br></p>', `<p>Uppdaterad ${stamp}</p>`);
		expect(pageFingerprint(stamped('2026-12-19 14:05'))).toBe(
			pageFingerprint(stamped('2026-12-20 08:30'))
		);
		expect(pageFingerprint(stamped('19 december 2026'))).toBe(
			pageFingerprint(stamped('3 januari 2027'))
		);
		expect(pageFingerprint(PAGE.replace('window.x = "10 000 kr 3 rum"', 'window.x = 1'))).toBe(
			fingerprint
		);
		expect(pageFingerprint(PAGE.replace('<div class="row">', '<div class="row wide">'))).toBe(
			fingerprint
		);
	});
});
