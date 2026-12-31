import { describe, expect, it } from 'vitest';
import {
	changeNotices,
	changePushes,
	changeText,
	changesHeld,
	earlierRent,
	netChanges,
	recentChange,
	rentLoweredBy,
	markSince,
	type ChangedHome,
	type HomeChange
} from './home-changes';

/** Intl puts no-break spaces in numbers. */
const plain = (text: string) => text.replace(/[\u00a0\u202f]/g, ' ');

const TZ = 'Europe/Stockholm';
let count = 0;
function change(
	field: HomeChange['field'],
	old_value: string,
	new_value: string | null,
	changed_at = '2027-01-10T09:00:00Z'
): HomeChange {
	count += 1;
	return { id: `change-${count}`, field, old_value, new_value, changed_at };
}

function home(changes: HomeChange[], address = 'Påhittegatan 4'): ChangedHome {
	return {
		listing: {
			id: `home-${address}`,
			title: null,
			address,
			area: 'Exempelby',
			rent_sek: 9200,
			rooms: 3
		},
		changes
	};
}

describe('netChanges', () => {
	it('tells several changes of one value as one, from first to last', () => {
		const net = netChanges([
			change('rent_sek', '9500', '9200', '2027-01-11T09:00:00Z'),
			change('rent_sek', '9800', '9500', '2027-01-10T09:00:00Z')
		]);
		expect(net).toHaveLength(1);
		expect(net[0]).toMatchObject({ old_value: '9800', new_value: '9200' });
	});

	it('leaves out a value that ended where it began', () => {
		expect(
			netChanges([
				change('rent_sek', '9800', '9500', '2027-01-10T09:00:00Z'),
				change('rent_sek', '9500', '9800', '2027-01-10T10:00:00Z')
			])
		).toEqual([]);
	});

	it('puts a sooner last day first, then a lowered rent, that the home is back, and later days', () => {
		const net = netChanges([
			change('available_from', '2027-02-01', '2027-03-01'),
			change('closes_at', '2027-01-20', '2027-01-25'),
			change('rent_sek', '9800', '9200'),
			change('returned', '2027-01-05T09:00:00Z', null)
		]);
		expect(net.map((c) => c.field)).toEqual([
			'rent_sek',
			'returned',
			'closes_at',
			'available_from'
		]);
		const sooner = change('closes_at', '2027-01-25', '2027-01-20');
		expect(netChanges([change('rent_sek', '9800', '9200'), sooner])[0]).toEqual(sooner);
	});
});

describe('changeText', () => {
	it('says a lowered and a raised rent', () => {
		expect(plain(changeText(change('rent_sek', '9800', '9200'), 'sv', TZ))).toBe(
			'Hyran sänkt från 9 800 till 9 200 kr'
		);
		expect(plain(changeText(change('rent_sek', '9200', '9800'), 'en', TZ))).toBe(
			'Rent raised from SEK 9,200 to SEK 9,800'
		);
	});

	it('gives the years only when they differ', () => {
		expect(plain(changeText(change('closes_at', '2027-01-20', '2027-01-25'), 'en', TZ))).toBe(
			'More time to apply: until 25 Jan, was 20 Jan'
		);
		expect(plain(changeText(change('available_from', '2026-12-01', '2027-02-01'), 'en', TZ))).toBe(
			'Later move-in: 1 Feb 2027, was 1 Dec 2026'
		);
	});
});

describe('changeNotices', () => {
	it('makes one notice of a home, starting with its street', () => {
		const [notice, ...rest] = changeNotices(
			[home([change('rent_sek', '9800', '9200'), change('closes_at', '2027-01-20', '2027-01-25')])],
			'en',
			TZ
		);
		expect(rest).toEqual([]);
		expect(notice).toMatchObject({
			title: 'Rent lowered from SEK\u00a09,800 to SEK\u00a09,200',
			body: 'Påhittegatan 4, Exempelby · 3 rooms. More time to apply: until 25\u00a0Jan, was 20\u00a0Jan',
			url: '/listings/home-Påhittegatan 4',
			kind: 'listing_change'
		});
	});
});

it('ends each sentence with one full stop, also after a shortened Swedish month', () => {
	const [notice] = changeNotices(
		[
			home([
				change('rent_sek', '9800', '9200'),
				change('closes_at', '2027-01-20', '2027-01-25'),
				change('available_from', '2027-02-01', '2027-03-01')
			])
		],
		'sv',
		TZ
	);
	expect(plain(notice.body)).toContain(
		'3 rum. Mer tid att söka: till 25 jan., var 20 jan. Inflyttning senare: 1 mars, var 1 feb.'
	);
	expect(notice.body).not.toContain('..');
});

