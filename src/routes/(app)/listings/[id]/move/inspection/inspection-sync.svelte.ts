import {
	detailValue,
	DETAIL_COUNTS,
	DETAIL_TEXTS,
	keepInspection,
	MAX_FAULT,
	MAX_ROOM_NAME,
	MAX_ROOM_NOTE,
	nothingPending,
	parseKeptInspection,
	pendingCount,
	type Condition,
	type DetailField,
	type InspectionChange,
	type InspectionDetails,
	type InspectionFault,
	type InspectionPhoto,
	type InspectionProblem,
	type InspectionRoom,
	type InspectionState,
	type OtherNote,
	type Pending,
	type PendingRoom
} from '#lib/inspection.ts';
import type { InspectionRoomKind } from '#lib/supabase/database.types.ts';
import { textProblem } from '#lib/viewing.ts';
import { follow } from '#lib/viewing/follow.ts';

type Answer = { ok: true } | { ok: false; problem?: InspectionProblem; theirs?: OtherNote };

type Options = {
	/** The page's own endpoint. */
	url: string;
	/** Where unsaved changes are kept on this device. */
	key: string;
	state: InspectionState;
};

const TYPING_MS = 800;
const RETRY_MIN_MS = 5_000;
const RETRY_MAX_MS = 60_000;
/** A weak signal can leave a request hanging; past this it is tried again. */
const TIMEOUT_MS = 15_000;

/**
 * Saves the inspection page's changes (issue #224), as `viewing-sync.svelte.ts`
 * saves the viewing's: each one is kept in the browser first, sent on its own,
 * and dropped once the server has it. Without reception they wait, and go out
 * again when the connection is back. Never reloads through SvelteKit, whose
 * error page would replace the report in a home without coverage.
 */
export class InspectionSync {
	details = $state<InspectionDetails>() as InspectionDetails;
	rooms = $state<InspectionRoom[]>([]);
	faults = $state<InspectionFault[]>([]);
	/** The photos on the server, both members'. */
	photos = $state<InspectionPhoto[]>([]);
	pending = $state<Pending>(nothingPending());
	sending = $state(false);
	/** The last attempt did not reach the server. */
	failed = $state(false);
	/** Counts what the member has done, so a message about the last step can go. */
	edits = $state(0);

	#options: Options;
	#again = false;
	#left = false;
	#retryMs = RETRY_MIN_MS;
	#retry: ReturnType<typeof setTimeout> | undefined;
	#typing: ReturnType<typeof setTimeout> | undefined;
	/** Counts answers to saves, so an older read never replaces a newer save. */
	#version = 0;
	#reading = false;
	/** The last answer to a read, to tell whether the next one has news. */
	#last = '';
	/** The saved note behind each field the member has been in. */
	#seen: Record<string, string> = {};

	constructor(options: Options) {
		this.#options = options;
		this.#show(options.state);
	}

	get count(): number {
		return pendingCount(this.pending);
	}

