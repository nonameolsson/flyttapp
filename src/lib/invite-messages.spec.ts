import { describe, expect, it } from 'vitest';
import { INVITE_DEFAULTS } from './invite.ts';
import {
	addressBlock,
	answerBy,
	changedSince,
	dropInviteMessages,
	firstMessage,
	keepMessage,
	makeMessage,
	messageKey,
	offeredMessages,
	openJobs,
	parseMessage,
	saysAddress,
	withAddresses,
	withoutAddresses,
	withNewLink,
	withPlan
} from './invite-messages.ts';

const TODAY = '2031-05-01';
const url = 'https://example.com/helpers/made-up';
const part = {
	id: 'out',
	kind: 'out' as const,
	name: null,
	day: '2031-05-17',
	starts_at: '09:00:00',
	ends_at: '12:00:00',
	town: 'Exempelby',
	street: 'Exempelgatan 1',
	parking: null,
	floor: 3,
	lift: false,
	needed: null,
	from: null,
	to: null
};
const clean = {
	...part,
	id: 'clean',
	kind: 'clean' as const,
	day: '2031-05-19',
	starts_at: null,
	ends_at: null
};
const about = {
	parts: [clean, part],
	changed: [],
	settings: INVITE_DEFAULTS,
	today: TODAY,
	url
};

