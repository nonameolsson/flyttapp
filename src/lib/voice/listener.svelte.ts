import { BYTES_PER_SECOND, Microphone, SOUND_CONFIG, type SoundFormat } from './microphone.ts';
import { hear, NOTHING_HEARD, parseMessage, type Transcript } from './transcript.ts';

/**
 * Listens until it is told to stop (voice mode). The sound goes straight from
 * the browser to Soniox in the EU, never through the app's own server, which
 * only hands out a key that works once (`src/lib/server/soniox.ts`).
 */

const SONIOX_URL = 'wss://stt-rt.eu.soniox.com/transcribe-websocket';
const MODEL = 'stt-rt-v6';

/** Stops by itself after this long without a word. */
export const QUIET_MS = 120_000;
/** The last words have this long to arrive once the microphone is off. */
const LAST_WORDS_MS = 4_000;
/** The connection has this long to come once the microphone is open. */
const START_MS = 10_000;
/**
 * Stops by itself a little before the connection may last no longer
 * (`MAX_LISTENING_SECONDS` in `src/lib/server/soniox.ts`).
 */
const LONGEST_MS = 29 * 60_000;
/** This much sound that does not leave the phone means that the reception is gone. */
const STUCK_SECONDS = 4;

/** Why it stopped without being asked to. */
export type StopReason = 'quiet' | 'hidden' | 'limit';

export type ListenProblem =
	/** No permission for the microphone. */
	| 'blocked'
	| 'no_microphone'
	/** The server has no key for Soniox. */
	| 'no_key'
	/** Soniox did not take the key. */
	| 'refused'
	| 'connection';

/** A problem with a name, for the one who started the listening. */
export class ListenError extends Error {
	problem: ListenProblem;
	constructor(problem: ListenProblem) {
		super(problem);
		this.problem = problem;
	}
}

function problemOf(error: unknown): ListenProblem {
	if (error instanceof ListenError) return error.problem;
	const name = error instanceof DOMException ? error.name : '';
	if (name === 'NotAllowedError') return 'blocked';
	if (name === 'NotFoundError' || name === 'NotReadableError') return 'no_microphone';
	return 'connection';
}

type Options = {
	/** A new key for one connection; throws a ListenError when there is none. */
	key: () => Promise<string>;
	/** Words that are likely to be said, so that they are heard right. */
	terms?: string[];
	/** A phrase is done: the speaker paused. */
	onphrase?: (phrase: string) => void;
	/** It stopped by itself. */
	onstopped?: (why: StopReason) => void;
};

export class Listener {
	state = $state<'off' | 'starting' | 'listening' | 'stopping'>('off');
	problem = $state<ListenProblem | null>(null);
	/** Why it stopped, when nobody tapped. */
	stopped = $state<StopReason | null>(null);
	/** Hears nothing just now, as the app itself talks. */
	muted = $state(false);
	heard = $state.raw<Transcript>(NOTHING_HEARD);
	/** From the tap until Soniox could hear. */
	readyMs = $state<number | null>(null);
	/** What the sound has cost of the phone's data. */
	sentBytes = $state(0);

	#options: Options;
	#microphone = new Microphone();
	#socket: WebSocket | null = null;
	#run = 0;
	#quiet: ReturnType<typeof setTimeout> | undefined;
	#lastWords: ReturnType<typeof setTimeout> | undefined;
	#late: ReturnType<typeof setTimeout> | undefined;
	#longest: ReturnType<typeof setTimeout> | undefined;
	#reception: ReturnType<typeof setInterval> | undefined;
	#lock: WakeLockSentinel | null = null;

	constructor(options: Options) {
		this.#options = options;
	}

