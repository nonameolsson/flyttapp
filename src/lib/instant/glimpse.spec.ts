import { describe, expect, it } from 'vitest';
import { glimpseOf, homeIdOf } from './glimpse.ts';

const id = 'aaaaaaaa-0000-0000-0000-000000000001';
const home = {
	id,
	title: null,
	address: 'Storgatan 3',
	type: 'apartment',
	image: 'https://example.com/a.jpg',
	rent_sek: 8000,
	rooms: 2
};

describe('homeIdOf', () => {
	it('is only for a home’s own page', () => {
		expect(homeIdOf(`/listings/${id}`)).toBe(id);
		expect(homeIdOf(`/listings/${id}/viewing`)).toBeNull();
		expect(homeIdOf('/listings/new')).toBeNull();
	});
});

describe('glimpseOf', () => {
	it('finds the home in Hitta and in På gång', () => {
		const found = glimpseOf({ listings: [{ ...home, area: 'Centrum', size_m2: 55 }] }, id);
		expect(found).toMatchObject({ address: 'Storgatan 3', area: 'Centrum', rent: 8000, size: 55 });
		expect(glimpseOf({ homes: [{ ...home, status: 'saved' }] }, id)).toMatchObject({
			image: home.image,
			size: undefined
		});
	});

	it('leaves the photo out where the home’s page does not open with it', () => {
		expect(glimpseOf({ homes: [{ ...home, status: 'applied' }] }, id)?.image).toBeNull();
	});

	it('finds the home of a notification, and the name of a compared one', () => {
		const notifications = [
			{ listing_id: null, listing: null },
			{ listing_id: id, listing: home }
		];
		expect(glimpseOf({ notifications }, id)).toMatchObject({ id, rent: 8000 });
		const columns = [{ id, name: 'Storgatan 3', area: 'Centrum', image: null }];
		expect(glimpseOf({ columns }, id)).toMatchObject({ address: 'Storgatan 3', rent: undefined });
	});

	it('is nothing when the page knows too little', () => {
		expect(glimpseOf({}, id)).toBeNull();
		expect(glimpseOf({ homes: [{ id }] }, id)).toBeNull();
		expect(glimpseOf({ listings: [home] }, 'b')).toBeNull();
	});
});
