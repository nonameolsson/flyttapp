import { describe, expect, it } from 'vitest';
import { daySays, lasted, numbersSay, parseRecapForm, recapOf } from './move-recap.ts';
import type { RecapNumbers, RecapPhoto } from './supabase/database.types.ts';

const at = (
	id: string,
	time: string | null,
	day = 0,
	when: 'before' | 'move' | 'after' = 'move'
): RecapPhoto =>
	time === null ? { id, day: null, time: null, when: null } : { id, day, time, when };
const numbers = (some: Partial<RecapNumbers> = {}): RecapNumbers => ({
	boxes: null,
	rooms: null,
	pieces: null,
	minutes: null,
	first: null,
	half: null,
	last: null,
	...some
});
/** "first a,b last" for each day. */
const told = ({ days }: ReturnType<typeof recapOf>) =>
	days.map(({ day, items }) => [
		day,
		items
			.map((item) =>
				item.kind === 'moment' ? item.moment : item.photos.map(({ id }) => id).join(',')
			)
			.join(' ')
	]);

describe('recapOf', () => {
	it('puts the moments between the photos', () => {
		const photos = [at('a', '08:00'), at('b', '09:30'), at('c', '10:00'), at('d', '17:00')];
		const recap = recapOf(
			photos,
			null,
			numbers({
				first: { day: 0, time: '09:00', when: 'move' },
				last: { day: 0, time: '16:00', when: 'move' }
			})
		);
		expect(recap.cover?.id).toBe('a');
		expect(told(recap)).toEqual([[1, 'first b,c last d']]);
	});

	it('takes the cover out of the day, and the first photo when it is gone', () => {
		const photos = [at('a', '08:00'), at('b', '09:00')];
		expect(told(recapOf(photos, 'b', null))).toEqual([[1, 'a']]);
		expect(recapOf(photos, 'gone', null).cover?.id).toBe('a');
	});

	it('counts only the days there is something from, and has photos without a time last', () => {
		const photos = [at('a', '08:00'), at('b', '09:00', 1), at('c', '09:00', 4), at('d', null)];
		expect(told(recapOf(photos, 'a', null))).toEqual([
			// The cover is from day 1.
			[2, 'b'],
			[3, 'c'],
			[null, 'd']
		]);
	});

	it('never calls a day before or after the move one of its days', () => {
		const photos = [
			at('a', '18:00', -7, 'before'),
			at('b', '19:00', -6, 'before'),
			at('c', '09:00'),
			at('d', '10:00'),
			at('e', '12:00', 20, 'after')
		];
		const { days } = recapOf(photos, 'c', null);
		expect(days.map((day) => daySays(day, days, 'sv'))).toEqual([
			'Före flytten',
			'Flytten',
			'Efter flytten'
		]);
		expect(days[0].items).toHaveLength(1);
	});

	it('keeps the number of a day when the cover is all there is from the first', () => {
		const photos = [at('a', '08:00'), at('b', '09:00', 1), at('c', null)];
		const { days } = recapOf(photos, 'a', null);
		expect(days.map((day) => daySays(day, days, 'en'))).toEqual(['Day 2', 'More photos']);
		expect(daySays(days[0], [days[0]], 'sv')).toBe('');
	});

	it('is empty without photos and ticks', () => {
		expect(recapOf([], null, null)).toEqual({ cover: null, days: [] });
	});
});

describe('numbersSay', () => {
	it('leaves out what is not known', () => {
		expect(numbersSay(null, 'sv')).toEqual([]);
		expect(numbersSay(numbers(), 'sv')).toEqual([]);
		expect(numbersSay(numbers({ boxes: 1, rooms: 1, minutes: 505 }), 'sv')).toEqual([
			{ figure: '1', what: 'låda' },
			{ figure: '1', what: 'rum' },
			{ figure: '8 tim 25 min', what: 'från det första ut till det sista in' }
		]);
	});

	it('says whole hours and minutes alone', () => {
		expect(lasted(120, 'en')).toBe('2 h');
		expect(lasted(45, 'en')).toBe('45 min');
	});
});

describe('parseRecapForm', () => {
	const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
	const form = (fields: Record<string, string>, photos = [id(1), id(2)]) => {
		const data = new FormData();
		for (const photo of photos) data.append('photo', photo);
		for (const [name, value] of Object.entries(fields)) data.set(name, value);
		return data;
	};

	it('reads the form', () => {
		const parsed = parseRecapForm(
			form({
				cover: id(2),
				greeting: ' Tack!\r\nVi ',
				language: 'en',
				numbers: 'on',
				checked: 'on'
			})
		);
		expect(parsed).toEqual({
			ok: true,
			values: {
				photos: [id(1), id(2)],
				cover: id(2),
				greeting: 'Tack!\nVi',
				language: 'en',
				numbers: true
			}
		});
	});

	it('asks for a photo, a look through them and a shorter greeting', () => {
		const problem = (data: FormData) => {
			const parsed = parseRecapForm(data);
			return parsed.ok ? null : parsed.problem;
		};
		expect(problem(form({ checked: 'on' }, []))).toBe('photos');
		expect(problem(form({ checked: 'on' }, ['../x']))).toBe('photos');
		expect(problem(form({}))).toBe('checked');
		expect(problem(form({ checked: 'on', greeting: 'x'.repeat(1001) }))).toBe('greeting');
	});

	it('has no cover that is not on the page', () => {
		expect(parseRecapForm(form({ cover: id(3), checked: 'on' })).values.cover).toBeNull();
	});
});