describe('the messages', () => {
	it('asks, says that a no is fine, and has the link and a day to answer by', () => {
		const sv = makeMessage('invite', about, 'sv');
		expect(sv).toContain('helt okej att säga nej');
		expect(sv).toContain(
			'• Flytta ut: lördag 17 maj, 09:00–12:00, Exempelby, våning 3, ingen hiss\n•'
		);
		expect(sv).toContain('senast lördag 10 maj');
		expect(sv).toContain(url);
		expect(sv).not.toContain('Exempelgatan');
		const en = makeMessage('invite', about, 'en');
		expect(en).toContain('Please answer by');
		expect(en).not.toMatch(/Hej|null|undefined/);
	});

	it('leaves out what is not filled in, and times that friends do not see', () => {
		const bare = { ...part, starts_at: null, ends_at: null, town: null, floor: null, lift: null };
		expect(makeMessage('invite', { ...about, parts: [bare] }, 'sv')).toContain(
			'• Flytta ut: lördag 17 maj\n'
		);
		const settings = { ...INVITE_DEFAULTS, show_times: '3' as const };
		expect(makeMessage('invite', { ...about, settings }, 'sv')).not.toContain('09:00');
		expect(makeMessage('reminder', { ...about, settings, today: '2031-05-10' }, 'sv')).toContain(
			'09:00'
		);
	});

	it('asks those who come for what nobody brings', () => {
		const missing = () => ['spännband', 'Stege'];
		expect(offeredMessages({ ...about, missing: () => [] })).not.toContain('jobs');
		expect(offeredMessages({ ...about, missing })).toContain('jobs');
		const text = makeMessage('jobs', { ...about, missing }, 'sv');
		expect(text).toContain('Kan någon ta med något av det här?\n• spännband\n• Stege');
		expect(text).not.toContain('Det här behöver någon ta hand om');
		const jobs = [{ part_id: 'out', name: 'Bära', taken: 1, needed: 2 }];
		const both = makeMessage('jobs', { ...about, missing, jobs }, 'sv');
		expect(both).toContain('• Bära (');
		expect(both).toContain('• Stege');
		expect(both.match(/https?:/g)).toHaveLength(1);
	});

	it('tells those who come which jobs are left', () => {
		const job = {
			id: 'a',
			part_id: 'out',
			name: 'Köra',
			note: 'made up',
			needed: 1,
			helpers: ['bo']
		};
		const two = { ...job, id: 'b', name: 'Bära', needed: 2 };
		const bo = { id: 'bo', parts: ['out'], unconfirmed: [] as string[], stays: {} };
		expect(openJobs([job, two], [], [part])).toEqual([]);
		expect(openJobs([job, two], [{ ...bo, unconfirmed: ['out'] }], [part])).toEqual([]);
		// The part has been moved away from when they can.
		const late = { ...bo, stays: { out: { from: '13:00', until: null } } };
		expect(openJobs([job, two], [late], [part])).toEqual([]);
		const jobs = openJobs([job, two], [bo], [part]);
		expect(jobs).toEqual([{ part_id: 'out', name: 'Bära', taken: 1, needed: 2 }]);
		expect(offeredMessages(about)).not.toContain('jobs');
		expect(offeredMessages({ ...about, jobs })).toContain('jobs');
		const text = makeMessage('jobs', { ...about, jobs }, 'sv');
		expect(text).toContain('Flytta ut:\n• Bära (1 till behövs)');
		expect(text).toContain(url);
		expect(text).not.toMatch(/Köra|made up|Städa/);
	});

	it('has an answer-by day only while there is time', () => {
		expect(answerBy('2031-05-17', TODAY)).toBe('2031-05-10');
		expect(answerBy('2031-05-17', '2031-05-12')).toBe('2031-05-15');
		expect(answerBy('2031-05-17', '2031-05-15')).toBeNull();
	});

	it('says what has changed, and what it was', () => {
		const said = (day: string, starts_at: string | null, time_known = true) => ({
			part_id: 'out',
			day,
			starts_at,
			time_known
		});
		expect(changedSince([said('2031-05-17', '09:00:00')], [part])).toEqual([]);
		expect(changedSince([said('2031-05-17', null, false)], [part])).toEqual([]);
		const changed = changedSince(
			[
				said('2031-05-10', '09:00:00'),
				said('2031-05-10', '09:00:00'),
				said('2031-05-17', '09:00:00')
			],
			[part]
		);
		expect(changed).toEqual([{ id: 'out', was: { day: '2031-05-10', starts_at: '09:00' } }]);
		const text = makeMessage('change', { ...about, changed }, 'sv');
		expect(text).toContain('lördag 17 maj, 09:00–12:00');
		expect(text).toContain('(förut lördag 10 maj)');
		expect(text).toContain('svara om det nya passar');
		expect(text).toContain('kalender');
		expect(text).not.toContain('Städa');
		// Only the time: the yes still holds.
		const time = [{ id: 'out', was: { day: '2031-05-17', starts_at: '08:00' } }];
		expect(makeMessage('change', { ...about, changed: time }, 'sv')).toContain(
			'inte passar längre'
		);
		// Friends who said yes to different days are not told one of them.
		const two = changedSince([said('2031-05-10', null), said('2031-05-11', null)], [part]);
		expect(two).toEqual([{ id: 'out', was: null }]);
		expect(makeMessage('change', { ...about, changed: two }, 'sv')).not.toContain('förut');
	});

	it('reminds of the next day only, and never calls it today for who reads it later', () => {
		const text = makeMessage('reminder', { ...about, today: '2031-05-16' }, 'sv');
		expect(text).toContain('I morgon');
		expect(text).toContain('lördag 17 maj');
		expect(text).not.toContain('Städa');
		expect(makeMessage('reminder', { ...about, today: '2031-05-17' }, 'sv')).toContain(
			'lördag 17 maj'
		);
	});

	it('offers a message when there is something to say', () => {
		expect(offeredMessages(about)).toEqual(['invite']);
		expect(offeredMessages({ ...about, today: '2031-05-20' })).toEqual([]);
		const near = { ...about, today: '2031-05-12' };
		expect(offeredMessages(near)).toEqual(['invite', 'addresses', 'reminder']);
		expect(firstMessage(offeredMessages(near), null, near)).toBe('invite');
		expect(firstMessage(offeredMessages(near), 'addresses', near)).toBe('addresses');
		const eve = { ...about, today: '2031-05-16' };
		expect(firstMessage(offeredMessages(eve), 'made-up', eve)).toBe('reminder');
		const changed = { ...about, changed: [{ id: 'out', was: null }] };
		expect(firstMessage(offeredMessages(changed), null, changed)).toBe('change');
		// Also when it was the last part there was.
		const off = { ...about, parts: [], cancelled: [part] };
		expect(offeredMessages(off)).toEqual(['cancelled']);
		expect(firstMessage(['cancelled'], null, off)).toBe('cancelled');
		expect(makeMessage('cancelled', off, 'sv')).toContain('• Flytta ut: lördag 17 maj');
	});

	it('has the address only after a tick, and takes it away again', () => {
		const block = addressBlock(about.parts, 'sv');
		expect(block).toBe('Flytta ut, Städa: Exempelgatan 1, Exempelby');
		const text = 'Hej!\n\nMina egna ord.';
		expect(saysAddress(text, about.parts)).toBe(false);
		const ticked = withAddresses(text, block);
		expect(ticked).toContain(block);
		expect(withAddresses(ticked, block)).toBe(ticked);
		expect(withoutAddresses(ticked, block)).toBe(text);
		expect(saysAddress('Kom till exempelgatan 1', about.parts)).toBe(true);
	});
});

