import {
	dropKeptPhoto,
	keepPhoto,
	keptPhotos,
	markKeptPhotoFull,
	type PhotoScope
} from '#lib/viewing/kept-photos.ts';
import { shrinkPhoto, type PhotoFiles } from '#lib/viewing/photo.ts';
import { unsent } from '#lib/viewing/unsent.svelte.ts';

type Waiting = PhotoFiles & {
	id: string;
	at: number;
	item: string | null;
	/** When it was taken, when the queue asks (`takenAt`). */
	taken?: number | null;
};

type Options<Saved> = {
	userId: string;
	listingId: string;
	/** The move-in inspection's and the moving boxes' photos are kept apart from the viewing's. */
	scope?: PhotoScope;
	/** The address of one photo. */
	url: (id: string) => string;
	/** A photo has reached the server. */
	onsaved: (photo: Saved) => void;
	/**
	 * What to send as what the photo shows, or null while that is not on the
	 * server yet, so the photo waits.
	 */
	resolveItem?: (item: string | null) => Promise<{ item: string | null } | null>;
	/** Reads when a photo was taken, before it is redrawn. Without it, when it was added counts. */
	takenAt?: (file: File) => Promise<number | null>;
};

const RETRY_MIN_MS = 5_000;
const RETRY_MAX_MS = 60_000;
/** A photo is a few hundred kilobytes: longer than a tick may take on a weak signal. */
const TIMEOUT_MS = 60_000;

const jpeg = (bytes: ArrayBuffer) => new Blob([bytes], { type: 'image/jpeg' });

/**
 * Sends the photos of a viewing (issue #193) or of a move-in inspection (issue
 * #224) or of moving boxes (issue #354), one at a time and beside the page's own queue, so a slow photo never
 * holds up a tick. Each is kept in the browser until the server has it.
 */
export class PhotoQueue<Saved> {
	/** Not on the server yet, oldest first. */
	waiting = $state.raw<Waiting[]>([]);
	/** Being made small. */
	preparing = $state(0);
	/** The last attempt did not reach the server. */
	failed = $state(false);
	/** It did reach it then, but the server could not take the photo: not the reception's fault. */
	answered = $state(false);
	/** The listing has no room for more. */
	full = $state(false);
	/** The server takes no photos there any more, and what waited has been let go. */
	refused = $state(false);
	/** How many were let go that way, so that the page can say it. */
	lost = $state(0);
	/** So many photos come in from everyone that the server asks for a pause. */
	busy = $state(false);
	/** Reached the server, which could not read them: let go, as no new try would help. */
	unreadable = $state(0);
	/** Sent since nothing waited, for "photo 3 of 14". */
	sent = $state(0);
	/** Reached the server in this visit, for the page that comes after this one. */
	arrived = $state.raw<string[]>([]);
	/** Removed by the member, but not on the server while it can be undone. */
	hidden = $state.raw<string[]>([]);
	/** Photos of this visit, shown from the phone rather than fetched again. */
	local = $state.raw<Record<string, { photo: string; small: string }>>({});

	#options: Options<Saved>;
	#sending = false;
	#removing = 0;
	#left = false;
	#retryMs = RETRY_MIN_MS;
	#retry: ReturnType<typeof setTimeout> | undefined;

	constructor(options: Options<Saved>) {
		this.#options = options;
	}

	get listingId(): string {
		return this.#options.listingId;
	}

	/** Not on the server yet, those being made small included. */
	get count(): number {
		return this.waiting.length + this.preparing;
	}

