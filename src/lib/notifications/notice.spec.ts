import { describe, expect, it } from 'vitest';
import { noticeView, splitSoon, type ListedNotice, type NoticeListing } from './notice.ts';

const TZ = 'Europe/Stockholm';
const NOW = new Date('2027-01-14T09:00:00Z');

const listing = (overrides: Partial<NoticeListing> = {}): NoticeListing => ({
	address: 'Testgatan 1',
	rent_sek: null,
	available_from: null,
	closes_at: null,
	removed_at: null,
	listing_status: [],
	kept_waiting_at: null,
	listing_hidden: null,
	...overrides
});

const saved = {
	status: 'saved' as const,
	viewing_at: null,
	answer_by: null,
	changed_at: '2027-01-10T08:00:00Z'
};

const notice = (overrides: Partial<ListedNotice> = {}): ListedNotice => ({
	id: 'n1',
	kind: 'alert',
	listing_id: 'l1',
	title: 'Ny bostad: 82/100',
	body: 'Testgatan 1, Exempelstad · 9 000 kr/mån',
	url: '/listings/l1',
	created_at: '2027-01-13T09:00:00Z',
	read_at: null,
	opened_at: null,
	listing: listing(),
	change: null,
	...overrides
});

const view = (overrides: Partial<ListedNotice> = {}, now = NOW) =>
	noticeView(notice(overrides), 'sv', TZ, now);

const deadline = (closes_at: string, more: Partial<NoticeListing> = {}) => ({
	kind: 'deadline' as const,
	title: 'Sista ansökningsdag i morgon',
	listing: listing({ closes_at, listing_status: [saved], ...more })
});

describe('that the other member has rated a home', () => {
	const rated = (rated_at: string | null, more: Partial<NoticeListing> = {}) =>
		view({
			kind: 'rating',
			title: 'Sam har betygsatt Testgatan 1',
			body: 'Sätt ditt betyg, så ser ni varandras.',
			listing: listing({ rated_at, ...more })
		});

	it('is over once the reader has said their part after it, and never repeats the address', () => {
		expect(rated(null)).toMatchObject({ over: false, home: null });
		expect(rated('2027-01-12T09:00:00Z').over).toBe(false);
		expect(rated('2027-01-13T10:00:00Z').over).toBe(true);
	});
});

describe('a question whether the landlord has answered', () => {
	const applied = { ...saved, status: 'applied' as const };
	const asked = (more: Partial<NoticeListing> = {}) =>
		view({ kind: 'follow_up', listing: listing({ listing_status: [applied], ...more }) }).over;

	it('is over once the home has moved on, they have written again or they keep waiting', () => {
		expect(asked()).toBe(false);
		expect(asked({ kept_waiting_at: '2027-01-05T09:00:00Z' })).toBe(false);
		expect(asked({ kept_waiting_at: '2027-01-13T10:00:00Z' })).toBe(true);
		expect(asked({ letter_at: '2027-01-05T09:00:00Z' })).toBe(false);
		expect(asked({ letter_at: '2027-01-13T10:00:00Z' })).toBe(true);
		expect(asked({ listing_status: [{ ...applied, status: 'offered' }] })).toBe(true);
	});

	it('then says what came of it, not what to do', () => {
		const body = 'Larmgatan 3. Skriv igen, berätta vad ni fick för svar eller vänta lite till.';
		const said = (more: Partial<NoticeListing>) => {
			const { home, text } = view({
				kind: 'follow_up',
				body,
				listing: listing({ address: 'Larmgatan 3', listing_status: [applied], ...more })
			});
			return [home, text];
		};
		expect(said({})[1]).toContain('Skriv igen');
		expect(said({ letter_at: '2027-01-13T10:00:00Z' })).toEqual([
			'Larmgatan 3',
			'. Ni skrev igen 13 jan.'
		]);
		expect(said({ kept_waiting_at: '2027-01-13T10:00:00Z' })).toEqual([
			'Larmgatan 3',
			'. Ni väntar lite till.'
		]);
		expect(said({ listing_status: [{ ...applied, status: 'offered' }] })).toEqual([
			'Larmgatan 3',
			''
		]);
	});
});

describe('a change at the source', () => {
	const moved = (more: Partial<NoticeListing> = {}, now = NOW) =>
		view(
			{
				kind: 'listing_change',
				change: { field: 'closes_at', new_value: '2027-01-15' },
				listing: listing({ closes_at: '2027-01-15', listing_status: [saved], ...more })
			},
			now
		).over;

	it('is over once the last day has passed, moved again or needs no answer', () => {
		expect(moved()).toBe(false);
		expect(moved({}, new Date('2027-01-16T09:00:00Z'))).toBe(true);
		expect(moved({ closes_at: '2027-01-20' })).toBe(true);
		expect(moved({ listing_status: [{ ...saved, status: 'applied' }] })).toBe(true);
	});

	it('is over when the rent has changed again', () => {
		const rent = (rent_sek: number) =>
			view({
				kind: 'listing_change',
				change: { field: 'rent_sek', new_value: '9200' },
				listing: listing({ rent_sek, listing_status: [saved] })
			}).over;
		expect(rent(9200)).toBe(false);
		expect(rent(8900)).toBe(true);
	});
});

