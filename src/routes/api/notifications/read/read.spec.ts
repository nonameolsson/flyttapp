import { describe, expect, it, vi } from 'vitest';
import { POST } from './+server.ts';

/** A stand-in for the member's Supabase client that records the update's filters. */
function setUp(body: unknown) {
	const query = {
		update: vi.fn(() => query),
		eq: vi.fn(() => query),
		is: vi.fn(() => query),
		lte: vi.fn(() => query),
		then: (done: (answer: { error: null }) => void) => done({ error: null })
	};
	const event = {
		request: new Request('http://localhost/api/notifications/read', {
			method: 'POST',
			body: JSON.stringify(body)
		}),
		locals: { user: { id: 'u1' }, supabase: { from: () => query } }
	} as unknown as Parameters<typeof POST>[0];
	return { query, event };
}

describe('marking notifications read', () => {
	it('keeps the microseconds of the newest notice seen', async () => {
		const upTo = '2026-12-22T08:00:00.123456+00:00';
		const { query, event } = setUp({ upTo });
		expect((await POST(event)).status).toBe(204);
		expect(query.lte).toHaveBeenCalledExactlyOnceWith('created_at', upTo);
		expect(query.eq).toHaveBeenCalledWith('user_id', 'u1');
	});

	it('refuses a time it cannot read', async () => {
		const { query, event } = setUp({ upTo: 'yesterday-ish' });
		await expect(POST(event)).rejects.toMatchObject({ status: 400 });
		expect(query.lte).not.toHaveBeenCalled();
	});
});
