import { describe, expect, it } from 'vitest';
import {
	isOpenQuestion,
	opinionStage,
	parseOpinionForm,
	parseStage,
	standingAt,
	standingText,
	type Opinion
} from './opinions.ts';
import { askOther, giveOpinion, takeQuestionBack } from './opinion-changes.ts';

const now = new Date('2027-01-15T09:00:00Z');
const at = (day: number) => `2027-01-${String(day).padStart(2, '0')}T12:00:00Z`;
const change = (
	status: Parameters<typeof opinionStage>[0][number]['status'],
	day: number,
	viewing: number | null = null
) => ({ status, changed_at: at(day), viewing_at: viewing === null ? null : at(viewing) });

const opinion = (fields: Partial<Opinion>): Opinion => ({
	listing_id: 'home',
	user_id: 'sam',
	stage: 'see',
	answer: null,
	words: null,
	answered_at: null,
	asked_by: null,
	asked_at: null,
	...fields
});

describe('opinionStage', () => {
	it('asks about seeing the home until it has been seen', () => {
		expect(opinionStage([], false, now)).toBe('see');
		expect(opinionStage([change('saved', 1), change('applied', 2)], false, now)).toBe('see');
		expect(opinionStage([change('viewing_booked', 2, 20)], false, now)).toBe('see');
	});

	it('asks about going on after the viewing, also when the status has moved on', () => {
		expect(opinionStage([change('viewing_booked', 2, 10)], false, now)).toBe('go_on');
		expect(opinionStage([change('applied', 11), change('viewing_booked', 2, 10)], false, now)).toBe(
			'go_on'
		);
		expect(opinionStage([change('saved', 1)], true, now)).toBe('go_on');
	});

	it('knows that a viewing moved or called off before its time was no visit', () => {
		expect(
			opinionStage([change('viewing_booked', 2, 10), change('viewing_booked', 8, 20)], false, now)
		).toBe('see');
		expect(opinionStage([change('viewing_booked', 2, 10), change('saved', 8)], false, now)).toBe(
			'see'
		);
	});

	it('asks about the offer, and nothing once it is settled', () => {
		expect(opinionStage([change('offered', 12)], true, now)).toBe('offer');
		for (const status of ['signed', 'rejected', 'declined'] as const)
			expect(opinionStage([change(status, 12)], true, now)).toBeNull();
	});
});

describe('where the two stand', () => {
	const names = { me: 'me', name: 'Sam', savedBy: null as string | null };
	const text = (opinions: Opinion[], savedBy: string | null = null) =>
		standingText(standingAt(opinions, 'see', 'me', now), 'see', { ...names, savedBy });

	it('says nothing until someone has said or asked something', () => {
		expect(text([])).toBe('');
		expect(text([], 'me')).toBe('');
		expect(text([opinion({ stage: 'offer', answer: 'yes', answered_at: at(1) })])).toBe('');
	});

	it('counts whoever saved the home as wanting to see it, until they say otherwise', () => {
		const sam = opinion({ answer: 'unsure', answered_at: at(3) });
		expect(text([sam], 'me')).toBe('Du vill se den · Sam är tveksam');
		const mine = opinion({ user_id: 'me', answer: 'no', answered_at: at(4) });
		expect(text([sam, mine], 'me')).toBe('Du säger nej · Sam är tveksam');
		expect(text([mine], 'sam')).toBe('Du säger nej · Sam vill se den');
	});

	it('says that an answer is waited for, also from the one who saved it', () => {
		const asked = opinion({ asked_by: 'me', asked_at: at(15) });
		expect(text([asked], 'sam')).toBe('Sam har inte svarat än');
		expect(standingAt([asked], 'see', 'me', now)).toMatchObject({ waiting: true, asked: false });
	});

	it('offers to ask again after a day', () => {
		const since = (asked_at: string) =>
			standingAt([opinion({ asked_by: 'me', asked_at })], 'see', 'me', now).askAgain;
		expect(since('2027-01-14T10:00:00Z')).toBe(false);
		expect(since('2027-01-14T08:00:00Z')).toBe(true);
	});
});

describe('changes at the tap', () => {
	it('asks, takes back and answers, and keeps an old answer when asked anew', () => {
		const old = [opinion({ answer: 'no', answered_at: '2026-12-01T12:00:00Z' })];
		const asked = askOther('home', 'sam', 'me', 'see')(old);
		expect(asked).toHaveLength(1);
		expect(asked[0].answer).toBe('no');
		expect(isOpenQuestion(asked[0])).toBe(true);
		expect(isOpenQuestion(takeQuestionBack('home', 'sam', 'see')(asked)[0])).toBe(false);
		const mine = giveOpinion('home', 'me', { stage: 'see', answer: 'yes', words: 'Ljus' })([]);
		expect(mine[0]).toMatchObject({ user_id: 'me', answer: 'yes', words: 'Ljus' });
	});
});

describe('the form', () => {
	const form = (fields: Record<string, string>) => {
		const data = new FormData();
		for (const [name, value] of Object.entries(fields)) data.set(name, value);
		return data;
	};

	it('reads the answer with its words', () => {
		expect(parseOpinionForm(form({ stage: 'see', answer: 'yes', words: '  Ljust kök ' }))).toEqual({
			stage: 'see',
			answer: 'yes',
			words: 'Ljust kök'
		});
		expect(parseOpinionForm(form({ stage: 'offer', answer: 'no' }))?.words).toBeNull();
	});

	it('refuses what it does not know, long words and personal identity numbers', () => {
		expect(parseStage(form({ stage: 'move' }))).toBeNull();
		expect(parseOpinionForm(form({ stage: 'see', answer: 'perhaps' }))).toBeNull();
		expect(
			parseOpinionForm(form({ stage: 'see', answer: 'yes', words: 'a'.repeat(201) }))
		).toBeNull();
		expect(
			parseOpinionForm(form({ stage: 'see', answer: 'yes', words: '19811218-9876' }))
		).toBeNull();
	});
});
