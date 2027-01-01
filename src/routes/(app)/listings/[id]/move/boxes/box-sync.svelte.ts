import {
	lastSeen,
	quickKey,
	type Done,
	type DoneAs,
	type QuickChange,
	type End,
	type MovingPiece,
	type MovingRoom,
	type Tape,
	type TickChange,
	type Ticks
} from '#lib/moving-day.ts';
import {
	keepBoxes,
	lostTexts,
	MAX_BOX_ROOM,
	MAX_CONTENTS,
	MAX_DAMAGE,
	nextNumber,
	noPendingBoxes,
	parseKeptBoxes,
	shownBoxes,
	withRows,
	type BoxChange,
	type BoxCopy,
	type BoxesPart,
	type BoxesState,
	type BoxMark,
	type BoxPhoto,
	type BoxProblem,
	type MovingBox,
	type OtherContents,
	type PendingBox,
	type PendingBoxes
} from '#lib/moving-boxes.ts';
import { textProblem } from '#lib/viewing.ts';
import { follow } from '#lib/viewing/follow.ts';

type Answer =
	{ ok: true } | { ok: false; problem?: BoxProblem; theirs?: OtherContents; taken?: boolean };

type Options = {
	/** The page's own endpoint. */
	url: string;
	/** Where unsaved changes are kept on this device. */
	key: string;
	state: BoxesState;
};

const TYPING_MS = 800;
const RETRY_MIN_MS = 5_000;
const RETRY_MAX_MS = 60_000;
/** A weak signal can leave a request hanging; past this it is tried again. */
const TIMEOUT_MS = 15_000;

const nowText = () => new Date().toISOString();

/**
 * Saves the changes to moving boxes (issue #354), as `inspection-sync.svelte.ts`
 * saves the inspection's: each is kept in the browser first, sent on its own,
 * and dropped once the server has it. Without reception they wait, and go out
 * again when the connection is back.
 *
 * A new box gets its number here, at once. When the other member's box had that
 * number first, the server says so and this one gets the next free number, past
 * those still waiting on this phone; `pending.renumbered` remembers what may be
 * written on the box until the member says it is changed.
 */
export class BoxSync {
	boxes = $state<MovingBox[]>([]);
	/** The photos on the server, both members'. */
	photos = $state<BoxPhoto[]>([]);
	/** The rooms' letters and tape, as saved. */
	rooms = $state<MovingRoom[]>([]);
	/** The furniture that comes along, with its saved ticks. */
	pieces = $state<MovingPiece[]>([]);
	pending = $state<PendingBoxes>(noPendingBoxes());
	sending = $state(false);
	/** The last attempt did not reach the server. */
	failed = $state(false);
	/** Counts what the member has done, so a message about the last step can go. */
	edits = $state(0);
	/** When the server last had news, for the copy kept on the phone. */
	answered = $state<number | null>(null);

	#options: Options;
	#again = false;
	#left = false;
	#retryMs = RETRY_MIN_MS;
	#retry: ReturnType<typeof setTimeout> | undefined;
	#typing: ReturnType<typeof setTimeout> | undefined;
	/** Counts answers to saves, so an older read never replaces a newer save. */
	#version = 0;
	#reading = false;
	/** Names the last answer to a read, so that the next one has a body only when there is news. */
	#etag = '';
	/** The saved contents behind each field the member has been in. */
	#seen: Record<string, string> = {};

	constructor(options: Options) {
		this.#options = options;
		this.#show(options.state);
	}

	get count(): number {
		return Object.keys(this.pending.boxes).length + Object.keys(this.pending.quick).length;
	}

