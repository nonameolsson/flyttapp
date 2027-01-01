import { describe, expect, it } from 'vitest';
import {
	alikeUndecided,
	inNewHome,
	isGone,
	leftToDecide,
	parseChoice,
	toGoThrough
} from './furniture-choice.ts';

describe('what becomes of the furniture', () => {
	it('reads a choice, and an empty one takes it back', () => {
		expect(parseChoice('sell')).toBe('sell');
		expect(parseChoice('')).toBeNull();
		expect(parseChoice('buy')).toBe('buy');
		expect(parseChoice('keep')).toBeUndefined();
	});

	it('shows what comes along and what is to be bought in the new home', () => {
		expect(inNewHome({ coming: true, choice: null })).toBe(true);
		expect(inNewHome({ coming: true, choice: 'bring' })).toBe(true);
		expect(inNewHome({ coming: false, choice: 'buy' })).toBe(true);
		expect(inNewHome({ coming: false, choice: 'sell' })).toBe(false);
		// Marked before there were choices.
		expect(inNewHome({ coming: false, choice: null })).toBe(false);
	});

	it('knows what is gone, also when the list is tidied', () => {
		const ticked = { list: 'part', done_at: '2027-01-01T10:00:00Z' };
		expect(isGone('sell', ticked, true)).toBe(true);
		expect(isGone('sell', null, true)).toBe(true);
		expect(isGone('sell', { ...ticked, done_at: null }, true)).toBe(false);
		expect(isGone('sell', null, false)).toBe(false);
		expect(isGone('bring', null, true)).toBe(false);
	});

	it('finds the alike pieces that are left to decide', () => {
		const chair = { width_cm: 45, depth_cm: 50, choice: null };
		const first = { ...chair, id: '1', name: 'Stol 1', choice: 'sell' as const };
		const alike = alikeUndecided(
			[
				first,
				{ ...chair, id: '2', name: 'Stol 2' },
				{ ...chair, id: '3', name: 'Stol 3', choice: 'bring' as const },
				{ ...chair, id: '4', name: 'Stol 4', width_cm: 60 },
				{ ...chair, id: '5', name: 'Pall 1' }
			],
			first
		);
		expect(alike.map(({ id }) => id)).toEqual(['2']);
	});

	it('counts what is left to decide', () => {
		expect(leftToDecide([{ choice: null }, { choice: 'sell' }, { choice: 'buy' }, {}])).toBe(2);
	});

	it('puts what stands on no drawing first, and keeps the order when a choice is made', () => {
		const pieces = [
			{ id: 'bed', choice: null },
			{ id: 'sofa', choice: null },
			{ id: 'desk', choice: null }
		];
		const order = (all: Parameters<typeof toGoThrough>[0]) =>
			toGoThrough(all, new Set(['bed'])).map(({ id }) => id);
		expect(order(pieces)).toEqual(['sofa', 'desk', 'bed']);
		expect(order([pieces[0], { id: 'sofa', choice: 'sell' }, pieces[2]])).toEqual([
			'sofa',
			'desk',
			'bed'
		]);
	});
});
