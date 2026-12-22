import { describe, expect, it } from 'vitest';
import { LANDLORD_NOTES, landlordNoteFor } from './landlord-notes.ts';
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
