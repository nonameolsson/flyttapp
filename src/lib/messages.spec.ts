import { describe, expect, it } from 'vitest';
import {
	addLink,
	addQuestions,
	defaultTemplate,
	fillTemplate,
	mailtoLink,
	MESSAGE_MAX,
	messageSubject,
	parseSentForm,
	dropKeptMessages,
	emptyFields,
	expiresSoon,
	parseChoiceForm,
	parseStoredMessage,
	parseTemplateForm,
	pushUndo,
	swapLink,
	UNDO_DEPTH,
	placeholderValues,
	shortLetter,
	shouldMarkApplied,
	storedMessageKey,
	templateBody,
	unknownFields,
	withField,
	type MessageContext
} from './messages.ts';

const context: MessageContext = {
	listing: {
		address: 'Exempelgatan 3',
		title: 'Ljus trea',
		area: 'Exempelstad',
		type: 'apartment',
		rent_sek: 8500,
		available_from: '2027-02-01',
		sources: [{ source: 'qasa' }]
	},
	names: ['Alex', null, ' Kim '],
	targetMoveIn: '2027-01-15',
	summaryLink: 'https://example.com/s/abc'
};

function form(values: Record<string, string>): FormData {
	const data = new FormData();
	for (const [key, value] of Object.entries(values)) data.set(key, value);
	return data;
}

describe('placeholderValues', () => {
	it('fills in the listing and the household in Swedish', () => {
		const values = placeholderValues(context, 'sv');
		expect(values.address).toBe('Exempelgatan 3');
		expect(values.rent).toBe('8\u00a0500 kr');
		expect(values.our_names).toBe('Alex och Kim');
		expect(values.move_in).toBe('1 februari 2027');
		expect(values.summary_link).toBe('https://example.com/s/abc');
		expect(values.landlord).toBeNull();
	});

	it('uses the other language for the same listing', () => {
		const values = placeholderValues(context, 'en');
		expect(values.rent).toBe('SEK 8,500');
		expect(values.our_names).toBe('Alex and Kim');
		expect(values.move_in).toBe('1 February 2027');
	});

	it('moves in on the later of the listing date and the target date', () => {
		const later = { ...context, targetMoveIn: '2027-04-01' };
		expect(placeholderValues(later, 'sv').move_in).toBe('1 april 2027');
		const none = {
			...context,
			targetMoveIn: null,
			listing: { ...context.listing, available_from: null }
		};
		expect(placeholderValues(none, 'sv').move_in).toBeNull();
	});

	it('names a local landlord, and falls back when the address is missing', () => {
		const values = placeholderValues(
			{
				...context,
				listing: {
					...context.listing,
					address: null,
					title: null,
					sources: [{ source: 'boio' }, { source: 'simrishamns_bostader' }]
				}
			},
			'sv'
		);
		expect(values.landlord).toBe('Simrishamns Bostäder');
		expect(values.address).toBe('Exempelstad');
	});

	it('does not call a housing agency the landlord', () => {
		const sources = [{ source: 'bostadsformedlingen_stockholm' as const }];
		const listing = { ...context.listing, sources };
		expect(placeholderValues({ ...context, listing }, 'sv').landlord).toBeNull();
	});
});

describe('fillTemplate', () => {
	it('fills every line of the built-in template', () => {
		const text = fillTemplate(defaultTemplate().body_sv!, placeholderValues(context, 'sv'));
		expect(text).toContain('bostaden på Exempelgatan 3');
		expect(text).toContain('https://example.com/s/abc');
		expect(text.endsWith('Alex och Kim')).toBe(true);
		expect(text).not.toMatch(/\{|\}/);
	});

	it('leaves out lines whose placeholder has no value', () => {
		const values = placeholderValues(
			{ ...context, summaryLink: null, listing: { ...context.listing, rent_sek: null } },
			'sv'
		);
		const text = fillTemplate(defaultTemplate().body_sv!, values);
		expect(text).not.toContain('Hyran');
		expect(text).not.toContain('underlag');
		expect(text).not.toMatch(/\n\n\n/);
		expect(text).toContain('Vi kan flytta in från');
	});

	it('keeps unknown placeholders as typed', () => {
		expect(fillTemplate('Hej {adress}, {address}', placeholderValues(context, 'sv'))).toBe(
			'Hej {adress}, Exempelgatan 3'
		);
	});
});