	/** Attach to the page: picks up what was kept, and follows the other phone. */
	start = () => {
		this.#left = false;
		let kept: PendingBoxes | null = null;
		try {
			kept = parseKeptBoxes(localStorage.getItem(this.#options.key), Date.now());
		} catch {
			// Storage off: changes live as long as the page.
		}
		if (kept) {
			this.pending = kept;
			this.#keepLost();
		}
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

	/** A new box with this number, or the next free one, for the room being packed; its id. */
	add(number = nextNumber(shownBoxes(this.boxes, this.pending)), room?: string): string {
		const id = crypto.randomUUID();
		this.#change(id, room ? { number, room } : { number });
		this.send();
		return id;
	}

	setMark(id: string, mark: BoxMark, on: boolean) {
		this.#change(id, { [mark]: on });
		this.send();
	}

	/** Ticked off, or taken back; `ticks` is what the member sees. */
	setTick(
		what: TickChange['what'],
		id: string,
		end: End,
		on: boolean,
		ticks: Ticks,
		/** When it was ticked, for one that comes back. */
		at = nowText()
	) {
		if (!on && end === 'out')
			delete this.pending.quick[quickKey({ type: 'tick', what, id, end: 'in', at: null })];
		// A box that is not in the new home is not unpacked either.
		if (!on) delete this.pending.quick[`done:${id}`];
		this.#quick(
			on
				? { type: 'tick', what, id, end, at }
				: { type: 'tick', what, id, end, at: null, was: lastSeen(ticks, end) }
		);
	}

	setTape(id: string, tape: Tape | null) {
		this.#quick({ type: 'tape', id, tape });
	}

	/** Unpacked, in storage or given away; null opens it again. `done` is what the member sees. */
	setDone(
		id: string,
		as: DoneAs | null,
		done: Done | null,
		/** When it was done, for one that comes back. */
		at = nowText()
	) {
		this.#quick({ type: 'done', id, as, at, ...(as || !done ? {} : { was: done.at }) });
	}

	#quick(change: QuickChange) {
		this.edits += 1;
		this.pending.quick[quickKey(change)] = change;
		this.#keep();
		this.send();
	}

	setRoom(id: string, room: string): BoxProblem | null {
		const problem = textProblem(room, MAX_BOX_ROOM);
		if (problem) return problem;
		this.#change(id, { room: room.trim() || null });
		this.send();
		return null;
	}

	/** The member is in a box's contents and sees this text there. */
	see(id: string, contents: string) {
		this.#seen[id] = contents;
	}

	/** What the box says besides its contents, as this phone shows it. */
	#copy(id: string): BoxCopy | undefined {
		const box = shownBoxes(this.boxes, this.pending).find((one) => one.id === id);
		if (!box) return undefined;
		const { number, room, fragile, heavy, open_first } = box;
		return { number, room, fragile, heavy, open_first };
	}

	/** What broke. The server puts it together with what the other member wrote meanwhile. */
	setDamage(id: string, damage: string, saved: string): BoxProblem | null {
		// Not kept on the phone either.
		const problem = textProblem(damage, MAX_DAMAGE);
		if (problem) return problem;
		this.#change(id, { damage, damage_was: this.pending.boxes[id]?.damage_was ?? saved });
		clearTimeout(this.#typing);
		this.#typing = setTimeout(this.send, TYPING_MS);
		return null;
	}

	/** Every keystroke is kept; it is sent after a pause, or when the field is left. */
	setContents(id: string, contents: string) {
		const was = this.pending.boxes[id]?.was ?? this.#seen[id] ?? '';
		this.#change(id, {
			contents,
			was,
			of: this.#copy(id) ?? this.pending.boxes[id]?.of,
			problem: textProblem(contents, MAX_CONTENTS) ?? undefined
		});
		clearTimeout(this.#typing);
		this.#typing = setTimeout(this.send, TYPING_MS);
	}

