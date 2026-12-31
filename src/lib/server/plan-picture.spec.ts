import { inflateSync } from 'node:zlib';
import { PDFDocument, rgb } from 'pdf-lib';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { pictureInfo } from '#lib/plan-reading.ts';
import { planPicture, png } from './plan-picture.ts';

const url = 'https://example.com/plan.pdf';
const answering = (body: BodyInit, status = 200) =>
	(() => Promise.resolve(new Response(body, { status }))) as typeof fetch;

/** The colour of one pixel of a PNG made here, undoing its "Up" lines. */
function pixel(picture: Uint8Array, x: number, y: number): number[] {
	const { width } = pictureInfo(picture)!;
	const file = Buffer.from(picture);
	const at = file.indexOf('IDAT');
	const lines = inflateSync(file.subarray(at + 4, at + 4 + file.readUInt32BE(at - 4)));
	return [0, 1, 2].map((colour) => {
		let value = 0;
		for (let row = 0; row <= y; row++) value += lines[row * (width * 3 + 1) + 1 + x * 3 + colour];
		return value & 0xff;
	});
}

/** An upright A4 page whose lower left quarter is red. */
async function pdf(): Promise<ArrayBuffer> {
	const document = await PDFDocument.create();
	const page = document.addPage([595, 842]);
	page.drawRectangle({ x: 0, y: 0, width: 297, height: 421, color: rgb(1, 0, 0) });
	return (await document.save()).slice().buffer;
}

afterEach(() => vi.restoreAllMocks());

describe('planPicture', () => {
	it('draws a PDF as an upright picture on white', async () => {
		const picture = (await planPicture(url, answering(await pdf())))!;
		expect(pictureInfo(picture)).toEqual({ mediaType: 'image/png', width: 1695, height: 2400 });
		expect(pixel(picture, 400, 1800)).toEqual([255, 0, 0]);
		expect(pixel(picture, 400, 600)).toEqual([255, 255, 255]);
		expect(pixel(picture, 1200, 1800)).toEqual([255, 255, 255]);
	});

	it('leaves a picture as it is', async () => {
		const bytes = png(1, 1, new Uint8Array([1, 2, 3, 255]));
		expect(await planPicture(url, answering(bytes as BodyInit))).toEqual(new Uint8Array(bytes));
	});

	it('answers nothing for a missing or broken file, and still draws the next one', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		expect(await planPicture(url, answering('', 404))).toBeNull();
		expect(await planPicture(url, answering('%PDF-1.7 but no more'))).toBeNull();
		expect(await planPicture(url, answering(await pdf()))).not.toBeNull();
	});
});
