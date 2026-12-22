import { dropKeptPhoto, keepPhoto, keptPhotos } from '#lib/viewing/kept-photos.ts';
import { shrinkPhoto, type PhotoFiles, type ViewingPhoto } from '#lib/viewing/photo.ts';

type Waiting = PhotoFiles & { id: string; at: number };

type Options = {
	userId: string;
	listingId: string;
	/** The address of one photo. */
	url: (id: string) => string;
	/** A photo has reached the server. */
	onsaved: (photo: ViewingPhoto) => void;
};

const RETRY_MIN_MS = 5_000;
const RETRY_MAX_MS = 60_000;
/** A photo is a few hundred kilobytes: longer than a tick may take on a weak signal. */
const TIMEOUT_MS = 60_000;

const jpeg = (bytes: ArrayBuffer) => new Blob([bytes], { type: 'image/jpeg' });

/**
 * Sends the viewing's photos (issue #193), one at a time and beside the
 * checklist's own queue, so a slow photo never holds up a tick. Each is kept
 * in the browser until the server has it.
 */
export class ViewingPhotos {
	/** Not on the server yet, oldest first. */
	waiting = $state.raw<Waiting[]>([]);
	/** Being made small. */
	preparing = $state(0);
	/** The last attempt did not reach the server. */
	failed = $state(false);
	/** The listing has no room for more. */
	full = $state(false);
	/** Photos of this visit, shown from the phone rather than fetched again. */
	local = $state.raw<Record<string, { photo: string; small: string }>>({});

	#options: Options;
	#sending = false;
	#left = false;
	#retryMs = RETRY_MIN_MS;
	#retry: ReturnType<typeof setTimeout> | undefined;

	constructor(options: Options) {
		this.#options = options;
	}

	get count(): number {
		return this.waiting.length + this.preparing;
	}

	/** Attach to the page: picks up what was kept, and sends when it can. */
	start = () => {
		this.#left = false;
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
			const kept = await keptPhotos(this.#options.userId);
			for (const { id, at, photo, small, listingId } of kept)
				if (listingId === this.#options.listingId && !this.waiting.some((one) => one.id === id))
					this.#add({ id, at, photo: jpeg(photo), small: jpeg(small) });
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

	/** Answers how many of the files could not be read. */
	async add(files: File[]): Promise<number> {
		const { userId, listingId } = this.#options;
		let unreadable = 0;
		this.preparing += files.length;
		// One at a time: a phone has room for few full-size photos in memory.
		for (const file of files) {
			const files = await shrinkPhoto(file);
			if (files) {
				const photo = { id: crypto.randomUUID(), at: Date.now(), ...files };
				try {
					await keepPhoto({
						id: photo.id,
						at: photo.at,
						userId,
						listingId,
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

	/** False when the server could not be reached; the photo is then still there. */
	async remove(id: string): Promise<boolean> {
		// Also when it is only waiting: it may just have arrived.
		const waited = this.waiting.some((one) => one.id === id);
		if (!waited || !this.full) {
			try {
				const response = await fetch(this.#options.url(id), {
					method: 'DELETE',
					redirect: 'error',
					signal: AbortSignal.timeout(TIMEOUT_MS)
				});
				if (!response.ok && !waited) return false;
			} catch {
				if (!waited) return false;
			}
		}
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
		while (this.#sending || (this.preparing > 0 && !this.failed))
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
				// Removed while it was on its way: the removal follows it.
				if (this.waiting.some((one) => one.id === photo.id)) this.#options.onsaved(outcome);
				else void fetch(this.#options.url(photo.id), { method: 'DELETE' }).catch(() => {});
				await this.#done(photo.id);
			}
			this.failed = false;
		} finally {
			this.#sending = false;
		}
	}

	async #put(photo: Waiting): Promise<ViewingPhoto | 'full' | 'failed'> {
		const body = new FormData();
		body.set('photo', photo.photo);
		body.set('small', photo.small);
		try {
			const response = await fetch(this.#options.url(photo.id), {
				method: 'PUT',
				headers: { accept: 'application/json' },
				body,
				// Signed out: the redirect to the sign-in page is not an answer.
				redirect: 'error',
				signal: AbortSignal.timeout(TIMEOUT_MS)
			});
			if (response.status === 409) return 'full';
			if (!response.ok) return 'failed';
			return ((await response.json()) as { photo: ViewingPhoto }).photo;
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