	/** Both texts in the field, or only one of them: either way they have seen the other's. */
	settleContents(id: string, keep: 'both' | 'mine' | 'theirs') {
		const { contents, theirs } = this.pending.boxes[id];
		if (!theirs) return;
		if (keep === 'theirs') {
			// Theirs is what the server has; this phone may not have read it yet.
			const row = this.boxes.find((box) => box.id === id);
			if (row) row.contents = theirs.contents || null;
			this.#version += 1;
			this.#seen[id] = theirs.contents;
			this.#dropText(id);
			this.edits += 1;
			this.#keep();
			this.send();
			return;
		}
		const text = [keep === 'both' ? theirs.contents : '', contents ?? '']
			.filter(Boolean)
			.join('\n');
		this.#change(id, {
			contents: text,
			was: theirs.contents,
			theirs: undefined,
			problem: textProblem(text, MAX_CONTENTS) ?? undefined
		});
		this.send();
	}

	/** The unsaved text goes; a mark or a room that waits stays. */
	#dropText(id: string) {
		const { contents, was, of, theirs, problem, ...rest } = this.pending.boxes[id] ?? {};
		void [contents, was, of, theirs, problem];
		if (Object.keys(rest).length > 0) this.pending.boxes[id] = rest;
		else delete this.pending.boxes[id];
	}

	/** Makes a box again that was removed under this member's text, with its number if that is free. */
	makeAgain(id: string) {
		const { number, contents, ...rest } = this.pending.lost[id];
		const shown = shownBoxes(this.boxes, this.pending);
		const free = !shown.some((box) => box.number === number);
		delete this.pending.lost[id];
		this.#seen[id] = '';
		this.#change(id, {
			...rest,
			number: free ? number : nextNumber(shown),
			contents,
			problem: textProblem(contents, MAX_CONTENTS) ?? undefined
		});
		if (!free) this.pending.renumbered[id] = number;
		this.#keep();
		this.send();
	}

	throwAway(id: string) {
		delete this.pending.lost[id];
		this.#keep();
	}

	remove(id: string) {
		this.edits += 1;
		this.pending.boxes[id] = { remove: true };
		delete this.pending.renumbered[id];
		this.#keep();
		this.send();
	}

	/** The new number is written on the box. */
	numberChanged(id: string) {
		delete this.pending.renumbered[id];
		this.#keep();
	}

	/**
	 * The box a waiting photo is of, once that is on the server: null while it
	 * is still only on this phone, and no box when it has been removed.
	 */
	resolvePhotoItem = async (item: string | null): Promise<{ item: string | null } | null> => {
		const onServer = () => this.boxes.some((box) => box.id === item);
		const waiting = () => item !== null && this.pending.boxes[item]?.number !== undefined;
		if (!onServer() && waiting()) await this.settled();
		if (onServer()) return { item };
		return waiting() ? null : { item: null };
	};

	photoSaved(photo: BoxPhoto) {
		this.#version += 1;
		if (!this.photos.some(({ id }) => id === photo.id)) this.photos.push(photo);
	}

	photoRemoved(id: string) {
		this.#version += 1;
		this.photos = this.photos.filter((photo) => photo.id !== id);
	}

	#change(id: string, change: Partial<PendingBox>) {
		this.edits += 1;
		this.pending.boxes[id] = { ...this.pending.boxes[id], ...change };
		this.#keep();
	}

	/** On this device until saved, without anything that must never be stored (spec 10). */
	#keep() {
		try {
			const pending = $state.snapshot(this.pending);
			for (const [id, change] of Object.entries(pending.boxes)) {
				if (change.problem !== 'personnummer') continue;
				const { contents, was, of, problem, ...rest } = change;
				void [contents, was, of, problem];
				if (Object.keys(rest).length > 0) pending.boxes[id] = rest;
				else delete pending.boxes[id];
			}
			for (const [id, { contents }] of Object.entries(pending.lost))
				if (textProblem(contents, MAX_CONTENTS) === 'personnummer') delete pending.lost[id];
			if (Object.values(pending).some((kept) => Object.keys(kept).length > 0))
				localStorage.setItem(this.#options.key, keepBoxes(pending, Date.now()));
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
		for (const id of Object.keys(this.pending.boxes)) {
			if (!this.pending.boxes[id]) continue;
			const change = $state.snapshot(this.pending.boxes[id]);
			// A text that cannot be saved waits; the box and its number do not.
			const held = Boolean(change.problem || change.theirs);
			if (change.problem === 'full' || (held && change.number === undefined)) continue;
			const { remove, problem, theirs, contents, was, of, ...rest } = change;
			void [problem, theirs, of];
			const fields = held ? rest : { ...rest, contents, was };
			const result = await this.#post(
				remove ? { type: 'remove_box', id } : { type: 'box', id, ...fields }
			);
			const now = this.pending.boxes[id];
			const unchanged = JSON.stringify(now) === JSON.stringify(change);
			if (result.ok) {
				if (!held && contents !== undefined) this.#seen[id] = contents ?? '';
				if (unchanged && !held) delete this.pending.boxes[id];
				else if (now) {
					// Added now; what was typed meanwhile, or is held, is a change to it.
					delete now.number;
					if (!held && contents !== undefined) now.was = contents ?? '';
					if (change.damage !== undefined) now.damage_was = change.damage ?? '';
					if (!unchanged) this.#again = true;
				}
			} else if (result.taken) {
				if (!now?.remove && now?.number !== undefined) {
					this.pending.renumbered[id] ??= now.number;
					now.number = nextNumber(shownBoxes(this.boxes, this.pending));
				}
				this.#again = true;
			} else if (result.theirs) {
				if (now) now.theirs = result.theirs;
			} else if (result.problem) {
				if (unchanged && now) now.problem = result.problem;
			} else {
				return false;
			}
			this.#keep();
		}
		// After the boxes: one may be new, and has to be there to be ticked.
		for (const key of Object.keys(this.pending.quick)) {
			const now = this.pending.quick[key];
			if (!now) continue;
			const change = $state.snapshot(now);
			const result = await this.#post(change);
			// One the server refuses cannot be mended by the member, and has nothing to say.
			if (!result.ok && !result.problem) return false;
			if (JSON.stringify(this.pending.quick[key]) === JSON.stringify(change))
				delete this.pending.quick[key];
			else if (this.pending.quick[key]) this.#again = true;
			this.#keep();
		}
		return true;
	}

	async #post(change: BoxChange): Promise<Answer> {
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
				state?: BoxesState | null;
				/** After a tick, only what it changed. */
				part?: BoxesPart | null;
				problem?: BoxProblem;
				theirs?: OtherContents;
				taken?: boolean;
			};
			if (response.status === 422) return { ok: false, problem: answer.problem ?? 'invalid' };
			if (!response.ok && response.status !== 409) return { ok: false };
			this.#version += 1;
			this.answered = Date.now();
			if (answer.state) this.#show(answer.state);
			if (answer.part) this.#showPart(answer.part);
			if (response.ok) return { ok: true };
			// Without the numbers that are taken, a new one could be taken too.
			if (answer.taken) return { ok: false, taken: Boolean(answer.state) };
			return { ok: false, theirs: answer.theirs };
		} catch {
			return { ok: false };
		}
	}

	#show({ boxes, photos, rooms, pieces }: BoxesState) {
		this.boxes = boxes;
		this.photos = photos;
		this.rooms = rooms;
		this.pieces = pieces;
		this.#keepLost();
	}

	#showPart({ boxes, rooms, pieces }: BoxesPart) {
		this.boxes = withRows(this.boxes, boxes);
		this.rooms = withRows(this.rooms, rooms);
		this.pieces = withRows(this.pieces, pieces);
	}

	#keepLost() {
		// Removed on the other phone: the text written here is kept until the member decides.
		const lost = lostTexts(this.boxes, this.pending);
		if (Object.keys(lost).length === 0) return;
		for (const id of Object.keys(lost)) delete this.pending.boxes[id];
		Object.assign(this.pending.lost, lost);
		this.#keep();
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
				headers: { accept: 'application/json', 'if-none-match': this.#etag },
				redirect: 'error',
				signal: AbortSignal.timeout(TIMEOUT_MS)
			});
			// Not modified (304) is not ok either.
			if (!response.ok) return false;
			const answer = (await response.json()) as BoxesState;
			if (version !== this.#version || this.sending) return false;
			this.#etag = response.headers.get('etag') ?? '';
			this.answered = Date.now();
			this.#show(answer);
			return true;
		} catch {
			// No connection.
			return false;
		} finally {
			this.#reading = false;
		}
	}
}
