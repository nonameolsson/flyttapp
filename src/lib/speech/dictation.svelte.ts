/**
 * The browser's own speech recognition behind a microphone button (issue
 * #196). The app never receives sound, only the words the browser heard. Many
 * browsers have no recognition, or have it and refuse to run it (a web app on
 * an iPhone's home screen, https://bugs.webkit.org/show_bug.cgi?id=225298), so
 * `available` decides whether there is a button at all, and turns false when
 * the browser refuses.
 */

type Heard = { isFinal: boolean; 0: { transcript: string } };
export type Recognition = {
	lang: string;
	continuous: boolean;
	interimResults: boolean;
	onresult: ((event: { resultIndex: number; results: ArrayLike<Heard> }) => void) | null;
	onerror: ((event: { error: string }) => void) | null;
	onend: (() => void) | null;
	start(): void;
	stop(): void;
	abort(): void;
};
export type RecognitionConstructor = new () => Recognition;

/** The browser's recognition, or null where it is missing or known not to run. */
export function speechRecognition(
	scope: object,
	device: { ios: boolean; standalone: boolean }
): RecognitionConstructor | null {
	if (device.ios && device.standalone) return null;
	const { SpeechRecognition, webkitSpeechRecognition } = scope as Partial<
		Record<'SpeechRecognition' | 'webkitSpeechRecognition', RecognitionConstructor>
	>;
	return SpeechRecognition ?? webkitSpeechRecognition ?? null;
}

/** blocked: no permission for the microphone; unsupported: the browser will not do it at all. */
export type DictationProblem = 'blocked' | 'unsupported' | 'failed';

export class Dictation {
	available = $state(false);
	listening = $state(false);
	/** Heard but not settled yet: the browser may still change these words. */
	interim = $state('');
	problem = $state<DictationProblem | null>(null);

	#create: RecognitionConstructor | null = null;
	#current: Recognition | null = null;
	#onheard: (text: string) => void;

	constructor(onheard: (text: string) => void) {
		this.#onheard = onheard;
	}

	/** Set once in the browser; until then there is no button. */
	setup(create: RecognitionConstructor | null) {
		this.#create = create;
		this.available = create !== null;
	}

	start(lang: string) {
		if (!this.#create || this.listening) return;
		this.problem = null;
		this.listening = true;
		this.#listen(this.#create, lang);
	}

	/** Stops listening; what was just said still arrives. */
	stop() {
		this.listening = false;
		this.#current?.stop();
	}

	/** Stops at once and settles what was heard so far, for when the text is used now. */
	finish() {
		const recognition = this.#current;
		this.#current = null;
		this.listening = false;
		this.#settle();
		recognition?.abort();
	}

	#settle() {
		if (this.interim) this.#onheard(this.interim);
		this.interim = '';
	}

	/**
	 * One sentence at a time, started again until the member stops: with
	 * `continuous`, Chrome on Android repeats what it has already heard.
	 */
	#listen(create: RecognitionConstructor, lang: string) {
		let heard = false;
		const recognition = new create();
		recognition.lang = lang;
		recognition.continuous = false;
		recognition.interimResults = true;
		recognition.onresult = (event) => {
			if (this.#current !== recognition) return;
			let interim = '';
			for (let i = event.resultIndex; i < event.results.length; i++) {
				const result = event.results[i];
				if (result.isFinal) this.#onheard(result[0].transcript);
				else interim += result[0].transcript;
			}
			heard = true;
			this.interim = interim;
		};
		recognition.onerror = ({ error }) => {
			// Silence and our own stop are not problems.
			if (this.#current !== recognition || error === 'no-speech' || error === 'aborted') return;
			this.listening = false;
			this.#fail(
				error === 'not-allowed'
					? 'blocked'
					: error === 'service-not-allowed' || error === 'language-not-supported'
						? 'unsupported'
						: 'failed'
			);
		};
		recognition.onend = () => {
			if (this.#current !== recognition) return;
			this.#current = null;
			// Safari can end without settling the last words.
			this.#settle();
			// Nothing said since the last sentence: the member is done.
			if (this.listening && heard) this.#listen(create, lang);
			else this.listening = false;
		};
		this.#current = recognition;
		try {
			recognition.start();
		} catch {
			this.#current = null;
			this.listening = false;
			this.#fail('unsupported');
		}
	}

	#fail(problem: DictationProblem) {
		this.problem = problem;
		if (problem === 'unsupported') this.available = false;
	}
}
