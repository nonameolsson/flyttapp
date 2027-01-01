/**
 * The app's own voice (voice mode): the phone reads short answers with the
 * voice it already has. Costs nothing and sends nothing.
 */

/** A phone that never says it is done must not keep the microphone off. */
const LONGEST_MS = 12_000;

export function canSpeak(): boolean {
	return typeof speechSynthesis !== 'undefined';
}

/** Call straight from a tap: an iPhone lets a page talk only after that. */
export function unlockVoice() {
	if (!canSpeak()) return;
	const silent = new SpeechSynthesisUtterance(' ');
	silent.volume = 0;
	speechSynthesis.speak(silent);
}

/** Says it, and answers when it is said. */
export function say(text: string, lang: 'sv-SE' | 'en-US'): Promise<void> {
	if (!canSpeak()) return Promise.resolve();
	return new Promise((resolve) => {
		const words = new SpeechSynthesisUtterance(text);
		words.lang = lang;
		const done = () => {
			clearTimeout(longest);
			resolve();
		};
		const longest = setTimeout(() => {
			speechSynthesis.cancel();
			resolve();
		}, LONGEST_MS);
		words.onend = done;
		words.onerror = done;
		speechSynthesis.speak(words);
	});
}

export function beQuiet() {
	if (canSpeak()) speechSynthesis.cancel();
}