describe('the thank-you', () => {
	const after = { ...about, today: '2031-05-20', moved: true };

	it('is what is left to write when the move is over, also without parts or a link', () => {
		expect(offeredMessages(after)).toEqual(['thanks']);
		expect(firstMessage(['thanks'], null, after)).toBe('thanks');
		expect(offeredMessages({ ...after, parts: [] })).toEqual(['thanks']);
		expect(makeMessage('thanks', { ...after, url: '', takesPhotos: true }, 'sv')).toBe(
			'Tack för all hjälp med flytten!'
		);
		expect(offeredMessages({ ...about, moved: false })).not.toContain('thanks');
	});

	it('has the page with the photos, or else asks for some', () => {
		const recap = { url: 'https://example.com/memories/made-up', until: '2031-06-19' };
		const shared = makeMessage('thanks', { ...after, takesPhotos: true, recap }, 'en');
		expect(shared).toContain(recap.url);
		expect(shared).toContain('19 June');
		expect(shared).not.toContain(url);
		expect(makeMessage('thanks', { ...after, takesPhotos: true }, 'sv')).toContain(url);
		expect(makeMessage('thanks', after, 'sv')).not.toContain(url);
	});
});

describe('withNewLink', () => {
	const old = 'Thanks!\n\nPhotos until 1 June: https://example.com/memories/old';
	const now = 'Thanks!\n\nPhotos until 9 June: https://example.com/memories/new';

	it('changes the sentence, or the address in one of their own, or adds it', () => {
		expect(withNewLink(old.replace('Thanks', 'You rock'), old, now)).toBe(
			now.replace('Thanks', 'You rock')
		);
		expect(withNewLink('Look: https://example.com/memories/old', old, now)).toBe(
			'Look: https://example.com/memories/new'
		);
		expect(withNewLink('You rock!', 'Thanks!', now)).toBe(now.replace('Thanks', 'You rock'));
	});
});

describe('what is kept on the device', () => {
	it('is only what a member has changed, and says when the plan has moved on', () => {
		expect(keepMessage({ text: 'a', made: 'a', block: '' }, 0)).toBeNull();
		const own = { text: 'my own', made: 'made', block: '' };
		const kept = keepMessage(own, 0);
		expect(parseMessage(kept, 1)).toEqual(own);
		expect(withPlan(own, 'made', '')).toEqual({ text: 'my own', old: false });
		expect(withPlan(own, 'made anew', '')).toEqual({ text: 'my own', old: true });
		expect(parseMessage(kept, 31 * 86_400_000)).toBeNull();
		expect(parseMessage('{', 1)).toBeNull();
	});

	it('never keeps an address that has been corrected', () => {
		const ticked = { text: 'made\n\nOld street 1', made: 'made', block: 'Old street 1' };
		// Only the tick: all of it follows the plan.
		expect(withPlan(ticked, 'made anew', 'New street 2')).toEqual({
			text: 'made anew\n\nNew street 2',
			old: false
		});
		const own = { ...ticked, text: 'mine\n\nOld street 1\n\nBye' };
		expect(withPlan(own, 'made', 'New street 2')).toEqual({
			text: 'mine\n\nNew street 2\n\nBye',
			old: false
		});
		expect(withPlan(own, 'made', '').text).toBe('mine\n\nBye');
		// Written into by hand: it is for the member to look at.
		expect(withPlan({ ...ticked, text: 'mine, Old street 1b' }, 'made', 'New street 2').old).toBe(
			false
		);
		expect(withPlan({ ...ticked, text: 'mine, Old street' }, 'made', 'New street 2').old).toBe(
			true
		);
	});

	it('goes at sign-out', () => {
		const kept = new Map([
			[messageKey('a', 'b', 'invite', 'sv'), keepMessage({ text: 'x', made: 'y', block: '' }, 0)!],
			['other', 'stays']
		]);
		const storage = {
			get length() {
				return kept.size;
			},
			key: (i: number) => [...kept.keys()][i] ?? null,
			getItem: (key: string) => kept.get(key) ?? null,
			removeItem: (key: string) => void kept.delete(key)
		};
		dropInviteMessages(storage, 'old', 1);
		expect(kept.size).toBe(2);
		dropInviteMessages(storage, 'all', 1);
		expect([...kept.keys()]).toEqual(['other']);
	});
});

