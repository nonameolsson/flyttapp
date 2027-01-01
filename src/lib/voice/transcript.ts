/**
 * What a speech service has heard so far (voice mode). Pure, so it can be
 * tested: `listener.svelte.ts` holds the microphone and the connection. Soniox
 * sends every word twice: as a guess it may still change, and once when it is
 * settled. An `<end>` among the settled words says that the speaker paused.
 */

export type Transcript = {
	/** What was said between pauses, oldest first. */
	phrases: string[];
	/** Settled words of the phrase being said. */
	settled: string;
	/** Words that may still change. */
	guess: string;
};

export const NOTHING_HEARD: Transcript = { phrases: [], settled: '', guess: '' };

export type Heard = { tokens: { text: string; final: boolean }[]; finished: boolean };
export type Message = Heard | { error: number };

/** One message from Soniox, or null when it is none of those the app knows. */
export function parseMessage(data: unknown): Message | null {
	if (typeof data !== 'string') return null;
	let message: unknown;
	try {
		message = JSON.parse(data);
	} catch {
		return null;
	}
	if (typeof message !== 'object' || message === null) return null;
	const { tokens, finished, error_code } = message as Record<string, unknown>;
	if (error_code !== undefined && error_code !== null) return { error: Number(error_code) || 0 };
	if (!Array.isArray(tokens)) return finished === true ? { tokens: [], finished: true } : null;
	return {
		tokens: tokens
			.map((token: { text?: unknown; is_final?: unknown } | null) => ({
				text: token?.text,
				final: token?.is_final === true
			}))
			.filter((token): token is { text: string; final: boolean } => typeof token.text === 'string'),
		finished: finished === true
	};
}

/** The transcript once a message has been read. */
export function hear(before: Transcript, { tokens, finished }: Heard): Transcript {
	const phrases = [...before.phrases];
	let settled = before.settled;
	// Every message has all the guesses again.
	let guess = '';
	const endPhrase = () => {
		if (settled.trim()) phrases.push(settled.trim());
		settled = '';
	};
	for (const { text, final } of tokens) {
		if (!final) guess += text;
		else if (text === '<end>') endPhrase();
		// Says only that what was asked for is settled.
		else if (text !== '<fin>') settled += text;
	}
	if (finished) {
		settled += guess;
		guess = '';
		endPhrase();
	}
	return { phrases, settled, guess };
}