	/** Attach to the page: picks up what was kept, and sends when it can. */
	start = () => {
		this.#left = false;
		// The rating page follows the viewing's photos only.
		if (!this.#options.scope) unsent.queue = this;
		const wake = () => {
			if (document.visibilityState !== 'visible') return;
			this.#retryMs = RETRY_MIN_MS;
			this.send();
		};
		window.addEventListener('online', wake);
		document.addEventListener('visibilitychange', wake);
		void this.#pickUp();
		return () => {
			this.#left = true;
			clearTimeout(this.#retry);
			window.removeEventListener('online', wake);
			document.removeEventListener('visibilitychange', wake);
			for (const { photo, small } of Object.values(this.local)) {
				URL.revokeObjectURL(photo);
				URL.revokeObjectURL(small);
			}
		};
	};

	async #pickUp() {
		try {
			const kept = await keptPhotos(this.#options.userId, this.#options.scope);
			for (const { id, at, photo, small, item, taken, listingId } of kept)
				if (listingId === this.#options.listingId && !this.waiting.some((one) => one.id === id))
					this.#add({ id, at, item, taken, photo: jpeg(photo), small: jpeg(small) });
		} catch {
			// The browser keeps nothing: photos live as long as the page.
		}
		this.send();
	}

	#add(photo: Waiting) {
		this.waiting = [...this.waiting, photo].sort((a, b) => a.at - b.at);
		this.local = {
			...this.local,
			[photo.id]: {
				photo: URL.createObjectURL(photo.photo),
				small: URL.createObjectURL(photo.small)
			}
		};
	}

	/** Adds photos of a check, or of the home. Answers how many files could not be read. */
	async add(files: File[], item: string | null): Promise<number> {
		const { userId, listingId } = this.#options;
		let unreadable = 0;
		if (this.count === 0) this.sent = 0;
		this.preparing += files.length;
		// One at a time: a phone has room for few full-size photos in memory.
		for (const file of files) {
			const taken = await this.#options.takenAt?.(file);
			const files = await shrinkPhoto(file);
			if (files) {
				const photo = { id: crypto.randomUUID(), at: Date.now(), item, taken, ...files };
				try {
					await keepPhoto({
						id: photo.id,
						at: photo.at,
						item,
						taken,
						userId,
						listingId,
						scope: this.#options.scope,
						photo: await files.photo.arrayBuffer(),
						small: await files.small.arrayBuffer()
					});
				} catch {
					// Not kept: it is still sent from here.
				}
				this.#add(photo);
				this.send();
			} else unreadable += 1;
			this.preparing -= 1;
		}
		return unreadable;
	}

	/** Off the page at once; `remove()` or `restore()` follows. */
	hide(id: string) {
		this.hidden = [...this.hidden, id];
	}

	restore(id: string) {
		this.hidden = this.hidden.filter((one) => one !== id);
	}

	/**
	 * Removes a photo that was hidden, and shows it again when that failed.
	 * `removed` runs before it is shown, so it cannot flash back.
	 */
	async removeHidden(id: string, removed: (id: string) => void): Promise<boolean> {
		const done = await this.remove(id);
		if (done) removed(id);
		this.restore(id);
		return done;
	}

	/** False when the server could not be reached; the photo is then still there. */
	async remove(id: string): Promise<boolean> {
		this.#removing += 1;
		try {
			return await this.#remove(id);
		} finally {
			this.#removing -= 1;
		}
	}

	async #remove(id: string): Promise<boolean> {
		// Also when it is only waiting: it may just have arrived.
		const waited = this.waiting.some((one) => one.id === id);
		if (!waited || !this.full) {
			try {
				const response = await fetch(this.#options.url(id), {
					method: 'DELETE',
					// The page may be on its way out: the undo was never used.
					keepalive: true,
					redirect: 'error',
					signal: AbortSignal.timeout(TIMEOUT_MS)
				});
				if (!response.ok && !waited) return false;
			} catch {
				if (!waited) return false;
			}
		}
		this.arrived = this.arrived.filter((one) => one !== id);
		await this.#done(id);
		if (this.full) {
			this.full = false;
			this.send();
		}
		return true;
	}

	/** Until what can be sent now has been sent, or could not be. */
	async settled() {
		this.send();
		while (this.#removing > 0 || this.#sending || (this.preparing > 0 && !this.failed))
			await new Promise((done) => setTimeout(done, 50));
	}

	send = () => {
		clearTimeout(this.#retry);
		void this.#flush();
	};

	async #flush() {
		if (this.#sending) return;
		this.#sending = true;
		try {
			while (this.waiting.length > 0) {
				const photo = this.waiting[0];
				const outcome = await this.#put(photo);
				if (outcome === 'full') {
					this.full = true;
					void markKeptPhotoFull(photo.id).catch(() => {});
					return;
				}
				if (outcome === 'failed') {
					this.failed = true;
					if (this.#left) return;
					this.#retry = setTimeout(this.send, this.#retryMs);
					this.#retryMs = Math.min(this.#retryMs * 2, RETRY_MAX_MS);
					return;
				}
				this.failed = false;
				this.full = false;
				this.#retryMs = RETRY_MIN_MS;
				if (outcome === 'unreadable') {
					this.unreadable += 1;
					await this.#done(photo.id);
					continue;
				}
				if (outcome === 'gone') {
					this.refused = true;
					this.lost += 1;
					await this.#done(photo.id);
					continue;
				}
				// Removed while it was on its way: the removal follows it.
				if (this.waiting.some((one) => one.id === photo.id)) {
					this.sent += 1;
					this.arrived = [...this.arrived, photo.id];
					this.#options.onsaved(outcome);
				} else void fetch(this.#options.url(photo.id), { method: 'DELETE' }).catch(() => {});
				await this.#done(photo.id);
			}
			this.failed = false;
		} finally {
			this.#sending = false;
		}
	}

	async #put(photo: Waiting): Promise<Saved | 'full' | 'gone' | 'unreadable' | 'failed'> {
		this.answered = this.busy = false;
		try {
			let { item } = photo;
			if (this.#options.resolveItem) {
				const resolved = await this.#options.resolveItem(item);
				if (!resolved) return 'failed';
				item = resolved.item;
			}
			const body = new FormData();
			body.set('photo', photo.photo);
			body.set('small', photo.small);
			if (item) body.set('item', item);
			const taken = this.#options.takenAt ? photo.taken : photo.at;
			// eslint-disable-next-line svelte/prefer-svelte-reactivity -- never rendered
			if (taken) body.set('taken', new Date(taken).toISOString());
			const response = await fetch(this.#options.url(photo.id), {
				method: 'PUT',
				headers: { accept: 'application/json' },
				body,
				// Signed out: the redirect to the sign-in page is not an answer.
				redirect: 'error',
				signal: AbortSignal.timeout(TIMEOUT_MS)
			});
			this.answered = true;
			if (response.status === 409) return 'full';
			// What it shows was removed, and the photo with it.
			if (response.status === 410) return 'gone';
			if (response.status === 415) return 'unreadable';
			this.busy = response.status === 429;
			if (!response.ok) return 'failed';
			return ((await response.json()) as { photo: Saved }).photo;
		} catch {
			return 'failed';
		}
	}

	async #done(id: string) {
		this.waiting = this.waiting.filter((one) => one.id !== id);
		try {
			await dropKeptPhoto(id);
		} catch {
			// It was never kept.
		}
	}
}
