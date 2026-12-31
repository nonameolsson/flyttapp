import { describe, expect, it } from 'vitest';
import { saveBoxChange, saveBoxPhoto } from './moving-boxes.ts';

type Client = Parameters<typeof saveBoxChange>[0];
type Failure = { code?: string; message: string } | null;

/** A member's client: the row each read finds, and what an insert answers. */
function member({ row = null, insert = null }: { row?: unknown; insert?: Failure } = {}) {
	const writes: [string, unknown?][] = [];
	const answer = (error: Failure) => {
		const query = {
			eq: () => query,
			select: () => query,
			maybeSingle: () => Promise.resolve({ data: row, error }),
			then: (resolve: (value: { error: Failure }) => void) => resolve({ error })
		};
		return query;
	};
	const supabase = {
		from: () => ({
			select: () => answer(null),
			insert: (values: unknown) => {
				writes.push(['insert', values]);
				return answer(insert);
			},
			update: (values: unknown) => {
				writes.push(['update', values]);
				return answer(null);
			},
			delete: () => {
				writes.push(['delete']);
				return answer(null);
			}
		})
	};
	return { supabase: supabase as unknown as Client, writes };
}

const TAKEN = {
	code: '23505',
	message: 'duplicate key value violates unique constraint "moving_box_number_key"'
};

describe('saveBoxChange', () => {
	it('adds a box, and says when its number or the room for it is gone', async () => {
		const change = { type: 'box', id: 'b', number: 3 } as const;
		const added = member();
		expect(await saveBoxChange(added.supabase, 'p', change)).toBe('saved');
		expect(added.writes).toEqual([
			['insert', expect.objectContaining({ id: 'b', plan_id: 'p', number: 3 })]
		]);
		expect(await saveBoxChange(member({ insert: TAKEN }).supabase, 'p', change)).toBe('taken');
		const full = member({ insert: { message: 'too_many_boxes' } });
		expect(await saveBoxChange(full.supabase, 'p', change)).toBe('full');
	});

	it('sent again, a new box keeps its number', async () => {
		const { supabase, writes } = member({ row: { contents: null, updated_by: 'a' } });
		expect(await saveBoxChange(supabase, 'p', { type: 'box', id: 'b', number: 3 })).toBe('saved');
		expect(writes).toEqual([]);
	});

	it('drops a change to a box that is gone', async () => {
		const { supabase, writes } = member();
		expect(await saveBoxChange(supabase, 'p', { type: 'box', id: 'b', heavy: true })).toBe('saved');
		// Its text is said to have no box, so that the page can keep it.
		const text = { type: 'box', id: 'b', contents: 'Glas', was: '' } as const;
		expect(await saveBoxChange(supabase, 'p', text)).toBe('gone');
		expect(writes).toEqual([]);
	});

	it('never writes over what the other member wrote unseen', async () => {
		const row = { contents: 'Glas', updated_by: 'bea' };
		const change = { type: 'box', id: 'b', contents: 'Böcker' } as const;
		const unseen = member({ row });
		expect(await saveBoxChange(unseen.supabase, 'p', { ...change, was: '' })).toEqual({
			theirs: { contents: 'Glas', by: 'bea' }
		});
		expect(unseen.writes).toEqual([]);
		const seen = member({ row });
		expect(await saveBoxChange(seen.supabase, 'p', { ...change, was: 'Glas' })).toBe('saved');
		expect(seen.writes).toHaveLength(1);
	});
});

describe('saveBoxPhoto', () => {
	it('says when the box is gone or the plan is full', async () => {
		const files = { photo: new Uint8Array(), small: new Uint8Array() };
		const save = (message: string) =>
			saveBoxPhoto(member({ insert: { message } }).supabase, 'f', files, 'b', null);
		expect(await save('moving_box_gone')).toBe('gone');
		expect(await save('too_many_photos')).toBe('full');
	});
});
