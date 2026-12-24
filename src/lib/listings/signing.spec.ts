import { describe, expect, it } from 'vitest';
import {
	parseSigningForm,
	signingDone,
	signingShown,
	signingSteps,
	viewingUsed,
	type SigningTick
} from './signing.ts';

const tick = (step: SigningTick['step'], done = true): SigningTick => ({
	step,
	done,
	updated_by: 'ada',
	updated_at: '2026-12-01T10:00:00Z'
});

const form = (fields: Record<string, string>) => {
	const data = new FormData();
	for (const [name, value] of Object.entries(fields)) data.set(name, value);
	return data;
};

describe('signingSteps', () => {
	it('asks whether a home may be sublet unless it is first-hand', () => {
		expect(signingSteps('second_hand')).toEqual([
			'signs',
			'seen',
			'landlord',
			'sublet',
			'contract'
		]);
		expect(signingSteps('unknown')).toHaveLength(5);
		expect(signingSteps('first_hand')).toEqual(['signs', 'seen', 'landlord', 'contract']);
	});
});

describe('signingShown', () => {
	it('shows from a saved home until it is signed or over', () => {
		for (const status of ['saved', 'applied', 'viewing_booked', 'offered'] as const)
			expect(signingShown(status, 'unknown')).toBe(true);
		for (const status of ['new', 'signed', 'rejected', 'declined'] as const)
			expect(signingShown(status, 'second_hand')).toBe(false);
	});

	it('leaves a queue home out', () => {
		expect(signingShown('offered', 'queue')).toBe(false);
	});
});

describe('signingDone', () => {
	const steps = signingSteps('second_hand');

	it('counts the ticked steps the home has', () => {
		const done = signingDone(steps, [tick('seen'), tick('contract', false)], 0);
		expect([...done]).toEqual(['signs', 'seen']);
		expect(signingDone(signingSteps('first_hand'), [tick('sublet')], 0).has('sublet')).toBe(false);
	});

	it('leaves the signs step open while a sign is', () => {
		expect(signingDone(steps, [], 2).has('signs')).toBe(false);
		expect(signingDone(steps, [], 0).has('signs')).toBe(true);
	});
});

describe('viewingUsed', () => {
	const row = { done: false, mark: null, answer: null };

	it('is a tick, a mark, an answer or a photo', () => {
		expect(viewingUsed([], 0)).toBe(false);
		// A question written beforehand says nothing about a visit.
		expect(viewingUsed([row], 0)).toBe(false);
		expect(viewingUsed([{ ...row, done: true }], 0)).toBe(true);
		expect(viewingUsed([{ ...row, mark: 'good' }], 0)).toBe(true);
		expect(viewingUsed([{ ...row, answer: 'Bra' }], 0)).toBe(true);
		expect(viewingUsed([], 1)).toBe(true);
	});
});

describe('parseSigningForm', () => {
	it('reads the step and whether its box is ticked', () => {
		expect(parseSigningForm(form({ step: 'seen', done: 'on' }))).toEqual({
			step: 'seen',
			done: true
		});
		expect(parseSigningForm(form({ step: 'contract' }))).toEqual({
			step: 'contract',
			done: false
		});
	});

	it('refuses the signs step and anything else', () => {
		expect(parseSigningForm(form({ step: 'signs', done: 'on' }))).toBeNull();
		expect(parseSigningForm(form({ done: 'on' }))).toBeNull();
	});
});
