import { describe, expect, it, vi } from 'vitest';
import { sollentunahem, sveafastigheter, telgeBostader } from './rental-object-landlords.ts';
import { isForEveryone, type RentalObject } from './rental-object-list.ts';

// Made-up vacancies in the shape the landlords' lists have.
const home = (fields: Partial<RentalObject> = {}): RentalObject => ({
	Id: 'A-1',
	Adress1: 'Påhittade gatan 1',
	Adress3: 'Exempelby',
	AreaName: 'Nacka',
	TotalCost: 9100,
	NoOfRooms: 2,
	Size: 55,
	ObjectGroupName: 'Lägenhet',
	ObjectTypeName: '2 rum och kök',
	ObjectProperties: [],
	Latitude: 59.3,
	Longitude: 18.1,
	...fields
});

const answering = (homes: unknown[]) =>
	vi.fn(() => Promise.resolve(Response.json({ status: 'success', data: JSON.stringify(homes) })));

const area = (name: string, landlords: string[], municipality?: string) => ({
	name,
	qasaArea: null,
	landlords,
	municipality
});

describe('homes only some may rent', () => {
	it.each([
		{ ObjectTypeName: '1 rum och kök, ung' },
		{ ObjectTypeName: '1 rum student' },
		{ ObjectTypeName: 'Trygghetsboende 2 rok' },
		{ ObjectProperties: [{ TextWeb: 'Ungdom 18-29 år' }] },
		{ ObjectProperties: [{ TextWeb: 'Ungdomsbostad' }] },
		{ ObjectProperties: [{ TextWeb: 'Senior 70+' }] },
		{ ObjectProperties: [{ TextWeb: '65+ boende' }] },
		{ ObjectProperties: [{ TextWeb: 'Bostadstyp: Seniorlägenhet' }] },
		{ ShowResidentOnly: true }
	])('are recognised: %o', (fields) => {
		expect(isForEveryone(home(fields))).toBe(false);
	});

	it('are not mistaken for ordinary ones', () => {
		expect(isForEveryone(home({ ObjectProperties: [{ TextWeb: 'Ungefär 55 kvm' }] }))).toBe(true);
	});
});

describe('Telge Bostäder and Sollentunahem', () => {
	it('run for areas that turned them on, once for all', () => {
		expect(telgeBostader.keyFor(area('Södertälje', ['telge_bostader']))).toBe('telge_bostader');
		expect(telgeBostader.keyFor(area('Södertälje', []))).toBeNull();
	});

	it('leave out youth homes and say when lots are drawn', async () => {
		const fetcher = answering([
			home({ Id: 'A', ShowRandomSort: true }),
			home({ Id: 'B' }),
			home({ Id: 'C', ObjectTypeName: '1 rum och kök, ung' })
		]);
		const found = await telgeBostader.fetchListings('telge_bostader', fetcher);
		expect(found.map((l) => l.external_id)).toEqual(['A', 'B']);
		expect(found[0].description).toContain('BoLotto');
		expect(found[1].description).not.toContain('BoLotto');
		expect(found[0].url).toBe('https://kundportal.telge.se/ledigt/detalj/id/A');
	});

	it('read the balcony and garden from the properties, and not a missing one', async () => {
		const found = await sollentunahem.fetchListings(
			'sollentunahem',
			answering([
				home({ Id: 'A', ObjectProperties: [{ TextWeb: 'Inglasad balkong' }] }),
				home({ Id: 'B', ObjectProperties: [{ TextWeb: 'Balkong finns ej' }] }),
				home({
					Id: 'C',
					ObjectProperties: [{ TextWeb: 'Fransk balkong' }, { TextWeb: 'Uteplats' }]
				})
			])
		);
		expect(found.map((l) => [l.balcony, l.garden])).toEqual([
			[true, null],
			[null, null],
			[null, true]
		]);
	});

	it('ask to be left alone on HTTP 429', async () => {
		const fetcher = () => Promise.resolve(new Response('', { status: 429 }));
		await expect(sollentunahem.fetchListings('sollentunahem', fetcher)).rejects.toThrow('429');
	});
});

describe('Sveafastigheter', () => {
	it('runs once per municipality', () => {
		const on = ['sveafastigheter'];
		expect(sveafastigheter.keyFor(area('Rimbo', on, 'Norrtälje'))).toBe('norrtälje');
		expect(sveafastigheter.keyFor(area('Nacka', on))).toBe('nacka');
		expect(sveafastigheter.keyFor(area('Nacka', []))).toBeNull();
	});

	it('gives each municipality its homes from one request', async () => {
		const fetcher = answering([home({ Id: 'A' }), home({ Id: 'B', AreaName: 'Haninge' })]);
		const nacka = await sveafastigheter.fetchListings('nacka', fetcher);
		const haninge = await sveafastigheter.fetchListings('haninge', fetcher);
		expect(nacka.map((l) => l.external_id)).toEqual(['A']);
		expect(haninge.map((l) => l.external_id)).toEqual(['B']);
		expect(nacka[0].description).toContain('HomeQ');
		expect(fetcher).toHaveBeenCalledTimes(1);
	});
});
