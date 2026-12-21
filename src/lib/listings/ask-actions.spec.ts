import type { UIMessage } from 'ai';
import { describe, expect, it } from 'vitest';
import {
	actionCards,
	answeredActions,
	answerSegments,
	endsWithAnsweredAction,
	parsePreview,
	setStatusInput,
	viewingInstant
} from './ask-actions.ts';

const LISTING = '00000000-0000-4000-8000-000000000001';
const preview = JSON.stringify({
	address: 'Hamngatan 1',
	title: 'Trea vid hamnen',
	type: 'apartment',
	status: 'saved',
	viewing_at: null,
	time_zone: 'Europe/Stockholm'
});

type Part = UIMessage['parts'][number];

const text = (value: string): Part => ({ type: 'text', text: value });
function action(
	name: string,
	state: string,
	input: object = {},
	approval: object = {},
	id = name
): Part {
	return {
		type: `tool-${name}`,
		toolCallId: id,
		state,
		input: { id: LISTING, ...input },
		approval: { id: `approval-${id}`, requestReason: preview, ...approval }
	} as unknown as Part;
}
const answer = (...parts: Part[]): UIMessage => ({ id: 'a', role: 'assistant', parts });
const question: UIMessage = { id: 'q', role: 'user', parts: [text('Spara den')] };

describe('viewingInstant', () => {
	it('reads the day and time in the household time zone', () => {
		expect(viewingInstant({ date: '2026-12-24', time: '17:00' }, 'Europe/Stockholm')).toBe(
			'2026-12-24T16:00:00.000Z'
		);
	});

	it('refuses a day or time that does not exist', () => {
		expect(viewingInstant({ date: '2027-02-30', time: '17:00' }, 'Europe/Stockholm')).toBeNull();
		expect(viewingInstant({ date: 'Thursday', time: '17:00' }, 'Europe/Stockholm')).toBeNull();
		expect(viewingInstant({ date: '2026-12-24', time: '25:00' }, 'Europe/Stockholm')).toBeNull();
	});
});

it('leaves a booked viewing to its own action, which has a time', () => {
	expect(setStatusInput.safeParse({ id: LISTING, status: 'saved' }).success).toBe(true);
	expect(setStatusInput.safeParse({ id: LISTING, status: 'viewing_booked' }).success).toBe(false);
});

it('reads a preview, and nothing else', () => {
	expect(parsePreview(preview)).toMatchObject({ address: 'Hamngatan 1', status: 'saved' });
	expect(parsePreview('not json')).toBeNull();
	expect(parsePreview('{"address":1}')).toBeNull();
	expect(parsePreview(undefined)).toBeNull();
});

describe('actionCards', () => {
	it('says what each suggestion changes and where it stands', () => {
		const cards = actionCards([
			action('set_status', 'approval-requested', { status: 'applied' }),
			action('set_viewing', 'approval-responded', { date: '2026-12-24', time: '17:00' }),
			action('add_note', 'output-available', { text: ' Ring på måndag ' }, { approved: true }),
			action('add_note', 'output-denied', { text: 'Nej' }, { approved: false }, 'declined')
		]);
		expect(cards.map((card) => [card.state, card.change])).toEqual([
			['waiting', { name: 'set_status', status: 'applied' }],
			['saving', { name: 'set_viewing', viewing_at: '2026-12-24T16:00:00.000Z' }],
			['done', { name: 'add_note', text: 'Ring på måndag' }],
			['declined', { name: 'add_note', text: 'Nej' }]
		]);
	});

	it('shows a no at once, before the server has heard it', () => {
		const [card] = actionCards([
			action('add_note', 'approval-responded', { text: 'x' }, { approved: false })
		]);
		expect(card.state).toBe('declined');
	});

	it('leaves out what the server turned down itself, read tools and half-written input', () => {
		expect(
			actionCards([
				action('set_status', 'output-denied', { status: 'saved' }, { isAutomatic: true }),
				action('search_listings', 'output-available'),
				action('set_status', 'approval-requested', { status: 'nonsense' }),
				{ type: 'tool-add_note', toolCallId: 'x', state: 'input-streaming', input: undefined }
			])
		).toEqual([]);
	});
});

it('keeps words and suggestions in the order they were written', () => {
	const segments = answerSegments([
		text('Jag hittade den.'),
		action('search_listings', 'output-available'),
		text('Spara?'),
		action('set_status', 'output-available', { status: 'saved' }, { approved: true }),
		text('Sparad.')
	]);
	expect(segments.map((s) => (s.kind === 'text' ? s.text : s.card.state))).toEqual([
		'Jag hittade den.\n\nSpara?',
		'done',
		'Sparad.'
	]);
});

describe('answeredActions', () => {
	it('keeps the words and answered suggestions, not what the read tools returned', () => {
		const answered = answeredActions([
			question,
			answer(
				{ type: 'step-start' },
				action('search_listings', 'output-available'),
				{ type: 'step-start' },
				text('Spara?'),
				action('set_status', 'approval-responded', { status: 'saved' }, { approved: true }),
				text('Avbrutet mitt i')
			)
		]);
		expect(answered?.parts.map((part) => part.type)).toEqual([
			'step-start',
			'step-start',
			'text',
			'tool-set_status'
		]);
	});

	it('is nothing when the chat ends with a question or an unanswered suggestion', () => {
		expect(answeredActions([question])).toBeNull();
		expect(
			answeredActions([question, answer(action('set_status', 'approval-requested'))])
		).toBeNull();
		expect(answeredActions('nonsense')).toBeNull();
	});
});

it('goes on after an answered suggestion, and asks again otherwise', () => {
	const saved = action('set_status', 'output-available', { status: 'saved' }, { approved: true });
	const waiting = action('add_note', 'approval-requested', { text: 'x' });
	expect(endsWithAnsweredAction([question, answer(saved)])).toBe(true);
	expect(endsWithAnsweredAction([question, answer(saved, waiting)])).toBe(false);
	expect(endsWithAnsweredAction([question, answer(text('Hej'))])).toBe(false);
	expect(endsWithAnsweredAction([question])).toBe(false);
});
