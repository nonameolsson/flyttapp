import { describe, expect, it, vi } from 'vitest';
import { recordStage } from './job-runs.ts';

function fakeAdmin() {
	const rows: Record<string, unknown>[] = [];
	const admin = {
		from: () => ({
			insert: (row: Record<string, unknown>) => {
				rows.push(row);
				return Promise.resolve({ error: null });
			}
		})
	};
	return { admin: admin as never, rows };
}

describe('recordStage', () => {
	it('records the counts of a stage that worked', async () => {
		const { admin, rows } = fakeAdmin();
		const outcome = await recordStage(admin, 'run-1', 'alerts', () =>
			Promise.resolve({ sent: 2, held: 1 })
		);
		expect(outcome).toEqual({ sent: 2, held: 1 });
		expect(rows).toHaveLength(1);
		expect(rows[0]).toMatchObject({
			run_id: 'run-1',
			stage: 'alerts',
			counts: { sent: 2, held: 1 },
			errors: null
		});
	});

	it('records a stage that throws as failed and lets the run go on', async () => {
		const { admin, rows } = fakeAdmin();
		const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
		const outcome = await recordStage(admin, 'run-1', 'summaries', () =>
			Promise.reject(new Error('overloaded'))
		);
		expect(outcome).toEqual({ error: 'overloaded' });
		expect(rows[0]).toMatchObject({ stage: 'summaries', errors: 'overloaded' });
		logged.mockRestore();
	});
});
