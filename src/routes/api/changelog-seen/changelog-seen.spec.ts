import { describe, expect, it, vi } from 'vitest';
import { SHIPPED_ANCHORS } from '#lib/changelog/shipped.ts';
import { GET, POST } from './+server.ts';

const [newest, second, third] = SHIPPED_ANCHORS;

/** A stand-in for the member's Supabase client, whose profile has seen `seen`. */
function setUp(seen: string | null, body?: unknown) {
	const update = vi.fn(() => ({ eq: () => Promise.resolve({ error: null }) }));
	const select = () => ({
		eq: () => ({ single: () => Promise.resolve({ data: { changelog_seen: seen }, error: null }) })
	});
	const event = {
		request: new Request('http://localhost/api/changelog-seen', {
			method: 'POST',
			body: JSON.stringify(body)
		}),
		locals: { user: { id: 'u1' }, supabase: { from: () => ({ select, update }) } }
	} as unknown as Parameters<typeof POST>[0];
	return { update, event };
}

describe('the changelog entry a member has seen', () => {
	it.each([
		['the first one', null],
		['a newer one', third],
		['one after an entry no longer in the file', 'gone']
	])('saves %s', async (_, seen) => {
		const { update, event } = setUp(seen, { anchor: second });
		expect((await POST(event)).status).toBe(204);
		expect(update).toHaveBeenCalledExactlyOnceWith({ changelog_seen: second });
	});

	it('never goes back to an older one', async () => {
		const { update, event } = setUp(newest, { anchor: second });
		expect((await POST(event)).status).toBe(204);
		expect(update).not.toHaveBeenCalled();
	});

	it('refuses what is not an entry', async () => {
		const { update, event } = setUp(null, { anchor: 'something else' });
		await expect(POST(event)).rejects.toMatchObject({ status: 400 });
		expect(update).not.toHaveBeenCalled();
	});

	it('answers with what was seen and what there is', async () => {
		const response = await GET(setUp(second).event);
		expect(await response.json()).toEqual({ anchors: SHIPPED_ANCHORS, seen: second });
	});
});
