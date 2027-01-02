import { describe, expect, it } from 'vitest';
import {
	addressUrl,
	answersNotice,
	boxesFirst,
	comesLater,
	INVITE_DEFAULTS,
	inviteRow,
	jobIdeas,
	jobStands,
	looksLikeAddress,
	parseJobForm,
	keptUntil,
	lastDayOf,
	looksLeftBehind,
	looksLikeCode,
	noAddress,
	parseAnswerForm,
	handsOver,
	handsSay,
	parseHeavyForm,
	partStay,
	stairs,
	stayProblem,
	staySays,
	notThen,
	wrongEnd,
	parseInviteSettings,
	settingsSay,
	showsFrom,
	showSays,
	showsToday,
	addressRule,
	changedSettings,
	parsePartForm,
	partName,
	partStands,
	partWhen,
	partWhere,
	samePeople,
	sinceYes,
	standing,
	type InvitePerson,
	whoComes,
	withRoute,
	lateNotice,
	partsToday
} from './invite.ts';

const TODAY = '2031-05-01';

function formOf(fields: Record<string, string | string[]>): FormData {
	const form = new FormData();
	for (const [name, value] of Object.entries(fields))
		for (const one of [value].flat()) form.append(name, one);
	return form;
}

function person(values: Partial<InvitePerson> & { id: string }): InvitePerson {
	return {
		name: 'Kim',
		message: null,
		note: null,
		declined: false,
		from_link: false,
		corrected: false,
		told_apart: false,
		parts: [],
		stays: {},
		moved: [],
		unconfirmed: [],
		...values
	};
}
import type { MoveThing } from './supabase/database.types.ts';

describe('a part of the move', () => {
	it('is named and placed in the language of the page', () => {
		expect(partName({ kind: 'out', name: null }, 'sv')).toBe('Flytta ut');
		expect(partName({ kind: 'out', name: null }, 'en')).toBe('Moving out');
		expect(partName({ kind: 'out', name: 'Bära hos mormor' }, 'en')).toBe('Bära hos mormor');
		expect(partWhere({ town: 'Exempelstad', floor: 3, lift: false }, 'sv')).toBe(
			'Exempelstad, våning 3, ingen hiss'
		);
		expect(partWhere({ town: null, floor: 0, lift: true }, 'en')).toBe(
			'ground floor, there is a lift'
		);
		expect(partWhere({ town: null, floor: null, lift: null }, 'sv')).toBe('');
	});

	it('says when, with the year only when it is another one', () => {
		const part = { day: '2031-05-17', starts_at: '09:00:00', ends_at: '12:00:00' };
		expect(partWhen(part, TODAY, 'sv')).toBe('lördag 17 maj, 09:00–12:00');
		expect(partWhen({ ...part, ends_at: null }, TODAY, 'sv')).toBe('lördag 17 maj, från 09:00');
		expect(partWhen({ ...part, starts_at: null, ends_at: null }, '2030-12-30', 'sv')).toBe(
			'lördag 17 maj 2031'
		);
	});

	it('says today for today', () => {
		expect(partWhen({ day: TODAY, starts_at: '09:00' }, TODAY, 'sv')).toBe('i dag, från 09:00');
	});

	it('goes between the towns they leave and come to, when it is the trip', () => {
		const none = {
			name: null,
			ends_at: null,
			starts_at: null,
			floor: null,
			lift: null,
			needed: null
		};
		const out = { ...none, kind: 'out', day: '2031-05-17', town: 'Exempelby' } as const;
		const trip = { ...none, kind: 'trip', day: '2031-05-17', town: null } as const;
		const into = { ...none, kind: 'in', day: '2031-05-18', town: 'Exempelstad' } as const;
		const where = (parts: Parameters<typeof withRoute>[0]) =>
			partWhere(withRoute(parts).find(({ kind }) => kind === 'trip') ?? trip, 'sv');
		expect(where([into, trip, out])).toBe('Från Exempelby till Exempelstad');
		expect(where([trip, out])).toBe('Från Exempelby');
		expect(where([trip, into])).toBe('Till Exempelstad');
		expect(where([trip])).toBe('');
	});

	it('looks left behind when the move is on another day than it was', () => {
		const left = (kind: 'out' | 'in' | 'clean', day: string) =>
			looksLeftBehind({ kind, day }, '2031-05-10');
		expect(left('in', '2031-05-10')).toBe(false);
		expect(left('in', '2031-05-09')).toBe(true);
		expect(left('out', '2031-05-03')).toBe(false);
		expect(left('out', '2031-05-02')).toBe(true);
		expect(left('in', '2031-05-18')).toBe(true);
		expect(left('clean', '2031-06-30')).toBe(false);
	});

	it('says how many come and how many are missing', () => {
		const say = (coming: number, needed: number | null) =>
			partStands({ coming, needed, starts_at: null, ends_at: null }, 'sv');
		expect(say(0, null)).toBe('Ingen kommer än');
		expect(say(0, 4)).toBe('4 behövs');
		expect(say(3, 4)).toBe('3 kommer, 1 till behövs');
		expect(say(4, 4)).toBe('4 kommer, det räcker');
		expect(say(2, null)).toBe('2 kommer');
	});
});

