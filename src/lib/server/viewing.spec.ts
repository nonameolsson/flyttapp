import { describe, expect, it, vi } from 'vitest';

vi.mock('$app/env/private', () => ({ ANTHROPIC_API_KEY: undefined }));

const { loadViewingState, saveViewingChange } = await import('./viewing.ts');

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

describe('a door that both members measure', () => {
	const measure = { plan_url: 'p', room: '', x: 0.4, y: 0.5, door_cm: 80, was: { door_cm: null } };
	const saveDoor = (saved: { width_cm: number | null; updated_by: string } | null, change = {}) => {
		const upserts: unknown[] = [];
		const read = {
			match: () => read,
			maybeSingle: () => Promise.resolve({ data: saved, error: null })
		};
		const from = () => ({
			select: () => read,
			upsert: (row: unknown) => {
				upserts.push(row);
				return Promise.resolve({ error: null });
			}
		});
		const supabase = { from } as unknown as Parameters<typeof saveViewingChange>[0];
		return saveViewingChange(supabase, { userId: 'alex' }, 'l1', {
			type: 'measure',
			measure: { ...measure, ...change }
		}).then((outcome) => ({ outcome, upserts }));
	};
	const row = { listing_id: 'l1', plan_url: 'p', x: 0.4, y: 0.5 };

	it('is not replaced unseen', async () => {
		expect(await saveDoor({ width_cm: 73, updated_by: 'sam' })).toEqual({
			outcome: { theirs: { by: 'sam', lengths: { door_cm: 73 } } },
			upserts: []
		});
	});

	it('is saved over their own, and says nothing about the front door', async () => {
		expect(await saveDoor({ width_cm: 73, updated_by: 'alex' })).toEqual({
			outcome: 'saved',
			upserts: [{ ...row, width_cm: 80 }]
		});
	});

	it('keeps its row when the width is taken away, as it may be the front door', async () => {
		expect(await saveDoor(null, { door_cm: undefined, remove: true })).toEqual({
			outcome: 'saved',
			upserts: [{ ...row, width_cm: null }]
		});
	});
});

describe('what the other phone reads', () => {
	const notes = [
		{ id: 'n1', author_id: 'sam', body: 'Ljust kök', created_at: '2026-12-22T09:00:00Z' }
	];
	const door = [
		{ plan_url: 'p', x: 0.4, y: 0.5, width_cm: 73, updated_by: 'sam', updated_at: '2026-12-22' }
	];
	const read = (answers: Record<string, { data: unknown; error: { code: string } | null }>) => {
		const from = (table: string) => {
			const query = {
				select: () => query,
				eq: () => query,
				not: () => query,
				order: () => query,
				then: (done: (answer: unknown) => unknown) => Promise.resolve(answers[table]).then(done)
			};
			return query;
		};
		return loadViewingState({ from } as unknown as Parameters<typeof loadViewingState>[0], 'l1');
	};

	it('is the checklist, the notes, the photos and the measurements together', async () => {
		expect(
			await read({
				viewing_check: { data: [], error: null },
				listing_note: { data: notes, error: null },
				viewing_photo: { data: [], error: null },
				plan_measure: { data: [], error: null },
				plan_door: { data: door, error: null }
			})
		).toEqual({
			rows: [],
			notes,
			photos: [],
			measures: [expect.objectContaining({ room: '', x: 0.4, door_cm: 73, width_cm: null })]
		});
	});

	it('is nothing when the notes could not be read, so the page keeps what it shows', async () => {
		vi.spyOn(console, 'error').mockImplementationOnce(() => {});
		expect(
			await read({
				viewing_check: { data: [], error: null },
				listing_note: { data: null, error: { code: '500' } },
				viewing_photo: { data: [], error: null },
				plan_measure: { data: [], error: null },
				plan_door: { data: door, error: null }
			})
		).toBeNull();
	});
});
