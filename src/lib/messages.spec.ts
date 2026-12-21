import { describe, expect, it } from 'vitest';
import {
	defaultTemplate,
	fillTemplate,
	mailtoLink,
	MESSAGE_MAX,
	messageSubject,
	parseSentForm,
	parseStoredMessage,
	parseTemplateForm,
	placeholderValues,
	shouldMarkApplied,
	storedMessageKey,
	templateBody,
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
		expect(text).not.toContain('sammanfattning');
		expect(text).not.toMatch(/\n\n\n/);
		expect(text).toContain('Vi kan flytta in från');
	});

	it('keeps unknown placeholders as typed', () => {
		expect(fillTemplate('Hej {adress}, {address}', placeholderValues(context, 'sv'))).toBe(
			'Hej {adress}, Exempelgatan 3'
		);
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
		body: 'Hej!',
		templateId: 't2',
		language: 'en',
		linkId: 'l1',
		offered: true,
		undo: null
	};

	it('restores what was stored', () => {
		expect(parseStoredMessage(JSON.stringify(stored), known)).toEqual(stored);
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

	it('keeps the undo with its choices', () => {
		const undo = {
			text: 'Min text',
			templateId: 'default',
			language: 'sv',
			linkId: '',
			reason: 'draft'
		};
		expect(parseStoredMessage(JSON.stringify({ ...stored, undo }), known)?.undo).toEqual(undo);
		expect(
			parseStoredMessage(
				JSON.stringify({ ...stored, undo: { ...undo, templateId: 'gone', linkId: 'gone' } }),
				known
			)?.undo
		).toEqual({ ...undo, templateId: 'default', linkId: '' });
	});

	it('drops a broken undo but keeps the text', () => {
		for (const undo of [{ text: 'x', reason: 'other' }, { text: ' ', reason: 'refill' }, 'x']) {
			const restored = parseStoredMessage(JSON.stringify({ ...stored, undo }), known);
			expect(restored?.body).toBe('Hej!');
			expect(restored?.undo).toBeNull();
		}
	});

	it('keys the storage by listing', () => {
		expect(storedMessageKey('abc')).toBe('flyttapp:message:abc');
	});
});
