import { describe, expect, it } from 'vitest';
import {
	setHidden,
	setStatus,
	statusStep,
	undoStatus,
	type ListingState
} from './listing-changes.ts';

const saved = {
	id: 's1',
	status: 'saved' as const,
	viewing_at: null,
	answer_by: null,
	changed_by: 'sam',
	changed_at: '2026-12-18T10:00:00Z'
};
const state: ListingState = { status: saved, history: [saved], hidden: null };
const applied = () => statusStep({ status: 'applied', viewing_at: null, answer_by: null }, 'alex');

describe('a status change before the server has answered', () => {
	it('is the status and the newest line of the history', () => {
		const step = applied();
		const next = setStatus(step)(state);
		expect(next.status).toMatchObject({ status: 'applied', changed_by: 'alex' });
		expect(next.history.map((row) => row.status)).toEqual(['applied', 'saved']);
	});

	it('is not added twice when the server’s row is loaded', () => {
		const step = applied();
		step.savedId = 's2';
		const row = { ...step.row, id: 's2' };
		const loaded = { ...state, status: row, history: [row, saved] };
		expect(setStatus(step)(loaded)).toBe(loaded);
	});

	it('can be undone while it is still being saved, and after', () => {
		const step = applied();
		const undo = undoStatus(step, saved);
		expect(undo(setStatus(step)(state))).toEqual(state);

		step.savedId = 's2';
		const row = { ...step.row, id: 's2' };
		expect(undo({ ...state, status: row, history: [row, saved] })).toEqual(state);
		// The undo is loaded already: nothing more is taken away.
		expect(undo(state)).toEqual(state);
	});
});

describe('hiding', () => {
	it('keeps who hid it first, and goes both ways', () => {
		const hidden = setHidden(true, 'alex')(state);
		expect(hidden.hidden?.hidden_by).toBe('alex');
		expect(setHidden(true, 'sam')(hidden)).toBe(hidden);
		expect(setHidden(false)(hidden).hidden).toBeNull();
	});
});
