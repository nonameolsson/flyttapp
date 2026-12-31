import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { labelPdf, LABELS_PER_PAGE, qrBars } from './label-pdf.ts';

const label = (number: number) => ({
	number,
	room: 'Vardagsrum med ett ovanligt långt namn som måste delas 🙂',
	letter: 'VA',
	tape: 'Röd tejp',
	marks: ['Ömtålig', 'Tung', 'Öppna först'],
	url: `https://flyttapp.example/boxes?box=${number}`
});

describe('labelPdf', () => {
	it('puts sixty boxes on eight A4 pages', async () => {
		const labels = Array.from({ length: 60 }, (_, i) => label(i + 1));
		const bytes = await labelPdf(labels, { title: 'Etiketter', locale: 'sv' });
		const pdf = await PDFDocument.load(bytes);
		expect(pdf.getPageCount()).toBe(Math.ceil(60 / LABELS_PER_PAGE));
		const { width, height } = pdf.getPage(0).getSize();
		expect([Math.round(width), Math.round(height)]).toEqual([595, 842]);
	});
});

describe('qrBars', () => {
	it('starts with the corner every code has', () => {
		const { size, bars } = qrBars('https://flyttapp.example');
		expect(bars[0]).toEqual({ x: 0, y: 0, w: 7 });
		expect(bars.every(({ x, w }) => x + w <= size)).toBe(true);
	});
});
