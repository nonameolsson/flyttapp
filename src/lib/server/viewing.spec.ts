import { describe, expect, it, vi } from 'vitest';

vi.mock('$app/env/private', () => ({ ANTHROPIC_API_KEY: undefined }));

const { saveViewingChange } = await import('./viewing.ts');

/** A client with one saved item, that notes what is written. */
function client(saved: { answer: string | null; updated_by: string | null } | null) {
	const upserts: Record<string, unknown>[] = [];
	const read = {
		eq: () => read,
		maybeSingle: () => Promise.resolve({ data: saved, error: null })
	};
	const from = () => ({
		select: () => read,
		upsert: (row: Record<string, unknown>) => {
			upserts.push(row);
			return Promise.resolve({ error: null });
		}
	});
	return { supabase: { from } as unknown as Parameters<typeof saveViewingChange>[0], upserts };
}

const save = (supabase: Parameters<typeof saveViewingChange>[0], answer: string, was: string) =>
	saveViewingChange(supabase, { userId: 'alex' }, 'l1', {
		type: 'item',
		kind: 'check',
		item: 'damp',
		answer,
		was
	});

describe('two members on the same answer', () => {
	it('does not replace an answer the member has not seen', async () => {
		const { supabase, upserts } = client({ answer: 'Mögel', updated_by: 'sam' });
		expect(await save(supabase, 'Torrt', '')).toEqual({ theirs: { answer: 'Mögel', by: 'sam' } });
		expect(upserts).toEqual([]);
	});

	it('saves over what the member has seen, wrote themselves, or sent already', async () => {
		for (const [saved, was] of [
			[{ answer: 'Mögel', updated_by: 'sam' }, 'Mögel'],
			[{ answer: 'Torr', updated_by: 'alex' }, ''],
			[{ answer: 'Torrt', updated_by: 'sam' }, ''],
			[{ answer: null, updated_by: 'sam' }, 'Mögel'],
			[null, '']
		] as const) {
			const { supabase, upserts } = client(saved);
			expect(await save(supabase, 'Torrt', was)).toBe('saved');
			expect(upserts).toHaveLength(1);
		}
	});
});