describe('the weather', () => {
	const hours = [{ from: 7, to: 13, temp: 1, chance: 80, frozen: 0, gust: 16 }];
	const wet = { ...part, forecast: { town: 'Exempelby', made_at: '2031-05-15T04:00:00Z', hours } };
	const soon = { ...about, parts: [clean, wet], today: '2031-05-15' };

	it('is offered only a few days before, and when there is a clear risk', () => {
		expect(offeredMessages(soon)).toContain('weather');
		expect(offeredMessages({ ...soon, today: '2031-05-10' })).not.toContain('weather');
		const dry = {
			...wet,
			forecast: { ...wet.forecast, hours: [{ ...hours[0], temp: 9, chance: 20, gust: 5 }] }
		};
		expect(offeredMessages({ ...soon, parts: [dry] })).not.toContain('weather');
		expect(firstMessage(offeredMessages(soon), 'weather', soon)).toBe('weather');
	});

	it('says the forecast, what to bring, and never what to do with the move', () => {
		expect(makeMessage('weather', soon, 'sv')).toBe(
			`Hej! Så här ser vädret ut att bli när ni hjälper oss:

• Flytta ut: lördag 17 maj, 09:00–12:00, Exempelby, våning 3, ingen hiss
  1\u00a0°C, 80\u00a0%\u00a0risk för regn, byar upp till 16\u00a0m/s, kan bli halt

Ta gärna med regnkläder. Det kan blåsa hårt. Det kan bli halt, så ta gärna på er skor med bra grepp.

Prognosen är från SMHI, gjord 15 maj kl. 06:00. Den senaste finns på länken: ${url}`
		);
	});

	it('is for the hours that friends know of, all of it', () => {
		const settings = { ...INVITE_DEFAULTS, show_times: 'never' as const };
		const windy = { from: 1, to: 8, temp: 6, chance: 0, frozen: null, gust: 20 };
		const rainy = { from: 8, to: 25, temp: 7, chance: 80, frozen: 0, gust: 5 };
		const early = { ...wet, starts_at: '06:00', ends_at: '08:00' };
		const part = { ...early, forecast: { ...wet.forecast, hours: [windy, rainy] } };
		const text = makeMessage('weather', { ...soon, settings, parts: [part] }, 'en');
		expect(text).toContain('08:00–20:00: 7\u00a0°C, 80%\u00a0risk of rain');
		expect(text).not.toContain('06:00–');
		// Nor by the advice: the wind is in the hours they don't know of.
		expect(text).not.toMatch(/wind|gust/i);
	});

	it('is not called old when only a new forecast says the same', () => {
		const later = { ...wet, forecast: { ...wet.forecast, made_at: '2031-05-15T07:00:00Z' } };
		const worse = { ...later, forecast: { ...later.forecast, hours: [{ ...hours[0], gust: 21 }] } };
		for (const locale of ['sv', 'en'] as const) {
			const made = makeMessage('weather', soon, locale);
			const now = (one: typeof wet) => makeMessage('weather', { ...soon, parts: [one] }, locale);
			const mine = { text: `${made}!`, made, block: '' };
			expect(now(later)).not.toBe(made);
			expect(withPlan(mine, now(later), '').old).toBe(false);
			expect(withPlan(mine, now(worse), '').old).toBe(true);
		}
	});
});