describe('part of the time', () => {
	const part = { starts_at: '09:00:00', ends_at: '15:00:00', coming: 4, needed: 4 };
	const stay = (from: string | null, until: string | null) => ({ from, until });

	it('is said only when it is not all of it', () => {
		const say = (one: ReturnType<typeof stay>) => {
			const some = partStay(part, one);
			return some && staySays(some, 'sv');
		};
		expect(say(stay(null, '12:00'))).toBe('till 12:00');
		expect(say(stay('12:00', null))).toBe('från 12:00');
		expect(say(stay('10:00', '12:00'))).toBe('10:00–12:00');
		expect(say(stay('09:00', '15:00'))).toBeNull();
		expect(say(stay('08:00', '12:00'))).toBe('till 12:00');
		expect(partStay(part, undefined)).toBeNull();
		// A part without an end: what they said is all there is.
		expect(partStay({ starts_at: null, ends_at: null }, stay('09:00', '15:00'))).toEqual(
			stay('09:00', '15:00')
		);
	});

	it('is refused backwards, and when the part is not on', () => {
		expect(stayProblem(part, stay('12:00', '12:00'))).toBe('order');
		expect(stayProblem(part, stay(null, '09:00'))).toBe('outside');
		expect(stayProblem(part, stay('15:00', null))).toBe('outside');
		expect(stayProblem(part, stay('08:00', '16:00'))).toBeNull();
		expect(stayProblem({ starts_at: null, ends_at: null }, stay('08:00', null))).toBeNull();
	});

	it('knows which end to correct, and who can not come then', () => {
		expect(wrongEnd(part, stay('16:00', null))).toBe('from');
		expect(wrongEnd(part, stay('07:00', '08:00'))).toBe('until');
		expect(wrongEnd(part, stay('13:00', '11:00'))).toBe('until');
		expect(notThen(part, stay('07:00', '08:00'))).toBe(true);
		expect(notThen(part, stay('08:00', '10:00'))).toBe(false);
		expect(notThen(part, undefined)).toBe(false);
	});

	it('gives the hands from one change to the next', () => {
		expect(handsOver(part, [])).toEqual([{ from: '09:00', until: '15:00', hands: 4 }]);
		expect(handsOver(part, [stay(null, '12:00'), stay('10:00', null)])).toEqual([
			{ from: '09:00', until: '10:00', hands: 3 },
			{ from: '10:00', until: '12:00', hands: 4 },
			{ from: '12:00', until: '15:00', hands: 3 }
		]);
		// One leaves as another comes: nothing changes.
		expect(handsOver(part, [stay(null, '12:00'), stay('12:00', null)])).toEqual([
			{ from: '09:00', until: '15:00', hands: 3 }
		]);
		// Outside the part is no help with it, as when it has been moved.
		expect(handsOver(part, [stay('16:00', '18:00')])[0].hands).toBe(3);
		expect(handsOver({ ...part, ends_at: null }, [stay(null, '12:00')])).toEqual([]);
	});

	it('says in words when there are too few', () => {
		const stays = [stay(null, '12:00')];
		expect(handsSay(part, stays, 'sv')).toEqual([
			{ text: '09:00–12:00: 4 på plats', missing: null },
			{ text: '12:00–15:00: 3 på plats', missing: '1 till behövs' }
		]);
		expect(handsSay(part, [], 'sv')).toEqual([]);
		expect(partStands({ ...part, stays }, 'sv')).toBe('4 kommer, 1 till behövs 12:00–15:00');
		expect(partStands({ ...part, coming: 3, stays }, 'sv')).toBe(
			'3 kommer, 1 till behövs 09:00–12:00, 2 till behövs 12:00–15:00'
		);
		// Who can only come at another time is no help with it.
		const off = [stay('16:00', null)];
		expect(partStands({ ...part, stays: off }, 'sv')).toBe('3 kommer, 1 till behövs');
		expect(partStands({ ...part, coming: 1, stays: off }, 'sv')).toBe('4 behövs');
		expect(partStands({ ...part, coming: 5, stays }, 'sv')).toBe('5 kommer, det räcker');
		expect(partStands({ ...part, needed: null, stays }, 'sv')).toBe('4 kommer');
	});

	it('names the homes with stairs and no lift once', () => {
		const home = { kind: 'out' as const, town: 'Exempelby', floor: 3, lift: false };
		expect(
			stairs(
				[
					home,
					{ ...home, kind: 'clean' },
					{ ...home, town: null, floor: 2 },
					{ ...home, floor: 0 },
					{ ...home, lift: true },
					{ ...home, lift: null }
				],
				'sv'
			)
		).toEqual(['våning 3 i Exempelby', 'våning 2']);
	});
});

