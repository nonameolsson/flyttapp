import { describe, expect, it } from 'vitest';
import {
	newPhotos,
	photosNotice,
	photosSay,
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
});

describe('the notice', () => {
	it('leads to the photos', () => {
		const notice = photosNotice({ language: 'sv', listing_id: 'x', count: 1 });
		expect(notice.title).toBe('1 bild från vännerna');
		expect(notice.url).toBe('/listings/x/move/memories');
	});
});
