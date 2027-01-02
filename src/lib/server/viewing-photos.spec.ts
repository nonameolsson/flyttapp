import { describe, expect, it, vi } from 'vitest';
import { removeQueuedPhotoFiles, saveViewingPhoto } from './viewing-photos.ts';

type Client = Parameters<typeof saveViewingPhoto>[0];
type Failure = { code?: string; message: string; status?: number } | null;

const photo = { id: 'p1', item: 'damp', uploaded_by: 'alex', created_at: '2026-12-22T09:00:00Z' };

/** A member's client: what each step answers, and what was sent to Storage. */
function member(steps: {
	insert?: Failure;
	uploadedAt?: string | null;
	upload?: Failure;
	uploadSmall?: Failure;
}) {
	const uploads: string[] = [];
	const inserts: unknown[] = [];
	const updates: unknown[] = [];
	const answer = (data: unknown) => {
		const query = {
			eq: () => query,
			select: () => query,
			maybeSingle: () => Promise.resolve({ data, error: null })
		};
		return query;
	};
	const supabase = {
		from: () => ({
			insert: (values: unknown) => {
				inserts.push(values);
				return Promise.resolve({ error: steps.insert ?? null });
			},
			select: () =>
				answer({
					path: 'h/l/p1.jpg',
					small_path: 'h/l/p1-small.jpg',
					uploaded_at: steps.uploadedAt ?? null
				}),
			update: (values: unknown) => {
				updates.push(values);
				return answer(photo);
			}
		}),
		storage: {
			from: () => ({
				upload: (path: string) => {
					uploads.push(path);
					return Promise.resolve({
						error: (path.includes('small') ? steps.uploadSmall : steps.upload) ?? null
					});
				}
			})
		}
	};
	return { supabase: supabase as unknown as Client, inserts, uploads, updates };
}

const save = (supabase: Client) =>
	saveViewingPhoto(
		supabase,
		'l',
		'p1',
		{ photo: new Uint8Array([1]), small: new Uint8Array([2]) },
		'damp'
	);

describe('saveViewingPhoto', () => {
	it('adds the row, both files, and that they are there', async () => {
		const { supabase, inserts, uploads, updates } = member({});
		expect(await save(supabase)).toEqual(photo);
		expect(inserts).toEqual([{ id: 'p1', listing_id: 'l', item: 'damp' }]);
		expect(uploads).toEqual(['h/l/p1.jpg', 'h/l/p1-small.jpg']);
		expect(updates).toHaveLength(1);
	});

	it('goes on where an earlier try stopped', async () => {
		const again = { code: '23505', message: 'duplicate key' };
		const rowOnly = member({ insert: again });
		expect(await save(rowOnly.supabase)).toEqual(photo);
		expect(rowOnly.uploads).toHaveLength(2);

		const fileToo = member({ insert: again, upload: { status: 409, message: 'exists' } });
		expect(await save(fileToo.supabase)).toEqual(photo);

		const all = member({ insert: again, uploadedAt: '2026-12-22T09:00:00Z' });
		expect(await save(all.supabase)).toEqual(photo);
		expect(all.uploads).toEqual([]);
	});

	it('says when the listing is full, and never marks a missing file as there', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const full = member({ insert: { code: 'P0001', message: 'too_many_photos' } });
		expect(await save(full.supabase)).toBe('full');
		expect(full.uploads).toEqual([]);
		const down = member({ upload: { status: 500, message: 'down' } });
		expect(await save(down.supabase)).toBe('failed');
		expect(down.updates).toEqual([]);
		const smallDown = member({ uploadSmall: { status: 500, message: 'down' } });
		expect(await save(smallDown.supabase)).toBe('failed');
		expect(smallDown.updates).toEqual([]);
	});
});

describe('removeQueuedPhotoFiles', () => {
	/** The server's client over a queue of paths. */
	function server(queue: string[], fileError: Failure = null) {
		const removed: string[] = [];
		const pruned: string[] = [];
		const from = (table: string) => ({
			select: () => ({
				order: () => ({
					limit: () => Promise.resolve({ data: queue.map((path) => ({ path })), error: null })
				})
			}),
			delete: () =>
				table !== 'viewing_photo_removal'
					? { is: () => ({ lt: () => (pruned.push(table), Promise.resolve({ error: null })) }) }
					: {
							in: (_: string, paths: string[]) => {
								queue = queue.filter((path) => !paths.includes(path));
								return Promise.resolve({ error: null });
							}
						}
		});
		const storage = {
			from: () => ({
				remove: (paths: string[]) => {
					if (!fileError) removed.push(...paths);
					return Promise.resolve({ error: fileError });
				}
			})
		};
		return { admin: { from, storage } as unknown as Client, removed, pruned, left: () => queue };
	}

	it('removes the files, then forgets them', async () => {
		const paths = Array.from({ length: 150 }, (_, i) => `h/l/${i}.jpg`);
		const { admin, removed, pruned, left } = server(paths);
		expect(await removeQueuedPhotoFiles(admin)).toEqual({ removed: 150 });
		// Rows whose file never came, of the viewing, the move-in inspection and the boxes.
		expect(pruned).toEqual(['viewing_photo', 'inspection_photo', 'moving_box_photo', 'move_photo']);
		expect(removed).toHaveLength(150);
		expect(left()).toEqual([]);
	});

	it('keeps them queued when Storage does not answer', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const { admin, left } = server(['h/l/1.jpg'], { message: 'down' });
		expect(await removeQueuedPhotoFiles(admin)).toMatchObject({ removed: 0 });
		expect(left()).toEqual(['h/l/1.jpg']);
	});
});