describe('what the page leads with', () => {
	it('is the boxes from the day the carrying starts', () => {
		const parts = [
			{ kind: 'other', day: '2031-04-20' },
			{ kind: 'out', day: '2031-05-02' },
			{ kind: 'in', day: '2031-05-03' }
		] as const;
		expect(boxesFirst(parts, '2031-05-01')).toBe(false);
		expect(boxesFirst(parts, '2031-05-02')).toBe(true);
		expect(boxesFirst([{ kind: 'clean', day: '2031-05-09' }], '2031-05-08')).toBe(false);
		expect(boxesFirst([], TODAY)).toBe(true);
	});
});

describe('the people', () => {
	it('come, cannot or have not answered', () => {
		expect(standing({ declined: false, parts: ['a'], unconfirmed: [] })).toBe('coming');
		expect(standing({ declined: true, parts: [], unconfirmed: [] })).toBe('declined');
		expect(standing({ declined: false, parts: [], unconfirmed: [] })).toBe('waiting');
		// A yes was for the day it was given for.
		expect(standing({ declined: false, parts: ['a'], unconfirmed: ['a'] })).toBe('waiting');
		expect(standing({ declined: false, parts: ['a', 'b'], unconfirmed: ['a'] })).toBe('coming');
		const said = { part_id: 'a', day: '2031-05-10', starts_at: '09:00:00', time_known: true };
		const now = { id: 'a', day: '2031-05-10', starts_at: '09:00:00' };
		expect(sinceYes([said], [now])).toEqual({ moved: [], unconfirmed: [] });
		expect(sinceYes([said], [{ ...now, starts_at: '10:00:00' }])).toEqual({
			moved: ['a'],
			unconfirmed: []
		});
		expect(sinceYes([said], [{ ...now, day: '2031-05-17' }])).toEqual({
			moved: [],
			unconfirmed: ['a']
		});
	});

	it('may be the same as someone who was added', () => {
		const added = person({ id: 'added', name: 'Kim  E' });
		const answer = person({ id: 'answer', name: 'kim e', from_link: true });
		expect(samePeople([added, answer])).toEqual([{ answer, added }]);
		expect(samePeople([added, { ...answer, told_apart: true }])).toEqual([]);
		expect(samePeople([{ ...added, from_link: true }, answer])).toEqual([]);
		expect(samePeople([person({ id: 'x', name: 'Bo' }), answer])).toEqual([]);
	});

	it('are counted on Flytten until the move is well over', () => {
		const row = (values: Partial<Parameters<typeof inviteRow>[0]> = {}) =>
			inviteRow({
				moveOn: '2031-05-10',
				today: TODAY,
				lastDays: ['2031-05-20', '2031-04-02'],
				parts: [],
				people: [],
				open: false,
				...values
			});
		expect(
			row({
				people: [
					person({ id: '1', name: 'Kim', parts: ['a', 'b'], from_link: true }),
					person({ id: '2', name: 'Bo' }),
					person({ id: '3', name: 'Ale', declined: true }),
					// The one who answered, as far as anyone knows.
					person({ id: '4', name: 'kim' })
				]
			})
		).toEqual({
			coming: 1,
			waiting: 1,
			declined: 1,
			unsure: 1,
			until: '2031-05-20',
			early: false,
			open: false,
			empty: false
		});
		// Cleaning is later than the link works.
		expect(row({ parts: [{ day: '2031-06-01' }] })?.early).toBe(true);
		expect(row({ lastDays: [] })).toMatchObject({ until: null, early: false, empty: true });
		expect(row({ lastDays: [], today: '2031-05-13' })).not.toBeNull();
		expect(row({ lastDays: [], today: '2031-05-14' })).toBeNull();
		expect(row({ today: '2031-05-14' })).not.toBeNull();
	});

	it('are kept for as long as is chosen after the last part', () => {
		expect(lastDayOf('2031-05-10', [{ day: '2031-05-02' }])).toBe('2031-05-10');
		expect(keptUntil([{ day: '2031-05-02' }, { day: '2031-05-09' }], '2031-05-10', 14)).toBe(
			'2031-05-23'
		);
		expect(keptUntil([], '2031-05-10', 14)).toBe('2031-05-24');
		expect(keptUntil([], '2031-05-10', 3)).toBe('2031-05-13');
	});
});

