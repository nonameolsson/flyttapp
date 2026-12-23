import { PDFDocument, StandardFonts } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { buildSummary } from '#lib/finance/summary.ts';
import { pdfText, summaryFileName, summaryPdf, wrap } from './summary-pdf.ts';

describe('summaryPdf', () => {
	it('draws a summary with Swedish letters into a PDF', async () => {
		const doc = buildSummary(
			{
				fields: ['names', 'intro', 'income'],
				household: 'Testhushållet',
				introduction: 'Vi är två lugna vuxna 🙂 som söker ett hem.\nGärna med trädgård.',
				combined_income: 72000,
				members: [{ name: 'Åsa', monthly_income: 72000 }]
			},
			{ locale: 'sv' }
		);
		const bytes = await summaryPdf(doc, 'Skapat 19 december 2026');
		expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe('%PDF-');
		const pdf = await PDFDocument.load(bytes);
		expect(pdf.getPageCount()).toBe(1);
		expect(pdf.getTitle()).toBe('Underlag för hyresvärd – Testhushållet');
	});

	it('turns a long summary into more pages', async () => {
		const doc = buildSummary(
			{
				fields: ['intro'],
				introduction: Array.from({ length: 200 }, () => 'En mening om hushållet.').join('\n'),
				members: []
			},
			{ locale: 'sv' }
		);
		const pdf = await PDFDocument.load(await summaryPdf(doc, 'Skapat'));
		expect(pdf.getPageCount()).toBeGreaterThan(1);
	});
});

describe('pdf text helpers', () => {
	it('replaces what the standard fonts cannot draw', async () => {
		const font = await (await PDFDocument.create()).embedFont(StandardFonts.Helvetica);
		expect(pdfText('72\u00a0000\u202fkr – åäö 🙂', font)).toBe('72 000 kr – åäö ?');
	});

	it('wraps text to the width and keeps line breaks', async () => {
		const font = await (await PDFDocument.create()).embedFont(StandardFonts.Helvetica);
		const lines = wrap(
			'ett två tre fyra fem\nsex',
			font,
			10,
			font.widthOfTextAtSize('ett två tre', 10)
		);
		expect(lines).toEqual(['ett två tre', 'fyra fem', 'sex']);
	});
});

describe('summaryFileName', () => {
	const doc = (locale: 'sv' | 'en') => buildSummary({ fields: [], members: [] }, { locale });

	it('names the file after the home, in plain letters', () => {
		expect(summaryFileName(doc('sv'), 'Östra Vallgatan 3 B, Åhus')).toBe(
			'underlag-ostra-vallgatan-3-b-ahus.pdf'
		);
		expect(summaryFileName(doc('en'), 'Storgatan 1"\r\n')).toBe('tenant-summary-storgatan-1.pdf');
	});

	it('has a name without a home', () => {
		expect(summaryFileName(doc('sv'))).toBe('underlag-hyresvard.pdf');
		expect(summaryFileName(doc('en'), '!')).toBe('tenant-summary.pdf');
	});
});
