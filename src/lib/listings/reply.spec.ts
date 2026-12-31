import { describe, expect, it } from 'vitest';
import {
	cleanReply,
	MAX_REPLY_CHARS,
	normalizeReply,
	offerAnswerDay,
	replyPrompt,
	dropKeptReplies,
	keptReplyKey,
	parseKeptReply,
	suggestedStatus,
	viewingValue,
	type KeptReply,
	type ReadReply,
	type ReplyAnswer
} from './reply.ts';
import type { ListingStatusName } from '#lib/supabase/database.types.ts';

const today = '2026-12-21';
const text = `Hej!
Ni är välkomna på visning torsdag 7 januari
kl 17.30, eller fredag 8 januari. Ta med anställningsintyg och hundens vaccinationskort.
Anmäl intresse senast den 4 januari.`;

const answer: ReplyAnswer = {
	kind: 'viewing',
	kind_quote: 'Ni är välkomna på visning',
	viewings: [
		{ date: '2027-01-08', time: null, quote: 'fredag 8 januari' },
		{ date: '2027-01-07', time: '17:30', quote: 'torsdag 7 januari kl 17.30' }
	],
	last_day: { date: '2027-01-04', purpose: 'apply', quote: 'senast den 4 januari' },
	documents: [
		{ item: 'employment_certificate', name: 'Anställningsintyg', quote: 'anställningsintyg' },
		{ item: 'other', name: 'Vaccinationskort', quote: 'hundens vaccinationskort' }
	],
	summary: 'Visning den 7 eller 8 januari.'
};

const nothing: ReadReply = {
	kind: 'other',
	quote: null,
	viewings: [],
	lastDay: null,
	documents: [],
	summary: ''
};

describe('cleanReply', () => {
	it('refuses empty and too long text', () => {
		expect(cleanReply(' \n ')).toEqual({ ok: false, reason: 'empty' });
		expect(cleanReply('a'.repeat(MAX_REPLY_CHARS + 1))).toEqual({ ok: false, reason: 'too_long' });
	});

	it('takes out identity numbers, however they are written, and keeps dates and times', () => {
		const cleaned = cleanReply(
			'Avser 850101-1234, 19850101-1234 och 198501011234. Visning 2027-01-07 17:30, 8 900 kr.'
		);
		expect(cleaned).toEqual({
			ok: true,
			text: 'Avser […], […] och […]. Visning 2027-01-07 17:30, 8 900 kr.'
		});
	});
});

describe('replyPrompt', () => {
	it('gives the model a calendar to look weekdays up in', () => {
		const prompt = replyPrompt('Hej', today);
		expect(prompt).toContain('Today is 2026-12-21.');
		expect(prompt).toContain('Monday 2026-12-21');
		expect(prompt).toContain('Thursday 2027-01-07');
	});
});

describe('normalizeReply', () => {
	it('keeps what the reply says, viewings in order', () => {
		expect(normalizeReply(answer, text, today)).toEqual({
			kind: 'viewing',
			quote: 'Ni är välkomna på visning',
			viewings: [
				{ date: '2027-01-07', time: '17:30', quote: 'torsdag 7 januari kl 17.30' },
				{ date: '2027-01-08', time: null, quote: 'fredag 8 januari' }
			],
			lastDay: { date: '2027-01-04', purpose: 'apply', quote: 'senast den 4 januari' },
			documents: [
				{ item: 'employment_certificate', name: 'Anställningsintyg', quote: 'anställningsintyg' },
				{ item: null, name: 'Vaccinationskort', quote: 'hundens vaccinationskort' }
			],
			summary: 'Visning den 7 eller 8 januari.'
		});
	});

	it('drops suggestions whose quote is not in the reply', () => {
		const read = normalizeReply(
			{
				...answer,
				kind: 'offer',
				kind_quote: 'Ni får lägenheten',
				viewings: [{ date: '2027-01-07', time: '17:30', quote: 'onsdag kl 12' }],
				last_day: { ...answer.last_day!, quote: '' },
				documents: [{ item: 'id', name: 'Id', quote: 'legitimation' }]
			},
			text,
			today
		);
		expect(read).toEqual({ ...nothing, summary: 'Visning den 7 eller 8 januari.' });
	});

	it('drops days that have passed or are not real, and times that are not times', () => {
		const read = normalizeReply(
			{
				...answer,
				viewings: [
					{ date: '2026-01-07', time: '17:30', quote: 'torsdag 7 januari' },
					{ date: '2027-02-30', time: '17:30', quote: 'torsdag 7 januari' },
					{ date: '2027-01-07', time: 'kl 17.30', quote: 'torsdag 7 januari' }
				],
				last_day: { ...answer.last_day!, date: '2026-12-20' }
			},
			text,
			today
		);
		expect(read?.viewings).toEqual([
			{ date: '2027-01-07', time: null, quote: 'torsdag 7 januari' }
		]);
		expect(read?.lastDay).toBeNull();
	});

	it('is null when there is nothing to show', () => {
		const empty = { ...answer, kind: 'other' as const, kind_quote: null, summary: ' ' };
		expect(
			normalizeReply({ ...empty, viewings: [], last_day: null, documents: [] }, 'Hej', today)
		).toBeNull();
	});
});