describe('the forms', () => {
	const part = {
		kind: 'out',
		name: '',
		day: '2031-05-17',
		starts_at: '09:00',
		ends_at: '12:00',
		town: ' Exempelstad ',
		floor: '-1',
		lift: 'no',
		needed: '4'
	};

	it('read a part', () => {
		expect(parsePartForm(formOf({ ...part, street: ' Exempelgatan  1 ' }))).toEqual({
			ok: true,
			part: {
				...part,
				name: null,
				town: 'Exempelstad',
				street: 'Exempelgatan 1',
				parking: null,
				floor: -1,
				lift: false,
				needed: 4
			}
		});
		expect(
			parsePartForm(
				formOf({ kind: 'trip', day: '2031-05-17', floor: '3', lift: 'yes', street: 'Storgatan 1' })
			)
		).toEqual({
			ok: true,
			part: {
				kind: 'trip',
				name: null,
				day: '2031-05-17',
				starts_at: null,
				ends_at: null,
				town: null,
				street: null,
				parking: null,
				floor: null,
				lift: null,
				needed: null
			}
		});
	});

	it('say what is wrong with a part', () => {
		const errors = (values: Record<string, string>) => {
			const parsed = parsePartForm(formOf({ ...part, ...values }));
			return parsed.ok ? null : parsed.errors;
		};
		expect(errors({ kind: 'other' })).toEqual({ name: 'missing' });
		expect(errors({ name: '19900101-1234' })).toEqual({ name: 'wrong' });
		expect(errors({ day: '2031-02-30' })).toEqual({ day: 'missing' });
		expect(errors({ starts_at: '' })).toEqual({ starts_at: 'missing' });
		expect(errors({ ends_at: '09:00' })).toEqual({ ends_at: 'wrong' });
		expect(errors({ street: 'x'.repeat(101), parking: '19900101-1234' })).toEqual({
			street: 'wrong',
			parking: 'wrong'
		});
		expect(errors({ needed: '21', floor: 'tre' })).toEqual({ needed: 'wrong', floor: 'wrong' });
	});

	it('read an answer', () => {
		expect(
			parseAnswerForm(formOf({ name: ' Kim \n E ', note: '', part: ['a', 'b'], answer: 'yes' }))
		).toEqual({
			values: { name: 'Kim E', note: '', parts: ['a', 'b'], stays: {}, declined: false },
			error: null
		});
		// The ticks that were left do not count for who can't.
		expect(parseAnswerForm(formOf({ name: 'Kim', part: ['a'], answer: 'no' }))).toMatchObject({
			values: { parts: [], declined: true },
			error: null
		});
		expect(parseAnswerForm(formOf({ name: '', part: 'a' })).error).toBe('name');
		expect(parseAnswerForm(formOf({ name: 'x'.repeat(41), part: 'a' })).error).toBe('name');
		expect(parseAnswerForm(formOf({ name: 'Kim', part: 'a', note: 'x'.repeat(201) })).error).toBe(
			'note'
		);
		expect(parseAnswerForm(formOf({ name: 'Kim' })).error).toBe('parts');
		expect(parseAnswerForm(formOf({ name: 'Kim', part: 'a', answer: 'unknown' }))).toMatchObject({
			values: { parts: [], declined: false },
			error: null
		});
	});

	it('read when someone can', () => {
		const answer = (fields: Record<string, string>) =>
			parseAnswerForm(formOf({ name: 'Kim', part: 'a', ...fields }));
		expect(answer({ 'from-a': '', 'until-a': '12:00', 'until-b': '13:00' })).toMatchObject({
			values: { stays: { a: { from: null, until: '12:00' } } },
			error: null
		});
		expect(answer({ 'from-a': '', 'until-a': '' }).values.stays).toEqual({});
		expect(answer({ 'from-a': '12:00', 'until-a': '12:00' }).error).toBe('stay');
		expect(answer({ 'from-a': 'kl. 12' }).error).toBe('stay');
	});

	it('read what was changed about what is heavy', () => {
		expect(
			parseHeavyForm(
				formOf({
					had: ['f:sofa', 'f:shelf', 'w:1'],
					thing: ['f:sofa', 'f:piano'],
					written: ' Tvätt  maskin, ,Kista,Kista '
				})
			)
		).toEqual({
			added: [{ furniture_id: 'piano' }, { name: 'Tvätt maskin' }, { name: 'Kista' }],
			removed: ['f:shelf', 'w:1']
		});
		expect(parseHeavyForm(formOf({ written: 'x'.repeat(41) }))).toBeNull();
		expect(parseHeavyForm(formOf({ written: '19900101-1234' }))).toBeNull();
	});

	it('know what looks like a code', () => {
		for (const text of [
			'Portkod 1234',
			'koden är: 4321',
			'1234 är koden',
			'#1234',
			'1234*',
			'code 998'
		])
			expect(looksLikeCode(text), text).toBe(true);
		for (const text of ['Jag kommer kl. 1030', 'Har 2 bilar', '', 'Ring 070 123 45 67'])
			expect(looksLikeCode(text), text).toBe(false);
	});
});