	/** Call straight from a tap. */
	async start(language: 'sv' | 'en', format: SoundFormat): Promise<void> {
		if (this.state !== 'off') return;
		const run = ++this.#run;
		const tapped = performance.now();
		this.state = 'starting';
		this.problem = null;
		this.stopped = null;
		this.readyMs = null;
		try {
			const open = this.#microphone.open(format).then(() => {
				// Not before: the member may take their time to allow the microphone.
				if (run !== this.#run) return;
				this.#late = setTimeout(() => this.#end('connection'), START_MS);
			});
			const [key] = await Promise.all([this.#options.key(), open]);
			if (run !== this.#run) return;

			const socket = new WebSocket(SONIOX_URL, ['soniox-api-key', key]);
			this.#socket = socket;
			/** What is said before the connection is there is not lost. */
			let waiting: (ArrayBuffer | Blob)[] | null = [];
			const send = (sound: ArrayBuffer | Blob) => {
				if (waiting) return void waiting.push(sound);
				if (socket.readyState !== WebSocket.OPEN) return;
				this.sentBytes += sound instanceof Blob ? sound.size : sound.byteLength;
				socket.send(sound);
			};
			socket.onopen = () => {
				socket.send(
					JSON.stringify({
						model: MODEL,
						...SOUND_CONFIG[format],
						language_hints: [language],
						enable_endpoint_detection: true,
						...(this.#options.terms && { context: { terms: this.#options.terms } })
					})
				);
				const first = waiting ?? [];
				waiting = null;
				first.forEach(send);
				if (this.state !== 'starting') return;
				clearTimeout(this.#late);
				this.#longest = setTimeout(() => this.stop('limit'), LONGEST_MS);
				this.#watchReception(socket, BYTES_PER_SECOND[format] * STUCK_SECONDS);
				this.readyMs = Math.round(performance.now() - tapped);
				this.state = 'listening';
				this.#waitForWords();
			};
			socket.onmessage = ({ data }) => {
				if (run === this.#run) this.#read(data);
			};
			socket.onclose = () => {
				if (run === this.#run) this.#end(this.state === 'stopping' ? null : 'connection');
			};
			await this.#microphone.record(format, send);
			// Stopped before the sound was on.
			if (run !== this.#run) return this.#microphone.stop();
			void this.#stayAwake(run);
		} catch (error) {
			if (run === this.#run) this.#end(problemOf(error));
		}
	}

	/** Stops listening; what was just said still arrives. Say why, unless it was a tap. */
	stop(why: StopReason | null = null) {
		if (this.state !== 'starting' && this.state !== 'listening') return;
		this.stopped = why;
		if (why) this.#options.onstopped?.(why);
		if (this.state === 'starting') return this.#end(null);
		this.state = 'stopping';
		this.muted = false;
		this.#clearTimers();
		this.#microphone.stop();
		// Soniox answers with the last words, and closes.
		this.#socket?.send('');
		this.#lastWords = setTimeout(() => this.#end(null), LAST_WORDS_MS);
	}

	/** While the app itself talks. */
	mute(muted: boolean) {
		if (this.state !== 'listening') return;
		this.muted = muted;
		this.#microphone.mute(muted);
	}

	/** Lets go of everything, when the page is left. */
	close() {
		this.#end(null);
		this.#microphone.close();
	}

	#read(data: unknown) {
		const message = parseMessage(data);
		if (!message) return;
		if ('error' in message) {
			console.error('Listening failed', message.error);
			return this.#end([401, 403].includes(message.error) ? 'refused' : 'connection');
		}
		if (message.tokens.length > 0 && this.state === 'listening') this.#waitForWords();
		const before = this.heard.phrases.length;
		this.heard = hear(this.heard, message);
		for (const phrase of this.heard.phrases.slice(before)) this.#options.onphrase?.(phrase);
		if (message.finished) this.#end(this.state === 'stopping' ? null : 'connection');
	}

	#waitForWords() {
		clearTimeout(this.#quiet);
		this.#quiet = setTimeout(() => this.stop('quiet'), QUIET_MS);
	}

	/** A lost connection can stay open for minutes without a word about it. */
	#watchReception(socket: WebSocket, stuck: number) {
		this.#reception = setInterval(() => {
			if (!navigator.onLine || socket.bufferedAmount > stuck) this.#end('connection');
		}, 1_000);
	}

	#clearTimers() {
		clearTimeout(this.#quiet);
		clearTimeout(this.#late);
		clearTimeout(this.#longest);
		clearInterval(this.#reception);
	}

	#end(problem: ListenProblem | null) {
		this.#run += 1;
		this.#clearTimers();
		clearTimeout(this.#lastWords);
		const socket = this.#socket;
		this.#socket = null;
		socket?.close();
		this.#microphone.stop();
		void this.#lock?.release().catch(() => {});
		this.#lock = null;
		// Words that never settled are still what was said.
		const before = this.heard.phrases.length;
		this.heard = hear(this.heard, {
			tokens: [{ text: this.heard.guess, final: true }],
			finished: true
		});
		for (const phrase of this.heard.phrases.slice(before)) this.#options.onphrase?.(phrase);
		this.problem = problem;
		this.muted = false;
		this.state = 'off';
	}

	/** Talking touches nothing, so the screen would go dark and the microphone off. */
	async #stayAwake(run: number) {
		try {
			const lock = await navigator.wakeLock?.request('screen');
			if (run === this.#run) this.#lock = lock ?? null;
			else await lock?.release();
		} catch {
			// Low power, or a browser without it: the screen dims as always.
		}
	}
}