describe('emptyFields', () => {
	it('names the fields whose lines are left out', () => {
		const values = placeholderValues(
			{ ...context, summaryLink: null, listing: { ...context.listing, rent_sek: null } },
			'sv'
		);
		expect(emptyFields(defaultTemplate().body_sv!, values)).toEqual(['rent', 'summary_link']);
		expect(emptyFields('Hej {address}', values)).toEqual([]);
	});
});

describe('unknownFields', () => {
	it('names what the app cannot fill in, once', () => {
		expect(unknownFields('{address} {adress}, {Rent} {adress}')).toEqual(['adress', 'Rent']);
		expect(unknownFields(defaultTemplate().body_sv!)).toEqual([]);
		expect(unknownFields('{ inte\nstängt }')).toEqual([]);
	});
});

describe('withField', () => {
	it('puts the field at the cursor, with a space before it when one is missing', () => {
		expect(withField('Hyran är', 'rent', 8, 8)).toEqual({ text: 'Hyran är {rent}', cursor: 15 });
		expect(withField('På  nu', 'address', 3, 3)).toEqual({ text: 'På {address} nu', cursor: 12 });
		expect(withField('', 'our_names', 0, 0)).toEqual({ text: '{our_names}', cursor: 11 });
	});

	it('takes the place of what is marked', () => {
		expect(withField('Hej värden!', 'landlord', 4, 10).text).toBe('Hej {landlord}!');
	});
});

describe('templateBody', () => {
	it('falls back to the other language when a version is missing', () => {
		const template = { id: 'x', name: 'Kort', body_sv: 'Hej', body_en: '  ' };
		expect(templateBody(template, 'en')).toEqual({ body: 'Hej', language: 'sv' });
		expect(templateBody({ ...template, body_en: 'Hi' }, 'en')).toEqual({
			body: 'Hi',
			language: 'en'
		});
	});
});

describe('email', () => {
	it('builds a subject and a mailto link', () => {
		expect(messageSubject(context, 'sv')).toBe('Intresseanmälan: Exempelgatan 3');
		expect(mailtoLink('A & B', 'Rad 1\nRad 2+')).toBe(
			'mailto:?subject=A%20%26%20B&body=Rad%201%0D%0ARad%202%2B'
		);
	});
});

describe('shouldMarkApplied', () => {
	it('only moves new and saved listings to applied', () => {
		expect(shouldMarkApplied(null)).toBe(true);
		expect(shouldMarkApplied('saved')).toBe(true);
		expect(shouldMarkApplied('viewing_booked')).toBe(false);
	});
});

describe('parseTemplateForm', () => {
	it('accepts a template with one language', () => {
		expect(
			parseTemplateForm(form({ name: ' Kort ', body_sv: 'Hej {address}', body_en: '' }))
		).toEqual({
			ok: true,
			value: { name: 'Kort', body_sv: 'Hej {address}', body_en: null }
		});
	});

	it('refuses an empty template, a missing name and identity numbers', () => {
		const result = parseTemplateForm(form({ name: '', body_sv: '', body_en: 'Id 19900101-1234' }));
		expect(result.ok).toBe(false);
		if (!result.ok) {
			expect(result.errors).toEqual({ name: 'required', body_en: 'personnummer' });
		}
		const empty = parseTemplateForm(form({ name: 'Tom', body_sv: ' ', body_en: '' }));
		expect(empty.ok ? null : empty.errors).toEqual({ body: 'empty' });
	});
});

describe('parseSentForm', () => {
	it('reads the sent text and whether to mark the listing applied', () => {
		expect(parseSentForm(form({ body: ' Hej ', applied: 'on' }))).toEqual({
			ok: true,
			body: 'Hej',
			markApplied: true
		});
		expect(parseSentForm(form({ body: '' }))).toEqual({ ok: false });
		expect(parseSentForm(form({ body: 'x'.repeat(4801) }))).toEqual({ ok: false });
	});
});