describe('the notice', () => {
	const notice = (answers: Parameters<typeof answersNotice>[0]['answers']) =>
		answersNotice({ language: 'sv', listing_id: 'home-1', answers });
	const hours = { starts_at: '09:00', ends_at: '15:00', stay: null };
	const nothing = {
		jobs_new: false,
		bring_new: false,
		things: [] as MoveThing[],
		own: null as string | null,
		items: [] as string[]
	};
	const can = (name: string) => ({
		name,
		...nothing,
		declined: false,
		jobs: [] as string[],
		jobs_only: false,
		parts: [
			{ kind: 'out' as const, name: null, ...hours },
			{ kind: 'other' as const, name: 'Måla', ...hours }
		]
	});
	const cannot = (name: string) => ({
		name,
		...nothing,
		declined: true,
		jobs: [],
		jobs_only: false,
		parts: []
	});

	it('names one who answered and what they come to', () => {
		expect(notice([can('Kim')])).toMatchObject({
			title: 'Kim kommer och hjälper till',
			body: 'Flytta ut och Måla',
			url: '/listings/home-1/move/helpers#people-title',
			kind: 'helper_answer'
		});
		expect(notice([cannot('Kim')])).toMatchObject({
			title: 'Kim kan inte hjälpa till den här gången'
		});
	});

	it('says when one who answered can', () => {
		const [out, other] = can('Kim').parts;
		const some = { ...out, stay: { from: null, until: '12:00' } };
		expect(notice([{ ...can('Kim'), parts: [some, other] }]).body).toBe(
			'Flytta ut (till 12:00) och Måla'
		);
	});

	it('says what they will do, and when only that is new', () => {
		const kim = { ...can('Kim'), jobs: ['Köra', 'Laga mat'] };
		expect(notice([kim]).body).toBe('Flytta ut och Måla. Uppgifter: Köra och Laga mat');
		expect(notice([{ ...kim, jobs_only: true }])).toMatchObject({
			title: 'Kim har tagit en uppgift',
			body: 'Köra och Laga mat'
		});
		expect(notice([{ ...can('Kim'), jobs_only: true }])).toMatchObject({
			title: 'Kim har lämnat tillbaka en uppgift',
			body: 'Se vem som gör vad.'
		});
		expect(
			notice([
				{ ...kim, jobs_only: true },
				{ ...can('Bo'), jobs_only: true }
			]).title
		).toBe('2 har ändrat sina uppgifter');
		expect(notice([{ ...kim, jobs_only: true }, can('Bo')]).title).toBe('2 har svarat om flytten');
	});

	it('says what they bring, and when that is new', () => {
		const kim = { ...can('Kim'), things: ['van' as const], own: 'Pirra', items: ['Stege'] };
		expect(notice([kim]).body).toBe('Flytta ut och Måla. Tar med: skåpbil, Pirra och Stege');
		expect(notice([{ ...kim, jobs_only: true, bring_new: true }])).toMatchObject({
			title: 'Kim har svarat på era frågor',
			body: 'Tar med: skåpbil, Pirra och Stege'
		});
		expect(notice([{ ...can('Kim'), jobs_only: true, bring_new: true }]).body).toBe(
			'Se vem som tar med vad.'
		);
		expect(
			notice([
				{ ...kim, jobs_only: true, bring_new: true },
				{ ...can('Bo'), jobs_only: true, jobs_new: true }
			]).title
		).toBe('2 har ändrat vad de gör eller tar med');
	});

	it('counts several, and names a few', () => {
		expect(notice([can('Kim'), can('Bo'), cannot('Ale')])).toMatchObject({
			title: '3 har svarat om flytten',
			body: 'Kim och Bo kommer. Ale kan inte.'
		});
		expect(notice(['A', 'B', 'C', 'D', 'E'].map(can)).body).toBe('A, B, C och 2 till kommer.');
	});
});

