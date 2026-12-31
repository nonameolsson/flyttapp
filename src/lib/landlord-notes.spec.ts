import { describe, expect, it } from 'vitest';
import { LANDLORD_NOTES, landlordNoteFor, offerRulesFor } from './landlord-notes.ts';
import { LANDLORD_ADAPTERS } from './landlords.ts';

describe('landlordNoteFor', () => {
	it('finds the landlord through any of a merged home’s sources', () => {
		const note = landlordNoteFor(['qasa', 'boio', 'simrishamns_bostader'], 'sv');
		expect(note?.source).toBe('Simrishamns Bostäders uthyrningspolicy');
		expect(note?.answer).not.toMatch(/gånger/);
	});

	it('answers in the reader’s language', () => {
		expect(landlordNoteFor(['mkb_fastighets_ab'], 'sv')?.answer).toContain('1,5 gånger');
		expect(landlordNoteFor(['mkb_fastighets_ab'], 'en')?.answer).toContain('1.5 times');
	});

	it('gives Balder’s rule before tax and says that some buildings have another', () => {
		const note = landlordNoteFor(['balder'], 'sv');
		expect(note?.answer).toBe('Före skatt: minst tre gånger hyran.');
		expect(note?.points.at(-1)?.text).toContain('investeringsstöd');
	});

	it('knows nothing about other landlords', () => {
		expect(landlordNoteFor(['qasa', 'hkm', 'toString'], 'sv')).toBeNull();
		expect(landlordNoteFor([], 'sv')).toBeNull();
	});
});

describe('LANDLORD_NOTES', () => {
	it.each(Object.entries(LANDLORD_NOTES))('%s names its landlord, link and date', (id, note) => {
		expect(LANDLORD_ADAPTERS).toContain(id);
		expect(note.url).toMatch(/^https:\/\//);
		expect(note.readAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
		const topics = note.sv.points.map((point) => point.topic);
		expect(new Set(topics).size).toBe(topics.length);
		expect(note.en.points.map((point) => point.topic)).toEqual(topics);
		expect(Boolean(note.en.basis)).toBe(Boolean(note.sv.basis));
	});
});

describe('offerRulesFor', () => {
	it('says what a missed answer can cost only for a landlord whose rules say it', () => {
		const rules = offerRulesFor(['boio', 'simrishamns_bostader'], 'sv');
		expect(rules.refusal?.text).toBe(
			'Efter tre nej eller uteblivna svar kan ni inte söka nya lägenheter i tre till fyra månader.'
		);
		expect(rules.refusal?.url).toMatch(/^https:\/\/www\.simrishamnsbostader\.se\//);
		expect(rules.signing?.text).toContain('avaktiveras');
		expect(offerRulesFor(['mkb_fastighets_ab'], 'sv').refusal).toBeNull();
		expect(offerRulesFor(['mkb_fastighets_ab'], 'en').signing?.text).toContain('Boplats Syd');
		expect(offerRulesFor(['qasa', 'hkm', 'toString'], 'sv')).toEqual({
			refusal: null,
			signing: null
		});
	});
});