	/** Attach to the page: picks up what was kept, and follows the other phone. */
	start = () => {
		this.#left = false;
		let kept: Pending | null = null;
		try {
			kept = parseKeptInspection(localStorage.getItem(this.#options.key), Date.now());
		} catch {
			// Storage off: changes live as long as the page.
		}
		if (kept) this.pending = kept;
		const wake = () => {
			if (document.visibilityState !== 'visible') {
				this.send();
				return;
			}
			this.#retryMs = RETRY_MIN_MS;
			this.send();
			following.stir();
			void this.#read();
		};
		const following = follow(async () =>
			document.visibilityState === 'visible' && !this.failed ? this.#read() : false
		);
		window.addEventListener('online', wake);
		document.addEventListener('visibilitychange', wake);
		this.send();
		return () => {
			following.stop();
			clearTimeout(this.#retry);
			window.removeEventListener('online', wake);
			document.removeEventListener('visibilitychange', wake);
			// A change still in its typing pause goes out as the page is left; one
			// that fails now stays on the device for the next visit.
			this.#left = true;
			this.send();
		};
	};

	/** Sends what waits right now, for the "Try again" button and a field that is left. */
	send = () => {
		clearTimeout(this.#typing);
		clearTimeout(this.#retry);
		void this.#flush();
	};

	/** Until what can be sent now has been sent, or could not be. */
	async settled() {
		this.send();
		while (this.sending) await new Promise((done) => setTimeout(done, 50));
	}

	setCondition(id: string, condition: Condition | null) {
		this.#changeRoom(id, { condition });
		this.send();
	}

	/** The member is in a room's note and sees this text there. */
	see(id: string, note: string) {
		this.#seen[id] = note;
	}

	/** Every keystroke is kept; it is sent after a pause, or when the field is left. */
	setNote(id: string, note: string) {
		const waiting = this.pending.rooms[id];
		const was = waiting?.was ?? this.#seen[id] ?? '';
		this.#changeRoom(id, { note, was, problem: textProblem(note, MAX_ROOM_NOTE) ?? undefined });
		this.#later();
	}

	/** Both notes in the field, or only this member's: either way they have seen the other's. */
	settleNote(id: string, keep: 'both' | 'mine') {
		const { note = '', theirs } = this.pending.rooms[id];
		if (!theirs) return;
		const text = [keep === 'both' ? theirs.note : '', note ?? ''].filter(Boolean).join('\n');
		this.#changeRoom(id, {
			note: text,
			was: theirs.note,
			theirs: undefined,
			problem: textProblem(text, MAX_ROOM_NOTE) ?? undefined
		});
		this.send();
	}

	addRoom(kind: InspectionRoomKind, name: string | null, position: number): string {
		const id = crypto.randomUUID();
		this.#changeRoom(id, { kind, name, position });
		this.send();
		return id;
	}

	/** An empty name goes back to what the app calls the room, if it was not added as one's own. */
	rename(id: string, name: string): InspectionProblem | null {
		const problem = textProblem(name, MAX_ROOM_NAME);
		if (problem) return problem;
		this.#changeRoom(id, { name: name.trim() || null });
		this.send();
		return null;
	}

	removeRoom(id: string) {
		this.edits += 1;
		this.pending.rooms[id] = { remove: true };
		this.#keep();
		this.send();
	}

	setDetail(field: DetailField, typed: string) {
		this.edits += 1;
		this.pending.details[field] = typed;
		this.#keep();
		this.#later();
	}

	addFault(room_id: string | null, body: string, found_on: string): InspectionProblem | null {
		const problem = textProblem(body, MAX_FAULT);
		if (problem) return problem;
		this.edits += 1;
		this.pending.faults[crypto.randomUUID()] = { room_id, body: body.trim(), found_on };
		this.#keep();
		this.send();
		return null;
	}

	removeFault(id: string) {
		this.edits += 1;
		this.pending.faults[id] = { remove: true };
		this.#keep();
		this.send();
	}

	/**
	 * What a waiting photo shows, once that is on the server: null while the
	 * room or fault is still only on this phone, and no target when the other
	 * member has removed it.
	 */
	resolvePhotoItem = async (item: string | null): Promise<{ item: string | null } | null> => {
		if (!item) return { item };
		const [kind, id] = item.split(':');
		const onServer = () =>
			(kind === 'room' ? this.rooms : this.faults).some((row) => row.id === id);
		if (onServer()) return { item };
		const waiting = () =>
			kind === 'room' ? this.pending.rooms[id]?.kind : this.pending.faults[id]?.body;
		if (waiting()) await this.settled();
		if (onServer()) return { item };
		return waiting() ? null : { item: null };
	};

	photoSaved(photo: InspectionPhoto) {
		this.#version += 1;
		if (!this.photos.some(({ id }) => id === photo.id)) this.photos.push(photo);
	}

	photoRemoved(id: string) {
		this.#version += 1;
		this.photos = this.photos.filter((photo) => photo.id !== id);
	}

	#later() {
		clearTimeout(this.#typing);
		this.#typing = setTimeout(this.send, TYPING_MS);
	}

	#changeRoom(id: string, change: Partial<PendingRoom>) {
		this.edits += 1;
		this.pending.rooms[id] = { ...this.pending.rooms[id], ...change };
		this.#keep();
	}

	/** On this device until saved, without anything that must never be stored (spec 10). */
	#keep() {
		try {
			const pending = $state.snapshot(this.pending);
			for (const [id, change] of Object.entries(pending.rooms)) {
				if (change.problem !== 'personnummer') continue;
				delete change.note;
				if (change.kind === undefined && change.condition === undefined && !change.name)
					delete pending.rooms[id];
			}
			for (const field of DETAIL_TEXTS) {
				const typed = pending.details[field];
				if (typed !== undefined && textProblem(typed, Infinity)) delete pending.details[field];
			}
			if (pendingCount(pending) > 0)
				localStorage.setItem(this.#options.key, keepInspection(pending, Date.now()));
			else localStorage.removeItem(this.#options.key);
		} catch {
			// Storage off or full: the changes stay on the page and are still sent.
		}
	}

	async #flush() {
		if (this.sending) {
			this.#again = true;
			return;
		}
		this.sending = true;
		try {
			do {
				this.#again = false;
				if (!(await this.#sendAll())) {
					this.failed = true;
					if (this.#left) return;
					this.#retry = setTimeout(this.send, this.#retryMs);
					this.#retryMs = Math.min(this.#retryMs * 2, RETRY_MAX_MS);
					return;
				}
				this.failed = false;
				this.#retryMs = RETRY_MIN_MS;
			} while (this.#again);
		} finally {
			this.sending = false;
		}
	}

	/** Every waiting change once, in turn; false when the server could not be reached. */
	async #sendAll(): Promise<boolean> {
		return (await this.#sendDetails()) && (await this.#sendRooms()) && (await this.#sendFaults());
	}

	async #sendDetails(): Promise<boolean> {
		for (const field of ['inspected_on', ...DETAIL_TEXTS, ...DETAIL_COUNTS] as const) {
			const typed = this.pending.details[field];
			if (typed === undefined) continue;
			const parsed = detailValue(field, typed);
			// The page says why beside the field.
			if ('problem' in parsed) continue;
			const result = await this.#post({ type: 'details', [field]: parsed.value });
			if (!result.ok && !result.problem) return false;
			// Typed on while it was on its way: the new text goes next.
			if (this.pending.details[field] !== typed) this.#again = true;
			else if (result.ok) delete this.pending.details[field];
			this.#keep();
		}
		return true;
	}

	async #sendRooms(): Promise<boolean> {
		for (const id of Object.keys(this.pending.rooms)) {
			if (!this.pending.rooms[id]) continue;
			const change = $state.snapshot(this.pending.rooms[id]);
			if (change.problem || change.theirs) continue;
			// Neither a problem nor the other's note is left: those wait.
			const { remove, ...fields } = change;
			const result = await this.#post(
				remove ? { type: 'remove_room', id } : { type: 'room', id, ...fields }
			);
			const now = this.pending.rooms[id];
			const unchanged = JSON.stringify(now) === JSON.stringify(change);
			if (result.ok) {
				if (change.note !== undefined) this.#seen[id] = change.note ?? '';
				if (unchanged) delete this.pending.rooms[id];
				else if (now) {
					// Added now; what was typed meanwhile is a change to it.
					delete now.kind;
					delete now.position;
					if (change.note !== undefined) now.was = change.note ?? '';
					this.#again = true;
				}
			} else if (result.theirs) {
				if (now) now.theirs = result.theirs;
			} else if (result.problem) {
				if (unchanged && now) now.problem = result.problem;
			} else {
				return false;
			}
			this.#keep();
		}
		return true;
	}

	async #sendFaults(): Promise<boolean> {
		for (const id of Object.keys(this.pending.faults)) {
			const change = this.pending.faults[id] && $state.snapshot(this.pending.faults[id]);
			if (!change || change.problem) continue;
			const { remove, room_id = null, body = '', found_on = '' } = change;
			const result = await this.#post(
				remove ? { type: 'remove_fault', id } : { type: 'fault', id, room_id, body, found_on }
			);
			const now = this.pending.faults[id];
			const unchanged = JSON.stringify(now) === JSON.stringify(change);
			if (result.ok) {
				if (unchanged) delete this.pending.faults[id];
				else this.#again = true;
			} else if (result.problem) {
				if (unchanged && now) now.problem = result.problem;
			} else {
				return false;
			}
			this.#keep();
		}
		return true;
	}

