import { describe, expect, it } from 'vitest';
import {
	goesSoon,
	leftOut,
	newPhotos,
	notArrived,
	photosNotice,
	photosSay,
	recapAsks,
	photosTakeRow,
	savedPhotos,
	sending,
	type MovePhoto
} from './memories.ts';

const photo = (id: string, more: Partial<MovePhoto> = {}): MovePhoto => ({
	id,
	link_id: null,
	from_friend: true,
	uploaded_by: null,
	taken_at: null,
	saved_at: null,
	created_at: `2027-01-17T10:00:0${id}+00:00`,
	...more
});

describe('the order of photos', () => {
	const saved_at = '2027-01-18T10:00:00+00:00';
	it('puts what is kept in the order of the day, and what has no time last', () => {
		const photos = [
			photo('1', { saved_at }),
			photo('2', { saved_at, taken_at: '2027-01-16T15:00:00+00:00' }),
			photo('3', { saved_at, taken_at: '2027-01-16T09:00:00+00:00' }),
			photo('4')
		];
		expect(savedPhotos(photos).map(({ id }) => id)).toEqual(['3', '2', '1']);
	});

	it('groups what is new by link', () => {
		const photos = [
			photo('1', { link_id: 'a' }),
			photo('2', { link_id: 'b' }),
			photo('3', { link_id: 'a' }),
			photo('4', { link_id: 'a', saved_at })
		];
		expect(newPhotos(photos).map(({ link, photos }) => [link, photos.map(({ id }) => id)])).toEqual(
			[
				['a', ['1', '3']],
				['b', ['2']]
			]
		);
	});
});

describe('sending', () => {
	const move = { on: true, first: '2027-01-16', last: '2027-01-17', links: ['2027-01-24'] };
	it('goes on from the first day until the link ends', () => {
		expect(sending({ ...move, today: '2027-01-15' })).toEqual({
			state: 'ahead',
			from: '2027-01-16'
		});
		expect(sending({ ...move, today: '2027-01-16' })).toEqual({
			state: 'now',
			until: '2027-01-24'
		});
		expect(sending({ ...move, today: '2027-01-25' })).toEqual({ state: 'none' });
	});
	it('ends two weeks after the move however long the link works', () => {
		const long = { ...move, links: ['2027-06-01', '2027-01-20'] };
		expect(sending({ ...long, today: '2027-01-31' })).toEqual({
			state: 'now',
			until: '2027-01-31'
		});
		expect(sending({ ...long, today: '2027-02-01' })).toEqual({ state: 'over' });
	});
	it('is off when the household does not want them', () => {
		expect(sending({ ...move, on: false, today: '2027-01-16' })).toEqual({ state: 'off' });
	});
});

describe('the row on Flytten', () => {
	it('takes the place of the helpers the day after the move, when there is something', () => {
		const some = { fresh: 2, saved: 0 };
		const none = { fresh: 0, saved: 0 };
		expect(photosTakeRow(some, '2027-01-17', '2027-01-17', true)).toBe(false);
		expect(photosTakeRow(some, '2027-01-17', '2027-01-18', true)).toBe(true);
		expect(photosTakeRow(none, '2027-01-17', '2027-01-18', true)).toBe(false);
		expect(photosTakeRow(none, '2027-01-17', '2027-01-22', false)).toBe(true);
		expect(photosTakeRow(none, '2027-01-17', '2027-02-17', false)).toBe(false);
		expect(photosTakeRow({ fresh: 0, saved: 1 }, '2027-01-17', '2028-01-17', false)).toBe(true);
	});
	it('says what waits first', () => {
		expect(photosSay({ fresh: 3, saved: 1 })).toBe('3 nya att titta på · 1 sparad');
		expect(photosSay({ fresh: 0, saved: 0 })).toBe('Inga bilder än');
	});

	it('offers the page to share once all is looked at, and says when its link ends', () => {
		const some = { fresh: 0, saved: 2 };
		expect(recapAsks({ fresh: 1, saved: 2 }, null, '2031-05-01')).toBeNull();
		expect(recapAsks({ fresh: 0, saved: 0 }, null, '2031-05-01')).toBeNull();
		expect(recapAsks(some, null, '2031-05-01')).toEqual({ what: 'make' });
		expect(recapAsks(some, '2031-05-30', '2031-05-01')).toBeNull();
		expect(recapAsks(some, '2031-05-30', '2031-05-25')).toEqual({ what: 'ends', on: '2031-05-30' });
		expect(recapAsks(some, '2031-05-30', '2031-05-31')).toBeNull();
	});
});

describe('the notice', () => {
	it('leads to the photos', () => {
		const notice = photosNotice({ language: 'sv', listing_id: 'x', count: 1 });
		expect(notice.title).toBe('1 bild från vännerna');
		expect(notice.url).toBe('/listings/x/move/memories');
	});
});

describe('photos on their way', () => {
	const state = { failed: true, answered: false, busy: false, full: false };
	const options = { locale: 'en' } as const;
	const says = (sent: number, waiting: number, more: Partial<typeof state> = {}) =>
		notArrived({ sent, waiting, state: { ...state, ...more } }, options);

	it('says how many are there when some are, whatever the reason', () => {
		for (const more of [{}, { answered: true }, { answered: true, busy: true }, { full: true }])
			expect(says(12, 8, more)).toMatch(/^12 of 20 photos have arrived\./);
	});

	it('speaks of one photo as one', () => {
		expect(says(0, 1)).toMatch(/^The photo has/);
		expect(says(0, 1, { answered: true })).toMatch(/^The photo has/);
		expect(says(0, 2)).toMatch(/^The photos have/);
	});

	it('is silent while they are sent and when all are there', () => {
		expect(says(3, 2, { failed: false })).toBe('');
		expect(says(3, 0)).toBe('');
	});

	it('says which of a pick were left out', () => {
		expect(leftOut({ over: 6, max: 30, unreadable: 0 }, options)).toMatch(/last 6/);
		expect(leftOut({ over: 1, max: 30, unreadable: 1 }, options)).toMatch(/last one.*One of/);
		expect(leftOut({ over: 0, max: 30, unreadable: 0 }, options)).toBe('');
	});
});

describe('when what is not saved goes away', () => {
	const at = (today: string, fresh = 2) => goesSoon({ fresh, saved: 1 }, '2027-01-16', today);
	it('is said the last ten days, and is late the last three', () => {
		expect(at('2027-02-04')).toBeNull();
		expect(at('2027-02-05')).toEqual({ on: '2027-02-15', late: false });
		expect(at('2027-02-12')).toEqual({ on: '2027-02-15', late: true });
		expect(at('2027-02-12', 0)).toBeNull();
	});
});