describe('what the invite shows', () => {
	const hidden = {
		times_from: null,
		time_unsaid: false,
		addresses: [],
		addresses_from: null,
		addresses_if_coming: false
	};

	it('says what comes later, once, and never what will not', () => {
		expect(comesLater([hidden], 'sv')).toEqual([]);
		expect(comesLater([{ ...hidden, time_unsaid: true }], 'sv')).toEqual([
			'Tiden får du av den som bad dig om hjälp.'
		]);
		const parts = [
			{ ...hidden, times_from: '2031-05-13', addresses_from: '2031-05-13' },
			{ ...hidden, addresses_from: '2031-05-09' }
		];
		expect(comesLater(parts, 'sv')).toEqual([
			'Tiderna visas här från 13 maj.',
			'Gatuadressen visas här från 9 maj.'
		]);
		expect(
			comesLater([{ ...hidden, addresses_from: '2031-05-09', addresses_if_coming: true }], 'en')
		).toEqual(['Those who are coming see the street address here from 9 May.']);
		expect(comesLater([{ ...hidden, addresses_if_coming: true }], 'en')).toEqual([
			'Those who are coming see the street address here.'
		]);
	});

	it('sends friends to the one who asked only when no address will show', () => {
		const address = { street: 'Exempelgatan 1', town: null, parking: null };
		expect(noAddress([hidden])).toBe(true);
		expect(noAddress([hidden, { ...hidden, addresses: [address] }])).toBe(false);
		expect(noAddress([{ ...hidden, addresses_from: '2031-05-09' }])).toBe(false);
		expect(addressUrl({ street: 'Exempelgatan 1', town: 'Ort' })).toBe(
			'https://www.google.com/maps/search/?api=1&query=Exempelgatan+1%2C+Ort'
		);
	});

	it('names only those who agreed, and counts the rest', () => {
		expect(whoComes({ coming: 3, who: [] }, 'sv')).toBe('');
		expect(whoComes({ coming: 1, who: ['Kim'] }, 'sv')).toBe('Kim');
		expect(whoComes({ coming: 4, who: ['Kim', 'Bo'] }, 'sv')).toBe('Kim, Bo och 2 till');
	});

	it('says from which day, as the database counts it', () => {
		const shown = { name: null, starts_at: null, street: null };
		const packing = { ...shown, kind: 'other' as const, name: 'Packa', day: '2031-05-01' };
		const out = { ...shown, kind: 'out' as const, day: '2031-05-16', street: 'Exempelgatan 1' };
		const into = { ...shown, kind: 'in' as const, day: '2031-05-17' };
		const parts = [packing, out, into];
		expect(showsFrom('7', into.day, parts)).toBe('2031-05-09');
		expect(showsFrom('7', packing.day, parts)).toBe('2031-04-24');
		expect(showsFrom('never', into.day, parts)).toBeNull();
		const say = (today: string, some = parts) => settingsSay(INVITE_DEFAULTS, some, today, 'sv')[1];
		expect(say('2031-05-08')).toContain('från 9 maj, för dem som kommer');
		expect(say('2031-05-09')).toContain('visas nu, för dem som kommer');
		expect(say('2031-05-08', [into])).toContain('inte skrivna än');
		// An earlier part with an address of its own is never kept quiet about.
		const early = [{ ...packing, street: 'Storgatan 2' }, out];
		expect(showSays('7', 'addresses', early, '2031-04-20', 'sv')).toBe(
			'Packa från 24 april, resten från 9 maj'
		);
		expect(showSays('7', 'addresses', early, '2031-05-01', 'sv')).toBe(
			'Packa visas nu, resten från 9 maj'
		);
		expect(showsToday('7', 'addresses', early, '2031-05-01')).toBe(true);
		expect(showsToday('7', 'addresses', parts, '2031-05-01')).toBe(false);
	});

	it('says by the field when friends see what is written there', () => {
		const out = { kind: 'out' as const, day: '2031-05-16' };
		const rule = (today: string, values = {}) =>
			addressRule({ ...INVITE_DEFAULTS, ...values }, out.day, [out], today, 'sv');
		expect(rule('2031-05-01')).toBe('De som kommer ser den från 9 maj.');
		expect(rule('2031-05-09')).toBe('De som kommer ser den så fort ni sparar.');
		expect(rule('2031-05-01', { show_addresses: 'now', addresses_to: 'everyone' })).toBe(
			'Alla som har länken ser den så fort ni sparar.'
		);
		expect(addressRule(INVITE_DEFAULTS, '', [], '2031-05-01', 'sv')).toBe('');
	});

	it('saves only what this page changed', () => {
		const was = { ...INVITE_DEFAULTS, show_addresses: 'now' as const };
		const now = { ...was, show_addresses: 'never' as const };
		expect(changedSettings({ ...was, keep_days: 30 }, was, now)).toEqual({ ...now, keep_days: 30 });
	});

	it('is read from the form, with the start for anything else', () => {
		expect(
			parseInviteSettings(
				formOf({
					show_times: '1',
					show_addresses: 'never',
					addresses_to: 'everyone',
					show_names: 'yes',
					keep_days: '30',
					photos: 'no'
				})
			)
		).toEqual({
			show_times: '1',
			show_addresses: 'never',
			addresses_to: 'everyone',
			show_names: true,
			keep_days: 30,
			photos: false
		});
		expect(parseInviteSettings(formOf({ show_times: '5', keep_days: '400' }))).toEqual(
			INVITE_DEFAULTS
		);
	});
});

