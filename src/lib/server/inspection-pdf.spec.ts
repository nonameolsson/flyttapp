import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import type { ReportDoc, ReportSection } from '#lib/inspection-report.ts';
import { inspectionPdf, reportFileName } from './inspection-pdf.ts';

// An 8 × 6 grey JPEG.
const JPEG = new Uint8Array(
	Buffer.from(
		'/9j/4AAQSkZJRgABAQAAAQABAAD/4gHYSUNDX1BST0ZJTEUAAQEAAAHIAAAAAAQwAABtbnRyUkdCIFhZWiAH4AABAAEAAAAAAABhY3NwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQAA9tYAAQAAAADTLQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAlkZXNjAAAA8AAAACRyWFlaAAABFAAAABRnWFlaAAABKAAAABRiWFlaAAABPAAAABR3dHB0AAABUAAAABRyVFJDAAABZAAAAChnVFJDAAABZAAAAChiVFJDAAABZAAAAChjcHJ0AAABjAAAADxtbHVjAAAAAAAAAAEAAAAMZW5VUwAAAAgAAAAcAHMAUgBHAEJYWVogAAAAAAAAb6IAADj1AAADkFhZWiAAAAAAAABimQAAt4UAABjaWFlaIAAAAAAAACSgAAAPhAAAts9YWVogAAAAAAAA9tYAAQAAAADTLXBhcmEAAAAAAAQAAAACZmYAAPKnAAANWQAAE9AAAApbAAAAAAAAAABtbHVjAAAAAAAAAAEAAAAMZW5VUwAAACAAAAAcAEcAbwBvAGcAbABlACAASQBuAGMALgAgADIAMAAxADb/2wBDABsSFBcUERsXFhceHBsgKEIrKCUlKFE6PTBCYFVlZF9VXVtqeJmBanGQc1tdhbWGkJ6jq62rZ4C8ybqmx5moq6T/2wBDARweHigjKE4rK06kbl1upKSkpKSkpKSkpKSkpKSkpKSkpKSkpKSkpKSkpKSkpKSkpKSkpKSkpKSkpKSkpKSkpKT/wAARCAAGAAgDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAL/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFAEBAAAAAAAAAAAAAAAAAAAAAP/EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/AKAB/9k=',
		'base64'
	)
);

const section = (i: number, photos: string[] = []): ReportSection => ({
	heading: `Rum ${i}`,
	status: 'Har fel',
	faulty: true,
	text: 'En repa på golvet 🙂',
	photos: photos.map((id) => ({ id, caption: `Bild ${id}` }))
});

const doc = (rooms: ReportSection[]): ReportDoc => ({
	locale: 'sv',
	title: 'Inflyttningsbesiktning',
	home: 'Åkergatan 4',
	tenants: 'Hyresgäster: Alex och Sam',
	made: 'Skapad 23 december 2026 med Flyttapp',
	facts: [{ label: 'Besiktningsdag', value: '23 december 2026' }],
	ownRecord: 'Det här är hyresgästernas egen anteckning.',
	smallPhotos: 'Bilderna är förminskade.',
	metersHeading: 'Mätare och nycklar',
	meters: [{ label: 'Antal nycklar', value: '3', figure: true }],
	roomsHeading: 'Rum',
	rooms,
	faultsHeading: 'Fel som upptäckts senare',
	faults: [],
	otherHeading: 'Andra bilder',
	other: [],
	pageNote: 'Hyresgästernas egen anteckning'
});

describe('inspectionPdf', () => {
	it('draws the report with its photos on as many pages as it takes', async () => {
		const ids = Array.from({ length: 12 }, (_, i) => String(i));
		const bytes = await inspectionPdf(
			doc([section(1, ids), section(2)]),
			new Map(ids.map((id) => [id, JPEG]))
		);
		const pdf = await PDFDocument.load(bytes);
		// Six rows of two photos, each scaled to the width of a column.
		expect(pdf.getPageCount()).toBeGreaterThanOrEqual(2);
		expect(pdf.getTitle()).toBe('Inflyttningsbesiktning – Åkergatan 4');
	});

	it('manages a room name too long for one line, and no photos at all', async () => {
		const long = { ...section(1), heading: 'Vindsförrådet '.repeat(5).trim() };
		const bytes = await inspectionPdf(doc([long]), new Map(), { small: true });
		expect((await PDFDocument.load(bytes)).getPageCount()).toBe(1);
	});
});

describe('reportFileName', () => {
	it('names the home in plain letters, in the language of the report', () => {
		expect(reportFileName({ locale: 'sv', home: 'Åkergatan 4 B' })).toBe(
			'besiktning-akergatan-4-b.pdf'
		);
		expect(reportFileName({ locale: 'en', home: '' })).toBe('inspection.pdf');
	});
});
