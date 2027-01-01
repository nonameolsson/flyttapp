import { describe, expect, it } from 'vitest';
import { hear, NOTHING_HEARD, parseMessage, type Heard } from './transcript.ts';

const said = (tokens: [string, boolean][], finished = false): Heard => ({
	tokens: tokens.map(([text, final]) => ({ text, final })),
	finished
});

describe('hear', () => {
	it('replaces the guesses and keeps the settled words', () => {
		let heard = hear(NOTHING_HEARD, said([['Ny låga', false]]));
		expect(heard).toEqual({ phrases: [], settled: '', guess: 'Ny låga' });
		heard = hear(
			heard,
			said([
				['Ny låda', true],
				[' till', false]
			])
		);
		expect(heard).toEqual({ phrases: [], settled: 'Ny låda', guess: ' till' });
	});

	it('ends a phrase at a pause, and starts the next with what follows', () => {
		const heard = hear(
			{ phrases: ['Ny låda.'], settled: 'Två', guess: ' kastr' },
			said([
				[' kastruller.', true],
				['<end>', true],
				[' Nästa', false]
			])
		);
		expect(heard).toEqual({
			phrases: ['Ny låda.', 'Två kastruller.'],
			settled: '',
			guess: ' Nästa'
		});
	});

	it('makes no phrase of a pause without words', () => {
		expect(hear(NOTHING_HEARD, said([['<end>', true]])).phrases).toEqual([]);
	});

	it('keeps the last words when the connection is done', () => {
		const heard = hear({ phrases: [], settled: 'Ömtå', guess: '' }, said([['ligt', true]], true));
		expect(heard).toEqual({ phrases: ['Ömtåligt'], settled: '', guess: '' });
	});
});

describe('parseMessage', () => {
	it('reads words, the end and errors', () => {
		expect(parseMessage('{"tokens":[{"text":"Hej","is_final":true},{"x":1}]}')).toEqual({
			tokens: [{ text: 'Hej', final: true }],
			finished: false
		});
		expect(parseMessage('{"tokens":[],"finished":true}')).toEqual({ tokens: [], finished: true });
		expect(parseMessage('{"tokens":[],"error_code":401}')).toEqual({ error: 401 });
	});

	it('answers null to anything else', () => {
		for (const data of ['', 'no', 'null', '{"type":"pong"}', new ArrayBuffer(2)])
			expect(parseMessage(data)).toBeNull();
	});
});