describe('the jobs', () => {
	it('suggests what is not on the list, in the page’s language', () => {
		expect(jobIdeas('trip', [], 'sv')).toEqual([
			{ name: 'Köra', needed: 1 },
			{ name: 'Lasta bilen', needed: 2 }
		]);
		expect(jobIdeas('trip', [{ name: ' köra' }], 'sv').map(({ name }) => name)).toEqual([
			'Lasta bilen'
		]);
		expect(jobIdeas('other', [], 'en')).toEqual([]);
	});

	it('says how many it still takes', () => {
		expect(jobStands({ taken: 0, needed: 2 }, 'sv')).toBe('2 behövs');
		expect(jobStands({ taken: 1, needed: 2 }, 'sv')).toBe('1 till behövs');
		expect(jobStands({ taken: 2, needed: 2 }, 'sv')).toBe('det räcker');
		expect(jobStands({ taken: 3, needed: 2 }, 'en')).toBe('that is enough');
	});

	it('reads a job as it is written', () => {
		expect(parseJobForm(formOf({ name: ' Bära   soffan ', needed: '2', note: '' }))).toEqual({
			job: { name: 'Bära soffan', note: null, needed: 2 },
			error: null
		});
		expect(parseJobForm(formOf({ name: 'Köra' })).job.needed).toBe(1);
		expect(parseJobForm(formOf({ name: ' ' })).error).toBe('name');
		expect(parseJobForm(formOf({ name: 'x'.repeat(61) })).error).toBe('name');
		expect(parseJobForm(formOf({ name: 'Ring 19900101-1234' })).error).toBe('name');
		expect(parseJobForm(formOf({ name: 'Köra', note: 'x'.repeat(201) })).error).toBe('note');
		for (const needed of ['0', '21', '1.5', 'två'])
			expect(parseJobForm(formOf({ name: 'Köra', needed })).error).toBe('needed');
	});

	it('knows an address when it sees one', () => {
		for (const text of ['Hämta på Exempelgatan 3', 'Nya vägen 12', '12 Example Street'])
			expect(looksLikeAddress(text), text).toBe(true);
		for (const text of ['Bära 2 lådor', 'Köra, B-körkort räcker', 'Städa gatan'])
			expect(looksLikeAddress(text), text).toBe(false);
	});
});

