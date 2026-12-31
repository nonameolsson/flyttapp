import { describe, expect, it, vi } from 'vitest';
import { POST } from './+server.ts';

const ID = '11111111-1111-4111-8111-111111111111';

/** Records the update's filters; the count that follows answers 2. */
function call(body: unknown, user: { id: string } | null = { id: 'u1' }) {
	const filters: [string, unknown][] = [];
	const updated = vi.fn();
	const chain = (result: object) => {
		const query = {
			eq: (column: string, value: unknown) => (filters.push([column, value]), query),
			is: () => query,
			then: (done: (value: object) => unknown) => Promise.resolve(result).then(done)
		};
		return query;
	};
	const supabase = {
		from: () => ({
			update: (values: object) => (updated(values), chain({ error: null })),
			select: () => chain({ count: 2, error: null })
		})
	};
	const request = new Request('http://x/', { method: 'POST', body: JSON.stringify(body) });
	const response = POST({ request, locals: { user, supabase } } as never) as Promise<Response>;
	return { response, filters, updated };
}

describe('POST /api/notifications/open', () => {
	it.each([
		[{ id: ID }, ['id', ID]],
		[{ listingId: ID }, ['listing_id', ID]],
		[{ url: '/?new=a,b' }, ['url', '/?new=a,b']]
	])('opens and reads the member’s own by %o', async (body, filter) => {
		const { response, filters, updated } = call(body);
		expect(await (await response).json()).toEqual({ unread: 2 });
		expect(filters).toContainEqual(['user_id', 'u1']);
		expect(filters).toContainEqual(filter);
		expect(Object.keys(updated.mock.calls[0][0] as object)).toEqual(['read_at', 'opened_at']);
	});

	it('refuses anything else', async () => {
		await expect(call({ id: 'x' }).response).rejects.toMatchObject({ status: 400 });
		await expect(call({ url: 'https://example.com' }).response).rejects.toMatchObject({
			status: 400
		});
		await expect(call(null).response).rejects.toMatchObject({ status: 400 });
		await expect(call({ id: ID }, null).response).rejects.toMatchObject({ status: 401 });
	});
});
