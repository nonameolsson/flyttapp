import { describe, expect, it } from 'vitest';
import type { InspectionChange } from '#lib/inspection.ts';
import { loadReportPhotos, saveInspectionChange } from './inspection.ts';

type Client = Parameters<typeof saveInspectionChange>[0];
type Failure = { code?: string; message: string } | null;

/** A member's client: the room as saved, and what each write answers. */
function member(steps: {
	room?: { note: string | null; updated_by: string | null } | null;
	insert?: Failure[];
}) {
	const writes: [string, string, unknown?][] = [];
	const inserts = [...(steps.insert ?? [])];
	const done = () => {
		const query = {
			eq: () => query,
			then: (resolve: (value: { error: Failure }) => void) => resolve({ error: null })
		};
		return query;
	};
	const supabase = {
		from: (table: string) => ({
			select: () => {
				const query = {
					eq: () => query,
					maybeSingle: () => Promise.resolve({ data: steps.room ?? null, error: null })
				};
				return query;
			},
			insert: (values: unknown) => {
				writes.push([table, 'insert', values]);
				return Promise.resolve({ error: inserts.shift() ?? null });
			},
			update: (values: unknown) => {
				writes.push([table, 'update', values]);
				return done();
			},
			delete: () => {
				writes.push([table, 'delete']);
				return done();
			}
		})
	};
	return { supabase: supabase as unknown as Client, writes };
}

const save = (supabase: Client, change: InspectionChange) =>
	saveInspectionChange(supabase, 'l', change);

describe('saveInspectionChange', () => {
	it('adds a room that has a kind, and drops a change to one that is gone', async () => {
		const added = member({});
		expect(
			await save(added.supabase, { type: 'room', id: 'r', kind: 'other', name: 'Förråd' })
		).toBe('saved');
		expect(added.writes).toEqual([
			['inspection_room', 'insert', { id: 'r', listing_id: 'l', kind: 'other', name: 'Förråd' }]
		]);
		const gone = member({});
		expect(await save(gone.supabase, { type: 'room', id: 'r', note: 'Repa' })).toBe('saved');
		expect(gone.writes).toEqual([]);
	});

	it('does not replace a note the member has not seen', async () => {
		const room = { note: 'Sams text', updated_by: 'sam' };
		const { supabase, writes } = member({ room });
		expect(await save(supabase, { type: 'room', id: 'r', note: 'Min text', was: '' })).toEqual({
			theirs: { note: 'Sams text', by: 'sam' }
		});
		expect(writes).toEqual([]);
		// Seen, or the same words: saved.
		expect(await save(supabase, { type: 'room', id: 'r', note: 'Ny', was: 'Sams text' })).toBe(
			'saved'
		);
		expect(await save(supabase, { type: 'room', id: 'r', note: 'Sams text', was: '' })).toBe(
			'saved'
		);
		expect(writes).toHaveLength(2);
	});

	it('says when there is no room for more', async () => {
		const { supabase } = member({ insert: [{ code: 'P0001', message: 'too_many_rooms' }] });
		expect(await save(supabase, { type: 'room', id: 'r', kind: 'hall' })).toBe('full');
	});

	it('keeps a fault whose room the other member removed', async () => {
		const { supabase, writes } = member({ insert: [{ code: '23503', message: 'foreign key' }] });
		const change: InspectionChange = {
			type: 'fault',
			id: 'f',
			room_id: 'r',
			body: 'Droppar',
			found_on: '2027-03-09'
		};
		expect(await save(supabase, change)).toBe('saved');
		expect(writes.map(([, , values]) => (values as { room_id: string | null }).room_id)).toEqual([
			'r',
			null
		]);
	});

	it('takes a fault sent twice as saved', async () => {
		const { supabase } = member({ insert: [{ code: '23505', message: 'duplicate key' }] });
		expect(
			await save(supabase, {
				type: 'fault',
				id: 'f',
				room_id: null,
				body: 'Droppar',
				found_on: '2027-03-09'
			})
		).toBe('saved');
	});
});

/** A member's client with these photos: each full file is `full` bytes, each small one 1. */
function gallery(ids: string[], full: number, missing: string[] = []) {
	const downloads: string[] = [];
	const supabase = {
		from: () => ({
			select: () => ({
				eq: () =>
					Promise.resolve({
						data: ids.map((id) => ({ id, path: `${id}.jpg`, small_path: `${id}-small.jpg` })),
						error: null
					})
			})
		}),
		storage: {
			from: () => ({
				download: (path: string) => {
					downloads.push(path);
					const size = path.endsWith('-small.jpg') ? 1 : full;
					return Promise.resolve(
						missing.includes(path)
							? { data: null, error: { message: 'gone' } }
							: { data: new Blob([new Uint8Array(size)]), error: null }
					);
				}
			})
		}
	};
	return { supabase: supabase as unknown as Client, downloads };
}

describe('loadReportPhotos', () => {
	const ids = Array.from({ length: 14 }, (_, i) => `p${i}`);

	it('fetches the full photos while they fit', async () => {
		const { supabase, downloads } = gallery(ids, 10);
		const photos = await loadReportPhotos(supabase, 'l', ids, 1000);
		expect(photos?.small).toBe(false);
		expect(photos?.files.size).toBe(14);
		expect(downloads).toHaveLength(14);
	});

	it('takes the small ones instead when the full ones are too large', async () => {
		const { supabase, downloads } = gallery(ids, 100);
		const photos = await loadReportPhotos(supabase, 'l', ids, 500);
		expect(photos?.small).toBe(true);
		expect(photos?.files.get('p0')).toHaveLength(1);
		// It stops fetching full photos once they are over.
		expect(downloads.filter((path) => !path.endsWith('-small.jpg'))).toHaveLength(6);
	});

	it('makes no report with a photo missing', async () => {
		const { supabase } = gallery(ids, 10, ['p3.jpg']);
		expect(await loadReportPhotos(supabase, 'l', ids, 1000)).toBeNull();
	});
});