describe('parseStoredMessage', () => {
	const known = { templateIds: ['default', 't2'], linkIds: ['l1'] };
	const stored = {
		at: Date.now(),
		body: 'Hej!',
		templateId: 't2',
		language: 'en',
		linkId: 'l1',
		offered: true,
		offeredAt: 1,
		short: 'followUp',
		undo: []
	};

	it('restores what was stored', () => {
		expect(parseStoredMessage(JSON.stringify(stored), known)).toEqual(stored);
	});

	it('reads one kept before short letters and the time it was copied were noted', () => {
		const older = { ...stored, offeredAt: undefined, short: undefined };
		expect(parseStoredMessage(JSON.stringify(older), known)).toMatchObject({
			offeredAt: stored.at,
			short: null
		});
	});

	it('falls back for a template or link that is gone', () => {
		const restored = parseStoredMessage(
			JSON.stringify({ ...stored, templateId: 'gone', linkId: 'gone' }),
			known
		);
		expect(restored).toMatchObject({ templateId: 'default', linkId: '' });
	});

	it('ignores nothing, broken JSON or an empty text', () => {
		expect(parseStoredMessage(null, known)).toBeNull();
		expect(parseStoredMessage('{', known)).toBeNull();
		expect(parseStoredMessage(JSON.stringify({ ...stored, body: ' ' }), known)).toBeNull();
	});

	it('keeps text over the limit, to be shortened rather than lost', () => {
		const body = 'x'.repeat(MESSAGE_MAX + 1);
		expect(parseStoredMessage(JSON.stringify({ ...stored, body }), known)?.body).toBe(body);
		expect(
			parseStoredMessage(
				JSON.stringify({ ...stored, body: 'x'.repeat(MESSAGE_MAX * 4 + 1) }),
				known
			)
		).toBeNull();
	});

	it('drops a letter after a week', () => {
		const raw = JSON.stringify(stored);
		const day = 24 * 60 * 60 * 1000;
		expect(parseStoredMessage(raw, known, stored.at + 6 * day)).not.toBeNull();
		expect(parseStoredMessage(raw, known, stored.at + 7 * day)).toBeNull();
	});

	it('clears old letters, or all of them at sign-out, and nothing else', () => {
		const items = new Map([
			[storedMessageKey('u', 'new'), JSON.stringify(stored)],
			[storedMessageKey('u', 'old'), JSON.stringify({ ...stored, at: 0 })],
			['theme', 'x']
		]);
		const storage = {
			get length() {
				return items.size;
			},
			key: (i: number) => [...items.keys()][i] ?? null,
			getItem: (key: string) => items.get(key) ?? null,
			removeItem: (key: string) => void items.delete(key)
		};
		dropKeptMessages(storage, 'old');
		expect([...items.keys()]).toEqual([storedMessageKey('u', 'new'), 'theme']);
		dropKeptMessages(storage, 'all');
		expect([...items.keys()]).toEqual(['theme']);
	});

	const step = {
		text: 'Min text',
		templateId: 'default',
		language: 'sv',
		linkId: '',
		short: null,
		reason: 'draft'
	} as const;

	it('keeps the undo steps with their choices', () => {
		expect(parseStoredMessage(JSON.stringify({ ...stored, undo: [step] }), known)?.undo).toEqual([
			step
		]);
		expect(
			parseStoredMessage(
				JSON.stringify({ ...stored, undo: [{ ...step, templateId: 'gone', linkId: 'gone' }] }),
				known
			)?.undo
		).toEqual([{ ...step, templateId: 'default', linkId: '' }]);
	});

	it('reads the single undo an older version kept', () => {
		expect(parseStoredMessage(JSON.stringify({ ...stored, undo: step }), known)?.undo).toEqual([
			step
		]);
	});

	it('drops broken undo steps but keeps the text', () => {
		for (const undo of [[{ text: 'x', reason: 'other' }], [{ text: ' ', reason: 'refill' }], 'x']) {
			const restored = parseStoredMessage(JSON.stringify({ ...stored, undo }), known);
			expect(restored?.body).toBe('Hej!');
			expect(restored?.undo).toEqual([]);
		}
	});

	it('keys the storage by listing', () => {
		expect(storedMessageKey('u', 'abc')).toBe('flyttapp:message:u:abc');
	});
});

describe('pushUndo', () => {
	it('keeps the newest steps', () => {
		const step = (text: string) =>
			({
				text,
				templateId: 't',
				language: 'sv',
				linkId: '',
				short: null,
				reason: 'refill'
			}) as const;
		let steps = pushUndo([], step('a'));
		for (const text of ['b', 'c', 'd']) steps = pushUndo(steps, step(text));
		expect(steps.map((s) => s.text)).toEqual(['b', 'c', 'd']);
		expect(steps).toHaveLength(UNDO_DEPTH);
	});
});