describe('noticeView', () => {
	it('takes the match out of a new home’s title', () => {
		expect(view()).toMatchObject({ title: 'Ny bostad', score: 82, over: false, isNew: true });
	});

	it('counts a last day from now, not from when it was sent', () => {
		expect(view(deadline('2027-01-15')).title).toBe('Sista ansökningsdag i morgon');
		expect(view(deadline('2027-01-14'))).toMatchObject({
			title: 'Sista ansökningsdag i dag',
			over: false
		});
		expect(view(deadline('2027-01-13'))).toMatchObject({ over: true, isNew: false, soon: null });
		expect(view(deadline('2027-01-13')).title).toMatch(/^Sista ansökningsdag var ons/);
	});

	it('is over once the household has applied', () => {
		const applied = { ...saved, status: 'applied' as const, changed_at: '2027-01-12T08:00:00Z' };
		expect(view(deadline('2027-01-15', { listing_status: [saved, applied] }))).toMatchObject({
			mark: 'applied',
			over: true
		});
	});

	it('follows a viewing that was moved, and says when it has been', () => {
		const booked = (viewing_at: string, changed_at: string) => ({
			status: 'viewing_booked' as const,
			viewing_at,
			answer_by: null,
			changed_at
		});
		const history = [
			booked('2027-01-14T12:00:00Z', '2027-01-11T08:00:00Z'),
			booked('2027-01-15T13:00:00Z', '2027-01-12T08:00:00Z')
		];
		const item = { kind: 'viewing' as const, listing: listing({ listing_status: history }) };
		expect(view(item)).toMatchObject({ title: 'Visning i morgon kl. 14:00', over: false });
		const after = view(item, new Date('2027-01-15T14:00:00Z'));
		expect(after.title).toMatch(/^Visningen var .* kl\. 14:00$/);
		expect(after.over).toBe(true);
	});

	it('keeps the sent title for its own day when the home no longer has a last day', () => {
		const item = { ...deadline('2027-01-15'), listing: listing() };
		expect(view(item)).toMatchObject({ over: true, soon: null });
		expect(view({ ...item, created_at: '2027-01-14T07:00:00Z' })).toMatchObject({
			title: 'Sista ansökningsdag i morgon',
			over: false
		});
	});

	it('marks homes that are out of the search', () => {
		expect(view({ listing: listing({ listing_hidden: { hidden_at: 'x' } }) })).toMatchObject({
			mark: 'hidden',
			over: true
		});
		const gone = listing({ removed_at: '2027-01-13T09:00:00Z', listing_status: [saved] });
		expect(view({ listing: gone })).toMatchObject({ mark: 'removed', over: true });
		// The notice that says so still asks for a status.
		expect(view({ kind: 'removed', listing: gone })).toMatchObject({ mark: 'saved', over: false });
	});

	it('keeps what the other member did as news, also when it ended the search for a home', () => {
		const rejected = { ...saved, status: 'rejected' as const, changed_at: '2027-01-13T08:00:00Z' };
		expect(
			view({
				kind: 'status_change',
				title: 'Nekad',
				listing: listing({ listing_status: [saved, rejected] })
			})
		).toMatchObject({ mark: 'rejected', over: false, isNew: true });
	});

	it('puts the street first, also in a body sent without it', () => {
		expect(view()).toMatchObject({ home: 'Testgatan 1', text: ', Exempelstad · 9 000 kr/mån' });
		expect(view({ body: '9 000 kr/mån · Exempelstad' })).toMatchObject({
			home: 'Testgatan 1',
			text: ' · 9 000 kr/mån · Exempelstad'
		});
		expect(view({ listing: null, body: 'A\nB' })).toMatchObject({ home: null, text: 'A\nB' });
	});

	it('is new until opened, for a week, whether it was seen or not', () => {
		expect(view({ read_at: '2027-01-13T10:00:00Z' }).isNew).toBe(true);
		expect(view({ opened_at: '2027-01-13T10:00:00Z' }).isNew).toBe(false);
		expect(view({ created_at: '2027-01-06T09:00:00Z' }).isNew).toBe(false);
	});
});

describe('splitSoon', () => {
	it('lifts out coming days, nearest first, once per home', () => {
		const views = [
			view({ id: 'a' }),
			view({ id: 'b', listing_id: 'l2', ...deadline('2027-01-16') }),
			view({ id: 'c', listing_id: 'l3', ...deadline('2027-01-14') }),
			view({ id: 'd', listing_id: 'l2', ...deadline('2027-01-16') })
		];
		const { soon, rest } = splitSoon(views);
		expect(soon.map(({ item }) => item.id)).toEqual(['c', 'b']);
		expect(rest.map(({ item, over }) => [item.id, over])).toEqual([
			['a', false],
			['d', true]
		]);
	});
});

describe('a reminder to answer an offer', () => {
	const offered = (answer_by: string | null, changed_at = '2027-01-12T08:00:00Z') => ({
		status: 'offered' as const,
		viewing_at: null,
		answer_by,
		changed_at
	});
	const reminder = (history: NoticeListing['listing_status']) => ({
		kind: 'answer' as const,
		title: 'Svara på erbjudandet senast i morgon',
		listing: listing({ listing_status: history })
	});

	it('counts the days from now, and follows a moved day', () => {
		expect(view(reminder([offered('2027-01-14')]))).toMatchObject({
			title: 'Svara på erbjudandet senast i dag',
			over: false
		});
		const moved = [offered('2027-01-15', '2027-01-13T08:00:00Z'), offered('2027-01-14')];
		expect(view(reminder(moved)).title).toBe('Svara på erbjudandet senast i morgon');
	});

	it('is over once answered, the day is taken away or it has passed', () => {
		const signed = { ...offered(null, '2027-01-13T08:00:00Z'), status: 'signed' as const };
		expect(view(reminder([signed, offered('2027-01-14')])).over).toBe(true);
		const cleared = offered(null, '2027-01-13T08:00:00Z');
		expect(view(reminder([cleared, offered('2027-01-14')])).over).toBe(true);
		expect(view(reminder([offered('2027-01-13')])).over).toBe(true);
	});
});
