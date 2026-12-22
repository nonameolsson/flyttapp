import { describe, expect, it } from 'vitest';
import { moveSlip, type FeedPlan } from './move-plan.ts';

const signed = (id: string, changed_at = '2026-12-20T10:00:00Z') => ({
	id,
	title: `Hem ${id}`,
	address: null,
	type: 'apartment' as const,
	listing_status: [
		{ status: 'saved' as const, changed_at: '2026-12-01T10:00:00Z' },
		{ status: 'signed' as const, changed_at }
	]
});

const plan = (id: string, over: Partial<FeedPlan> = {}): FeedPlan => ({
	id: `plan-${id}`,
	move_in_on: '2027-02-01',
	created_at: '2026-12-21T10:00:00Z',
	listing: signed(id),
	move_task: [{ id: 't', kind: 'movers', title: null, due_on: '2027-01-05', done_at: null }],
	...over
});

const context = {
	today: '2026-12-22',
	now: new Date('2026-12-22T10:00:00Z'),
	askedPlanId: null,
	language: 'sv' as const
};

describe('moveSlip', () => {
	it('shows the plan of a signed home and what is next', () => {
		expect(moveSlip([plan('a')], [signed('a')], context)).toMatchObject({
			kind: 'plan',
			done: 0,
			total: 1,
			next: { title: 'Boka flyttfirma eller hyrbil', due_on: '2027-01-05' },
			askSearch: false
		});
	});

	it('offers a plan for two weeks after signing', () => {
		expect(moveSlip([], [signed('a')], context)).toMatchObject({ kind: 'offer' });
		expect(moveSlip([], [signed('a', '2026-12-01T10:00:00Z')], context)).toBeNull();
	});

	it('says nothing when the home is no longer signed, or plans could not be read', () => {
		const declined = {
			...signed('a'),
			listing_status: [{ status: 'declined' as const, changed_at: '2026-12-21T12:00:00Z' }]
		};
		expect(moveSlip([plan('a', { listing: declined })], [declined], context)).toBeNull();
		expect(moveSlip(null, [signed('a')], context)).toBeNull();
	});

	it('asks once whether the search is over', () => {
		const over = plan('a', {
			move_task: [
				{
					id: 't',
					kind: 'movers',
					title: null,
					due_on: '2026-12-01',
					done_at: '2026-12-02T10:00:00Z'
				}
			]
		});
		expect(moveSlip([over], [signed('a')], context)).toMatchObject({ askSearch: true });
		expect(moveSlip([over], [signed('a')], { ...context, askedPlanId: 'plan-a' })).toBeNull();
	});
});
