// Photos not sent yet, kept in the browser's database: a photo taken through
// the page is nowhere else, not even in the phone's own library. The rest of
// a viewing's unsaved changes are in localStorage (viewing.ts), which has no
// room for pictures. Every function throws when the browser keeps nothing
// (private mode), and the callers go on without.

/** Whose queue a kept photo belongs to; the viewing's photos have none. */
export type PhotoScope = 'inspection' | 'boxes' | 'move' | 'friend';

export type KeptPhoto = {
	id: string;
	scope?: PhotoScope;
	userId: string;
	listingId: string;
	at: number;
	/** Bytes rather than a Blob, which Safari has lost between visits. */
	photo: ArrayBuffer;
	small: ArrayBuffer;
	/** What it shows: the check of a viewing, or a room or fault of an inspection, or a moving box. */
	item: string | null;
	/** When it was taken, where that is asked for; null when nobody can say. */
	taken?: number | null;
	/** The listing had no room for it: opening the checklist is not enough to send it. */
	full?: true;
};

const DATABASE = 'flyttapp-viewing-photos';
const STORE = 'photos';
/** As long as the other unsaved changes. */
const KEPT_MS = 30 * 24 * 60 * 60 * 1000;
/** A friend has no account, and nowhere to sign out: as long as a link can take photos (spec 7.19). */
const FRIEND_KEPT_MS = 14 * 24 * 60 * 60 * 1000;

const tooOld = ({ scope, at }: KeptPhoto, now: number) =>
	now - at >= (scope === 'friend' ? FRIEND_KEPT_MS : KEPT_MS);

function open(): Promise<IDBDatabase> {
	return new Promise((resolve, reject) => {
		const request = indexedDB.open(DATABASE, 1);
		request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'id' });
		request.onsuccess = () => resolve(request.result);
		request.onerror = () => reject(request.error ?? new Error('Not opened'));
	});
}

async function run<T>(
	mode: IDBTransactionMode,
	work: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T> {
	const database = await open();
	try {
		return await new Promise((resolve, reject) => {
			const transaction = database.transaction(STORE, mode);
			const request = work(transaction.objectStore(STORE));
			transaction.oncomplete = () => resolve(request.result);
			transaction.onerror = transaction.onabort = () =>
				reject(transaction.error ?? new Error('Not saved'));
		});
	} finally {
		database.close();
	}
}

const getAll = (store: IDBObjectStore) => store.getAll() as IDBRequest<KeptPhoto[]>;

export async function keepPhoto(photo: KeptPhoto): Promise<void> {
	await run('readwrite', (store) => store.put(photo));
}

/** Notes that the listing had no room for a kept photo, for the feed to say. */
export async function markKeptPhotoFull(id: string): Promise<void> {
	const kept = await run('readonly', (store) => store.get(id) as IDBRequest<KeptPhoto | undefined>);
	if (kept && !kept.full) await keepPhoto({ ...kept, full: true });
}

export async function dropKeptPhoto(id: string): Promise<void> {
	await run('readwrite', (store) => store.delete(id));
}

/** This member's photos of one kind on this device, oldest first; those too old are left out. */
export async function keptPhotos(
	userId: string,
	scope?: PhotoScope,
	now = Date.now()
): Promise<KeptPhoto[]> {
	const all = await run('readonly', getAll);
	return all
		.filter((photo) => photo.userId === userId && photo.scope === scope && !tooOld(photo, now))
		.sort((a, b) => a.at - b.at);
}

/** Whether photos of a viewing are still only on this device, whoever took them. */
export async function arePhotosKept(listingId: string): Promise<boolean> {
	try {
		const all = await run('readonly', getAll);
		return all.some((photo) => photo.listingId === listingId && !photo.scope);
	} catch {
		// Nothing is kept in private mode.
		return false;
	}
}

/** Removes what is kept: what is too old, or everything when a member signs out. */
export async function dropKeptPhotos(which: 'old' | 'all', now = Date.now()): Promise<void> {
	if (which === 'all') {
		await run('readwrite', (store) => store.clear());
		return;
	}
	const all = await run('readonly', getAll);
	for (const photo of all) if (tooOld(photo, now)) await dropKeptPhoto(photo.id);
}