describe('changePushes', () => {
	const homes = [
		home([change('returned', '2027-01-05T09:00:00Z', null)], 'Agatan 1'),
		home([change('closes_at', '2027-01-20', '2027-01-25')], 'Bgatan 2'),
		home([change('rent_sek', '9800', '9200')], 'Cgatan 3'),
		home([change('available_from', '2027-02-01', '2027-03-01')], 'Dgatan 4')
	];

	it('pushes up to three homes one by one', () => {
		expect(changePushes(homes.slice(0, 3), 'sv', TZ)).toHaveLength(3);
	});

	it('makes more one push, the most urgent first', () => {
		const pushes = changePushes(homes, 'en', TZ);
		expect(pushes).toHaveLength(1);
		expect(pushes[0]).toMatchObject({
			title: '4 of your homes have changed',
			url: '/notifications'
		});
		expect(pushes[0].body.split('\n')).toEqual([
			'Cgatan 3: Rent lowered from SEK\u00a09,800 to SEK\u00a09,200',
			'Agatan 1: Listed again, had been gone since 5\u00a0Jan',
			'And 2 more.'
		]);
	});
});

describe('changesHeld', () => {
	it('follows the quiet hours in the member’s time zone', () => {
		const preferences = {
			quiet_hours_start: '22:00:00',
			quiet_hours_end: '07:00:00',
			time_zone: 'Europe/Stockholm'
		};
		expect(changesHeld(preferences, new Date('2027-01-05T22:00:00Z'))).toBe(true);
		expect(changesHeld(preferences, new Date('2027-01-05T12:00:00Z'))).toBe(false);
	});
});

describe('earlierRent', () => {
	const now = new Date('2027-01-15T12:00:00Z');
	const lowered = change('rent_sek', '9800', '9200', '2027-01-10T09:00:00Z');

	it('is the rent before the change', () => {
		const earlier = earlierRent([lowered], 9200, now);
		expect(earlier).toEqual({
			from: 9800,
			to: 9200,
			at: lowered.changed_at,
			since: lowered.changed_at
		});
		expect(rentLoweredBy(earlier)).toBe(600);
	});

	it('counts several changes within 14 days as one', () => {
		const first = change('rent_sek', '10000', '9800', '2027-01-05T09:00:00Z');
		expect(earlierRent([lowered, first], 9200, now)).toEqual({
			from: 10000,
			to: 9200,
			at: lowered.changed_at,
			since: first.changed_at
		});
	});

	it('is no lowered rent when a larger raise came just before', () => {
		const raised = change('rent_sek', '9000', '9800', '2027-01-05T09:00:00Z');
		expect(rentLoweredBy(earlierRent([raised, lowered], 9200, now))).toBeNull();
	});

	it('is the latest step once all of them are older', () => {
		const first = change('rent_sek', '10000', '9800', '2027-01-05T09:00:00Z');
		expect(earlierRent([first, lowered], 9200, new Date('2027-03-01T12:00:00Z'))).toMatchObject({
			from: 9800
		});
	});

	it('says nothing when the rent is back, or comes from somewhere else', () => {
		const back = change('rent_sek', '9200', '9800', '2027-01-12T09:00:00Z');
		expect(earlierRent([lowered, back], 9800, now)).toBeNull();
		expect(earlierRent([lowered], 9400, now)).toBeNull();
		expect(earlierRent([lowered], null, now)).toBeNull();
		expect(earlierRent([], 9200, now)).toBeNull();
	});
});

describe('recentChange', () => {
	const now = new Date('2027-01-20T12:00:00Z');
	const moved = change('closes_at', '2027-01-20', '2027-01-25', '2027-01-10T09:00:00Z');

	it('is the latest change of the day the page shows', () => {
		const earlier = change('closes_at', '2027-01-18', '2027-01-20', '2027-01-08T09:00:00Z');
		expect(recentChange([earlier, moved], 'closes_at', '2027-01-25', now)).toBe(moved);
	});

	it('says nothing once it is old, or the page shows another day', () => {
		expect(
			recentChange([moved], 'closes_at', '2027-01-25', new Date('2027-01-25T12:00:00Z'))
		).toBeNull();
		expect(recentChange([moved], 'closes_at', '2027-01-30', now)).toBeNull();
		expect(recentChange([moved], 'available_from', '2027-01-25', now)).toBeNull();
	});

	it('tells that a home is back', () => {
		const back = change('returned', '2027-01-05T09:00:00Z', null, '2027-01-15T09:00:00Z');
		expect(recentChange([back], 'returned', null, now)).toBe(back);
	});
});

it('marks a change for 14 days', () => {
	expect(markSince(new Date('2027-01-20T12:00:00Z'))).toBe('2027-01-06T12:00:00.000Z');
});