	async #post(change: InspectionChange): Promise<Answer> {
		try {
			const response = await fetch(this.#options.url, {
				method: 'POST',
				headers: { 'content-type': 'application/json', accept: 'application/json' },
				body: JSON.stringify(change),
				// Signed out: the redirect to the sign-in page is not an answer.
				redirect: 'error',
				signal: AbortSignal.timeout(TIMEOUT_MS)
			});
			const answer = (await response.json()) as {
				state?: InspectionState | null;
				problem?: InspectionProblem;
				theirs?: OtherNote;
			};
			if (response.status === 409) return { ok: false, theirs: answer.theirs };
			if (response.status === 422) return { ok: false, problem: answer.problem ?? 'invalid' };
			if (!response.ok) return { ok: false };
			this.#version += 1;
			if (answer.state) this.#show(answer.state);
			return { ok: true };
		} catch {
			return { ok: false };
		}
	}

	#show({ details, rooms, faults, photos }: InspectionState) {
		this.details = details;
		this.rooms = rooms;
		this.faults = faults;
		this.photos = photos;
	}

	/**
	 * What the other member has done since, and whether that was anything. A
	 * failure says nothing: the next one tries again.
	 */
	async #read(): Promise<boolean> {
		if (this.#reading) return false;
		this.#reading = true;
		const version = this.#version;
		try {
			const response = await fetch(this.#options.url, {
				headers: { accept: 'application/json' },
				redirect: 'error',
				signal: AbortSignal.timeout(TIMEOUT_MS)
			});
			if (!response.ok) return false;
			const answer = await response.text();
			if (version !== this.#version || this.sending) return false;
			const news = answer !== this.#last;
			this.#last = answer;
			this.#show(JSON.parse(answer) as InspectionState);
			return news;
		} catch {
			// No connection.
			return false;
		} finally {
			this.#reading = false;
		}
	}
}