describe('swapLink', () => {
	const body = 'Hej,\n\nOm oss: https://example.com/s/old\n\nVänliga hälsningar';

	it('swaps the link in place', () => {
		expect(swapLink(body, 'https://example.com/s/old', 'https://example.com/s/new')).toBe(
			'Hej,\n\nOm oss: https://example.com/s/new\n\nVänliga hälsningar'
		);
	});

	it('takes out the line that carried the link', () => {
		expect(swapLink(body, 'https://example.com/s/old', null)).toBe('Hej,\n\nVänliga hälsningar');
	});

	it('is null when the old link is not in the text', () => {
		expect(swapLink('Hej', 'https://example.com/s/old', 'https://example.com/s/new')).toBeNull();
		expect(swapLink(body, null, 'https://example.com/s/new')).toBeNull();
	});
});

describe('expiresSoon', () => {
	const now = new Date('2026-12-21T12:00:00Z');
	it('points out a link that ends within two weeks', () => {
		expect(expiresSoon('2026-12-31T00:00:00Z', now)).toBe(true);
		expect(expiresSoon('2027-02-01T00:00:00Z', now)).toBe(false);
	});
});

describe('parseChoiceForm', () => {
	const form = (entries: Record<string, string>) => {
		const f = new FormData();
		for (const [k, v] of Object.entries(entries)) f.set(k, v);
		return f;
	};
	it('reads a household template and the language', () => {
		const id = '0b0e8c4e-5a8e-4c1e-9a43-2f6f1e0d7a11';
		expect(parseChoiceForm(form({ template: id, language: 'en' }))).toEqual({
			templateId: id,
			language: 'en'
		});
	});
	it('stores the built-in template as null', () => {
		expect(parseChoiceForm(form({ template: 'default', language: 'sv' }))).toEqual({
			templateId: null,
			language: 'sv'
		});
	});
	it('refuses another language', () => {
		expect(parseChoiceForm(form({ template: 'default', language: 'de' }))).toBeNull();
	});
});

describe('addLink', () => {
	it('puts the link above the sign-off of a letter that had none', () => {
		const url = 'https://example.com/s/new';
		const added = addLink('Hej!\n\nHur går det?\n\nVänliga hälsningar\nAlex', url, 'sv');
		expect(added).toBe(
			`Hej!\n\nHur går det?\n\nHär är vårt underlag, om hushållet och ekonomin: ${url}\n\nVänliga hälsningar\nAlex`
		);
	});
});

describe('addQuestions', () => {
	const income = { sv: 'Vilken inkomst kräver ni?', en: 'What income do you require?' };
	const deposit = { sv: 'Hur stor är depositionen?', en: 'How large is the deposit?' };

	it('puts the questions above the sign-off', () => {
		const letter = 'Hej!\n\nVi vill gärna komma på visning.\n\nVänliga hälsningar\nAnna och Bo';
		expect(addQuestions(letter, [income, deposit], 'sv')).toBe(
			'Hej!\n\nVi vill gärna komma på visning.\n\nFrågor om bostaden:\n- Vilken inkomst kräver ni?\n- Hur stor är depositionen?\n\nVänliga hälsningar\nAnna och Bo'
		);
	});

	it("uses the letter's language, and ends a letter without a sign-off", () => {
		expect(addQuestions('Hello,', [income], 'en')).toBe(
			'Hello,\n\nQuestions about the home:\n- What income do you require?'
		);
	});

	it('joins the list that is there, and adds nothing twice', () => {
		const once = addQuestions('Hej!\n\nMvh\nAnna', [income], 'sv')!;
		expect(addQuestions(once, [income, deposit], 'sv')).toBe(
			'Hej!\n\nFrågor om bostaden:\n- Vilken inkomst kräver ni?\n- Hur stor är depositionen?\n\nMvh\nAnna'
		);
		expect(addQuestions(once, [income], 'sv')).toBeNull();
	});
});

describe('shortLetter', () => {
	it('asks how the application goes, in either language, with the address and names', () => {
		const sv = fillTemplate(shortLetter('followUp', 'sv'), placeholderValues(context, 'sv'));
		expect(sv).toContain('Vi har sökt bostaden på Exempelgatan 3');
		const en = fillTemplate(shortLetter('followUp', 'en'), placeholderValues(context, 'en'));
		expect(en).toContain('We have applied for the home at Exempelgatan 3');
		expect(sv + en).not.toMatch(/[{}]/);
	});
});
