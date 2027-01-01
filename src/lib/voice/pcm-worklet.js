// Turns the microphone's sound into 16-bit samples at 16 kHz, a tenth of a
// second at a time (see microphone.ts). Runs in the browser's audio thread,
// which has no imports and no window.
/**
 * @typedef {{ port: MessagePort }} Processor
 * @type {{
 *   AudioWorkletProcessor: new () => Processor,
 *   registerProcessor: (name: string, processor: new () => Processor) => void,
 *   sampleRate: number
 * }}
 */
const { AudioWorkletProcessor, registerProcessor, sampleRate } = /** @type {any} */ (globalThis);

const RATE = 16_000;
const CHUNK = RATE / 10;

class Pcm extends AudioWorkletProcessor {
	#chunk = new Int16Array(CHUNK);
	#filled = 0;
	#sum = 0;
	#count = 0;
	#position = 0;

	/** @param {Float32Array[][]} inputs */
	process([input]) {
		const samples = input[0];
		if (!samples) return true;
		for (const sample of samples) {
			this.#sum += sample;
			this.#count += 1;
			this.#position += RATE;
			if (this.#position < sampleRate) continue;
			this.#position -= sampleRate;
			const mean = Math.max(-1, Math.min(1, this.#sum / this.#count));
			this.#sum = this.#count = 0;
			this.#chunk[this.#filled++] = mean * 32_767;
			if (this.#filled < CHUNK) continue;
			this.port.postMessage(this.#chunk.buffer, [this.#chunk.buffer]);
			this.#chunk = new Int16Array(CHUNK);
			this.#filled = 0;
		}
		return true;
	}
}

registerProcessor('pcm', Pcm);