describe('the day itself', () => {
	const on = (
		id: string,
		starts_at: string | null,
		ends_at: string | null,
		day = '2027-02-01'
	) => ({
		id,
		day,
		starts_at,
		ends_at
	});
	const ids = (...args: Parameters<typeof partsToday<ReturnType<typeof on>>>) => {
		const { now, then } = partsToday(...args);
		return [now?.id, then?.id];
	};

	it('leads with the first part that is not over, and says the next', () => {
		const parts = [on('in', '13:00', null), on('out', '09:00', '12:00')];
		expect(ids(parts, '2027-02-01', '08:00')).toEqual(['out', 'in']);
		expect(ids(parts, '2027-02-01', '12:00')).toEqual(['in', undefined]);
		expect(ids(parts, '2027-02-02', '08:00')).toEqual([undefined, undefined]);
	});

	it('is over for a friend when they leave', () => {
		const out = { ...on('out', '09:00', '12:00'), stay: { from: null, until: '10:00' } };
		expect(partsToday([out], '2027-02-01', '10:00').now).toBeNull();
	});

	it('takes a part without an end as over when the next begins', () => {
		const parts = [on('out', '09:00', null), on('in', '13:00', null)];
		expect(ids(parts, '2027-02-01', '12:59')).toEqual(['out', 'in']);
		expect(ids(parts, '2027-02-01', '13:00')).toEqual(['in', undefined]);
	});

	it('tells who is late, and who is not after all', () => {
		const kim = { name: 'Kim', to: '09:15', kind: 'out' as const, part: null };
		const notice = { language: 'sv' as const, listing_id: 'home-1' };
		expect(lateNotice({ ...notice, lates: [kim] })).toMatchObject({
			title: 'Kim blir sen och kommer 09:15',
			body: 'Flytta ut',
			url: '/listings/home-1/move/day'
		});
		expect(lateNotice({ ...notice, lates: [kim, { ...kim, name: 'Bo', to: null }] })).toMatchObject(
			{
				title: '2 vänner har ändrat när de kommer',
				body: 'Kim blir sen och kommer 09:15. Bo hinner i tid ändå'
			}
		);
	});
});
