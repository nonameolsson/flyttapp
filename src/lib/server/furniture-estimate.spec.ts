import type { SupabaseClient } from '@supabase/supabase-js';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('$app/env/private', () => ({ ANTHROPIC_API_KEY: undefined }));

import type { Database } from '#lib/supabase/database.types.ts';
import { loadEstimates } from './furniture-estimate.ts';

type Answer = { data: unknown[] | null; error: { message: string } | null };

/** Each table answers the same, however it is asked. */
function supabase(tables: Record<string, Answer>) {
	return {
		from: (table: string) => {
			const query = {
				select: () => query,
				order: () => query,
				eq: () => query,
				neq: () => query,
				then: (done: (answer: Answer) => unknown) =>
					Promise.resolve(tables[table] ?? { data: [], error: null }).then(done)
			};
			return query;
		}
	} as unknown as SupabaseClient<Database>;
}

const sofa = { id: 'a', name: 'Soffa', width_cm: 200, depth_cm: 90, coming: true };
const plans = [{ url: 'https://example.com/plan.png' }];
const broken: Answer = { data: null, error: { message: 'no answer' } };

afterEach(() => vi.restoreAllMocks());

describe('loadEstimates', () => {
	it('has no furniture to try when none is saved', async () => {
		const estimates = await loadEstimates(supabase({}));
		expect(estimates).toMatchObject({ any: false, saved: false, failed: false });
		expect(estimates.estimate('home', plans, true)).toBeNull();
	});

	it('knows furniture that stays behind from no furniture', async () => {
		const estimates = await loadEstimates(
			supabase({ furniture: { data: [{ ...sofa, coming: false }], error: null } })
		);
		expect(estimates).toMatchObject({ any: false, saved: true, failed: false });
	});

	it('gives the reason for a plan that is not read', async () => {
		const estimates = await loadEstimates(supabase({ furniture: { data: [sofa], error: null } }));
		expect(estimates).toMatchObject({ any: true, saved: true, failed: false });
		expect(estimates.estimate('home', plans, true)).toEqual({ reason: 'unread' });
	});

	it.each(['furniture', 'plan_scale', 'plan_rooms', 'plan_reading', 'plan_measure'])(
		'says that it failed when %s cannot be read, and gives no answer',
		async (table) => {
			vi.spyOn(console, 'error').mockImplementation(() => {});
			const estimates = await loadEstimates(
				supabase({ furniture: { data: [sofa], error: null }, [table]: broken })
			);
			expect(estimates).toMatchObject({ any: true, failed: true });
			expect(estimates.estimate('home', plans, true)).toBeNull();
		}
	);
});
