import { beforeEach, describe, expect, it } from 'vitest';
import { Dictation, speechRecognition, type Recognition } from './dictation.svelte.ts';

const started: FakeRecognition[] = [];
let refuse = false;

class FakeRecognition implements Recognition {
	lang = '';
	continuous = true;
	interimResults = false;
	onresult: Recognition['onresult'] = null;
	onerror: Recognition['onerror'] = null;
	onend: Recognition['onend'] = null;
	stopped = false;
	start() {
		if (refuse) throw new Error('refused');
		started.push(this);
	}
	stop() {
		this.stopped = true;
	}
	abort() {
		this.stopped = true;
	}
	hear(transcript: string, isFinal: boolean) {
		this.onresult?.({ resultIndex: 0, results: [{ isFinal, 0: { transcript } }] });
	}
}

function setup() {
	const heard: string[] = [];
	const dictation = new Dictation((text) => heard.push(text));
	dictation.setup(FakeRecognition);
	return { dictation, heard };
}

beforeEach(() => {
	started.length = 0;
	refuse = false;
});

describe('speechRecognition', () => {
	const phone = { ios: true, standalone: false };

	it('finds the browser’s own, prefixed or not', () => {
		expect(speechRecognition({ SpeechRecognition: FakeRecognition }, phone)).toBe(FakeRecognition);
		expect(speechRecognition({ webkitSpeechRecognition: FakeRecognition }, phone)).toBe(
			FakeRecognition
		);
		expect(speechRecognition({}, phone)).toBeNull();
	});

	it('is not used in the app on an iPhone’s home screen', () => {
		const scope = { webkitSpeechRecognition: FakeRecognition };
		expect(speechRecognition(scope, { ios: true, standalone: true })).toBeNull();
		expect(speechRecognition(scope, { ios: false, standalone: true })).toBe(FakeRecognition);
	});
});

describe('Dictation', () => {
	it('listens sentence after sentence until stopped', () => {
		const { dictation, heard } = setup();
		dictation.start('sv-SE');
		expect(started[0]).toMatchObject({ lang: 'sv-SE', continuous: false, interimResults: true });
		started[0].hear('köket', false);
		expect(dictation.interim).toBe('köket');
		started[0].hear('köket var fint', true);
		expect(dictation.interim).toBe('');
		started[0].onend?.();
		expect(started).toHaveLength(2);
		started[1].hear('och ljust', false);
		dictation.stop();
		started[1].hear('och ljust', true);
		started[1].onend?.();
		expect(heard).toEqual(['köket var fint', 'och ljust']);
		expect(dictation.listening).toBe(false);
		expect(started).toHaveLength(2);
	});

	it('stops by itself when nothing is said', () => {
		const { dictation } = setup();
		dictation.start('sv-SE');
		started[0].onerror?.({ error: 'no-speech' });
		started[0].onend?.();
		expect(dictation.listening).toBe(false);
		expect(dictation.problem).toBeNull();
		expect(started).toHaveLength(1);
	});

	it('keeps words the browser never settled', () => {
		const { dictation, heard } = setup();
		dictation.start('sv-SE');
		started[0].hear('tyst gata', false);
		dictation.finish();
		started[0].hear('tyst gata', true);
		started[0].onend?.();
		expect(heard).toEqual(['tyst gata']);
		expect(started).toHaveLength(1);
	});

	it('takes the button away when the browser refuses', () => {
		const { dictation } = setup();
		dictation.start('sv-SE');
		started[0].onerror?.({ error: 'service-not-allowed' });
		started[0].onend?.();
		expect(dictation).toMatchObject({
			available: false,
			listening: false,
			problem: 'unsupported'
		});

		const other = setup().dictation;
		refuse = true;
		other.start('sv-SE');
		expect(other).toMatchObject({ available: false, listening: false, problem: 'unsupported' });
	});

	it('keeps the button when the member can allow the microphone', () => {
		const { dictation } = setup();
		dictation.start('sv-SE');
		started[0].onerror?.({ error: 'not-allowed' });
		started[0].onend?.();
		expect(dictation).toMatchObject({ available: true, listening: false, problem: 'blocked' });
	});
});
