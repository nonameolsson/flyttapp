import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import type { MovingBox } from '#lib/moving-boxes.ts';
import { boxListPdf, boxSignsPdf } from './box-papers.ts';

const rooms = [
	{ id: 'a', name: 'Kök', letter: 'K', tape: 'red' as const },
	{ id: 'b', name: 'Ett ovanligt långt rumsnamn som måste delas 🙂', letter: 'EÅ12', tape: null }
];
const box = (number: number): MovingBox => ({
	id: String(number),
	number,
	room: number % 3 ? rooms[number % 2].name : null,
	contents: 'Vattenkokare',
	fragile: true,
	heavy: number % 2 === 0,
	open_first: false,
	updated_by: null,
	updated_at: '2027-02-08T10:00:00Z',
	out_at: null,
	out_by: null,
	in_at: null,
	in_by: null,
	done_as: null,
	done_at: null,
	done_by: null,
	damage: null
});
const none = { out_at: null, out_by: null, in_at: null, in_by: null };
const paper = { home: 'Åkergatan 4', language: 'sv' as const };

describe('boxSignsPdf', () => {
	it('is a page per room', async () => {
		const pdf = await PDFDocument.load(await boxSignsPdf(rooms, paper));
		expect(pdf.getPageCount()).toBe(2);
	});
});

describe('boxListPdf', () => {
	it('goes on to more pages, boxes first and then furniture', async () => {
		const boxes = Array.from({ length: 60 }, (_, i) => box(i + 1));
		const pieces = [{ id: 'x', name: 'Soffa', ...none }];
		const pdf = await PDFDocument.load(await boxListPdf({ boxes, rooms, pieces }, paper));
		expect(pdf.getPageCount()).toBe(3);
	});
});