describe('suggestedStatus', () => {
	const lastDay = { date: '2027-01-04', purpose: 'apply' as const, quote: 'x' };

	it('follows the kind of reply', () => {
		expect(suggestedStatus({ ...nothing, kind: 'offer' }, 'applied')).toBe('offered');
		expect(suggestedStatus({ ...nothing, kind: 'rejection' }, 'applied')).toBe('rejected');
		expect(suggestedStatus({ ...nothing, kind: 'documents' }, 'applied')).toBeNull();
	});

	it('suggests nothing when the status is already set, except a new viewing time', () => {
		expect(suggestedStatus({ ...nothing, kind: 'offer' }, 'offered')).toBeNull();
		expect(suggestedStatus({ ...nothing, kind: 'rejection' }, 'rejected')).toBeNull();
		const viewings = [{ date: '2027-01-07', time: null, quote: 'x' }];
		expect(suggestedStatus({ ...nothing, kind: 'viewing', viewings }, 'viewing_booked')).toBe(
			'viewing_booked'
		);
		// Without a day, saving would erase the time already booked.
		expect(suggestedStatus({ ...nothing, kind: 'viewing' }, 'viewing_booked')).toBeNull();
	});

	it('never takes a step back', () => {
		const viewing = {
			...nothing,
			kind: 'viewing' as const,
			viewings: [{ date: '2027-01-07', time: '17:30', quote: 'x' }]
		};
		expect(suggestedStatus(viewing, 'offered')).toBeNull();
		expect(suggestedStatus(viewing, 'signed')).toBeNull();
		// Turned down, then invited after all.
		expect(suggestedStatus(viewing, 'rejected')).toBe('viewing_booked');
		expect(suggestedStatus({ ...nothing, kind: 'offer' }, 'signed')).toBeNull();
		expect(suggestedStatus({ ...nothing, kind: 'rejection' }, 'signed')).toBeNull();
		expect(suggestedStatus({ ...nothing, kind: 'rejection' }, 'declined')).toBeNull();
	});

	it('suggests saving an unsaved listing with a last application day', () => {
		expect(suggestedStatus({ ...nothing, lastDay }, 'new')).toBe('saved');
		expect(suggestedStatus({ ...nothing, lastDay }, 'applied')).toBeNull();
		expect(
			suggestedStatus({ ...nothing, lastDay: { ...lastDay, purpose: 'answer' } }, 'new')
		).toBeNull();
	});
});

describe('viewingValue', () => {
	it('needs both the day and the time', () => {
		expect(viewingValue('2027-01-07', '17:30')).toBe('2027-01-07T17:30');
		expect(viewingValue('2027-01-07', '')).toBe('');
		expect(viewingValue('', '17:30')).toBe('');
	});
});

describe('a reply kept on the device', () => {
	const now = Date.parse('2026-12-21T12:00:00Z');
	const day = 24 * 60 * 60 * 1000;
	const kept: KeptReply = {
		at: now,
		text: 'Hej!',
		pasting: false,
		reply: { ...nothing, summary: 'Hej' },
		savedStatus: null,
		picked: null,
		viewingDay: '2027-01-07',
		viewingTime: '',
		lastDay: '',
		answerDay: '',
		note: 'Min text',
		noteId: null,
		saved: { note: 'Sparad' }
	};

	it('comes back as it was, for a week', () => {
		expect(parseKeptReply(JSON.stringify(kept), now + 6 * day)).toEqual(kept);
		expect(parseKeptReply(JSON.stringify(kept), now + 7 * day)).toBeNull();
	});

	it('is ignored when it is missing or broken', () => {
		expect(parseKeptReply(null, now)).toBeNull();
		expect(parseKeptReply('{', now)).toBeNull();
		expect(parseKeptReply(JSON.stringify({ ...kept, reply: { kind: 'x' } }), now)).toBeNull();
	});

	it('is dropped when old, or altogether at sign-out, and nothing else is', () => {
		const items = new Map([
			['theme', 'x'],
			[keptReplyKey('u', 'new'), JSON.stringify(kept)],
			[keptReplyKey('u', 'old'), JSON.stringify({ ...kept, at: now - 8 * day })]
		]);
		const storage = {
			get length() {
				return items.size;
			},
			key: (i: number) => [...items.keys()][i] ?? null,
			getItem: (key: string) => items.get(key) ?? null,
			removeItem: (key: string) => void items.delete(key)
		};
		dropKeptReplies(storage, 'old', now);
		expect([...items.keys()]).toEqual(['theme', keptReplyKey('u', 'new')]);
		dropKeptReplies(storage, 'all', now);
		expect([...items.keys()]).toEqual(['theme']);
	});
});

describe('offerAnswerDay', () => {
	const by = (kind: ReadReply['kind'], purpose: 'apply' | 'answer' = 'answer'): ReadReply => ({
		...nothing,
		kind,
		lastDay: { date: '2027-01-14', purpose, quote: 'svara senast 14 januari' }
	});
	const current = (status: ListingStatusName, answer_by: string | null = null) => ({
		status,
		answer_by
	});

	it('is the day of a new offer, or of one saved without it', () => {
		expect(offerAnswerDay(by('offer'), current('applied'))).toBe('2027-01-14');
		expect(offerAnswerDay(by('offer'), null)).toBe('2027-01-14');
		expect(offerAnswerDay(by('other'), current('offered'))).toBe('2027-01-14');
		expect(offerAnswerDay(by('offer'), current('offered', '2027-01-10'))).toBe('2027-01-14');
	});

	it('is nothing without an offer to answer, or when saved already', () => {
		expect(offerAnswerDay(by('other'), current('applied'))).toBeNull();
		expect(offerAnswerDay(by('offer'), current('signed'))).toBeNull();
		expect(offerAnswerDay(by('rejection'), current('offered'))).toBeNull();
		expect(offerAnswerDay(by('offer', 'apply'), current('applied'))).toBeNull();
		expect(offerAnswerDay(by('offer'), current('offered', '2027-01-14'))).toBeNull();
	});
});
