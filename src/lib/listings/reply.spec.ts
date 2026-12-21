import { describe, expect, it } from 'vitest';
import {
	cleanReply,
	MAX_REPLY_CHARS,
	normalizeReply,
	replyPrompt,
	suggestedStatus,
	viewingValue,
	type ReadReply,
	type ReplyAnswer
} from './reply.ts';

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
		expect(suggestedStatus({ ...nothing, kind: 'viewing' }, 'viewing_booked')).toBe(
			'viewing_booked'
		);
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
	it('fills the field only with a stated time', () => {
		expect(viewingValue({ date: '2027-01-07', time: '17:30', quote: '' })).toBe('2027-01-07T17:30');
		expect(viewingValue({ date: '2027-01-07', time: null, quote: '' })).toBe('');
		expect(viewingValue(undefined)).toBe('');
	});
});
