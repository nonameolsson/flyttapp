import workletUrl from './pcm-worklet.js?url&no-inline';

/**
 * The microphone for voice mode, in the two ways its sound can be sent.
 *
 * - `pcm`: every sample, at 16 kHz. Arrives a tenth of a second at a time in
 *   every browser, and takes about 115 MB an hour.
 * - `webm`: compressed, a tenth of that. An iPhone gives it in pieces of a
 *   second or more (https://bugs.webkit.org/show_bug.cgi?id=301507).
 *
 * One microphone is kept open between two takes, switched off: an app on an
 * iPhone's home screen asks for permission again each time it is opened anew
 * (https://bugs.webkit.org/show_bug.cgi?id=327237).
 */

export type SoundFormat = 'pcm' | 'webm';

const WEBM = 'audio/webm;codecs=opus';

export function canRecordWebm(): boolean {
	return typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(WEBM);
}

/** About how much sound a second is, in bytes. */
export const BYTES_PER_SECOND = { pcm: 32_000, webm: 4_000 } as const satisfies Record<
	SoundFormat,
	number
>;

/** What Soniox has to know about the sound. */
export const SOUND_CONFIG = {
	pcm: { audio_format: 'pcm_s16le', sample_rate: 16_000, num_channels: 1 },
	webm: { audio_format: 'auto' }
} as const satisfies Record<SoundFormat, object>;

export class Microphone {
	#stream: MediaStream | null = null;
	/** Waiting for the phone to open it, or for the member to allow it. */
	#asking: Promise<void> | null = null;
	#closed = false;
	#context: AudioContext | null = null;
	#stop: (() => void) | null = null;

	/** Call straight from a tap: a browser starts no sound by itself. */
	async open(format: SoundFormat): Promise<void> {
		this.#closed = false;
		if (format === 'pcm') {
			this.#context ??= new AudioContext();
			void this.#context.resume();
		}
		if (this.#stream?.getTracks().every((track) => track.readyState === 'live')) return;
		this.#asking ??= this.#ask().finally(() => (this.#asking = null));
		await this.#asking;
		if (format === 'pcm') await this.#context?.resume();
	}

	async #ask(): Promise<void> {
		const stream = await navigator.mediaDevices.getUserMedia({
			audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
		});
		// It may come after the page was left, and nobody else would turn it off.
		if (this.#closed) return stream.getTracks().forEach((track) => track.stop());
		this.#stream = stream;
		// Off until `record()`, which may never come: the member can have changed their mind.
		this.mute(true);
	}

	/** Hands over the sound until `stop()`. */
	async record(format: SoundFormat, onsound: (sound: ArrayBuffer | Blob) => void): Promise<void> {
		const stream = this.#stream;
		if (!stream) throw new Error('The microphone is not open');
		this.#stop?.();
		this.mute(false);
		if (format === 'webm') {
			const recorder = new MediaRecorder(stream, { mimeType: WEBM, audioBitsPerSecond: 32_000 });
			recorder.ondataavailable = ({ data }) => {
				if (data.size > 0) onsound(data);
			};
			recorder.start(250);
			this.#stop = () => {
				if (recorder.state !== 'inactive') recorder.stop();
			};
			return;
		}
		const context = (this.#context ??= new AudioContext());
		await context.audioWorklet.addModule(workletUrl);
		// Closed while the file was on its way.
		if (this.#stream !== stream) return;
		const source = context.createMediaStreamSource(stream);
		const pcm = new AudioWorkletNode(context, 'pcm', { numberOfOutputs: 0, channelCount: 1 });
		pcm.port.onmessage = ({ data }: MessageEvent<ArrayBuffer>) => onsound(data);
		source.connect(pcm);
		this.#stop = () => {
			pcm.port.onmessage = null;
			source.disconnect();
		};
	}

	/** Silence is sent meanwhile, so the connection stays. */
	mute(muted: boolean) {
		for (const track of this.#stream?.getTracks() ?? []) track.enabled = !muted;
	}

	/** Nothing more is heard; the microphone is kept for the next take. */
	stop() {
		this.#stop?.();
		this.#stop = null;
		this.mute(true);
	}

	/** Lets go of the microphone, when the page is left. */
	close() {
		this.#closed = true;
		this.stop();
		for (const track of this.#stream?.getTracks() ?? []) track.stop();
		this.#stream = null;
		void this.#context?.close().catch(() => {});
		this.#context = null;
	}
}
