import { PDFiumLibrary } from '@hyzyla/pdfium';
import { PDFDocument, rgb } from 'pdf-lib';
import sharp from 'sharp';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Furniture, Place, Room } from '#lib/furniture.ts';
import { numberFurniture } from '#lib/plan-print.ts';
import { furnishingFileName, furnishingPdf, signsPdf } from './plan-pdf.ts';
import { printPicture, printPictures } from './plan-print.ts';

const url = 'https://example.com/plan.gif';
const answering = (body: Uint8Array) =>
	(() => Promise.resolve(new Response(body as BodyInit))) as typeof fetch;

/** A white drawing with a black wall round it and a red piece of furniture in it. */
const drawing = (width: number, height: number) =>
	sharp({ create: { width, height, channels: 3, background: '#fff' } }).composite([
		{
			input: Buffer.from(
				`<svg width="${width}" height="${height}"><rect x="50" y="50" width="${width - 100}" height="${height - 100}" fill="#fff" stroke="#000" stroke-width="8"/><rect x="100" y="100" width="40" height="40" fill="#f00"/></svg>`
			)
		}
	]);

const rooms: Room[] = [
	{ name: 'Kök', x1: 0.1, y1: 0.1, x2: 0.45, y2: 0.9 },
	{ name: 'Vardagsrum', x1: 0.5, y1: 0.1, x2: 0.9, y2: 0.9 }
];
const pieces = (count: number): Furniture[] =>
	Array.from({ length: count }, (_, i) => ({
		id: String(i),
		name: `Möbel med ett långt namn → ${i}`,
		width_cm: 60,
		depth_cm: 40
	}));

const numbered = (count: number, placed: number, inRooms = rooms) =>
	numberFurniture(
		[
			{
				url,
				scale: { ax: 0.1, ay: 0.95, bx: 0.6, by: 0.95, length_cm: 500 },
				rooms: inRooms,
				drawn: [],
				places: new Map(
					pieces(placed).map(({ id }, i): [string, Place] => [
						id,
						{ x: 0.15 + (i % 8) * 0.1, y: 0.15 + Math.floor(i / 8) * 0.09, turn: i * 15 }
					])
				)
			}
		],
		pieces(count)
	);

/** The text of each page, a word at a time. */
async function wordsOf(bytes: Uint8Array): Promise<string[][]> {
	const document = await (await PDFiumLibrary.init()).loadDocument(bytes);
	const words = [...document.pages()].map((page) => page.getText().split(/\s+/));
	document.destroy();
	return words;
}

afterEach(() => vi.restoreAllMocks());

describe('printPicture', () => {
	const scale = { ax: 0.1, ay: 0.5, bx: 0.6, by: 0.5, length_cm: 500 };
	const bare = { scale, rooms: [], drawn: [], pieces: [] };
	it('is grey, without its empty edges and without the furniture drawn on it', async () => {
		const file = await drawing(600, 400).gif().toBuffer();
		const drawn = [{ name: 'Säng', x1: 98 / 600, y1: 98 / 400, x2: 142 / 600, y2: 142 / 400 }];
		const { jpeg, part, ratio } = await printPicture(file, { ...bare, drawn });
		expect(ratio).toBe(1.5);
		expect(part.x1 * 600).toBeCloseTo(40, 0);
		expect(part.y2 * 400).toBeCloseTo(360, 0);
		const { data, info } = await sharp(jpeg).raw().toBuffer({ resolveWithObject: true });
		expect((await sharp(jpeg).metadata()).space).toBe('b-w');
		const grey = (x: number, y: number) => data[((y - 40) * info.width + x - 40) * info.channels];
		expect(grey(120, 120)).toBeGreaterThan(245);
		expect(grey(50, 200)).toBeLessThan(90);
		const kept = await printPicture(file, bare);
		const with_ = await sharp(kept.jpeg).raw().toBuffer();
		expect(with_[((120 - 40) * info.width + 80) * info.channels]).toBeLessThan(150);
	});

	it('is the right way up when the picture says how it was held', async () => {
		const file = await drawing(600, 400).jpeg().withMetadata({ orientation: 6 }).toBuffer();
		expect((await printPicture(file, bare)).ratio).toBeCloseTo(2 / 3);
	});

	it('takes nothing but a picture', async () => {
		await expect(printPicture(Buffer.from(`<svg>${' '.repeat(50)}</svg>`), bare)).rejects.toThrow(
			'Not a picture'
		);
	});
});

describe('printPictures', () => {
	it('answers nothing when a drawing cannot be had', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const { plans } = numbered(1, 1);
		expect(await printPictures(plans, answering(Buffer.from('<html>no</html>')))).toBeNull();
	});

	it('takes a plan that is a PDF', async () => {
		const pdf = await PDFDocument.create();
		pdf
			.addPage([595, 842])
			.drawRectangle({ x: 100, y: 421, width: 300, height: 200, color: rgb(0, 0, 0) });
		const [picture] = (await printPictures(numbered(1, 0, []).plans, answering(await pdf.save())))!;
		expect(picture.ratio).toBeCloseTo(595 / 842, 2);
		// The upper half of the page, not the lower.
		expect(picture.part.y1).toBeLessThan(0.3);
		expect(picture.part.y2).toBeCloseTo(0.5, 1);
	});
});

describe('furnishingPdf', () => {
	const make = async (print: ReturnType<typeof numbered>, width = 600, height = 400) => {
		const file = await drawing(width, height).png().toBuffer();
		const pictures = (await printPictures(print.plans, answering(file)))!;
		return furnishingPdf({ home: 'Åkergatan 4', print }, pictures, 'sv');
	};

	it('has the drawing on the first page and every number again in the list, with 60 pieces', async () => {
		const bytes = await make(numbered(60, 57));
		expect((await PDFDocument.load(bytes)).getTitle()).toBe('Möblering – Åkergatan 4');
		const [plan, ...lists] = await wordsOf(bytes);
		const list = lists.flat();
		for (let number = 1; number <= 57; number++) {
			expect(plan).toContain(String(number));
			expect(list).toContain(String(number));
		}
		expect(plan).toContain('Vardagsrum');
		expect(list).toContain('Vardagsrum');
		// A letter the fonts lack is no reason to fail.
		expect(list.join(' ')).toMatch(/Inte placerade.*Möbel med ett långt namn \? 59/);
	});

	it('lays the page down for a wide drawing and stands it up for a tall one', async () => {
		const sizes = async (width: number, height: number) =>
			(await PDFDocument.load(await make(numbered(3, 3), width, height))).getPage(0).getSize();
		expect((await sizes(900, 400)).width).toBeGreaterThan(800);
		expect((await sizes(400, 1200)).width).toBeLessThan(600);
	});

	it('has one list while no rooms are known', async () => {
		const [, list] = await wordsOf(await make(numbered(3, 3, [])));
		expect(list.join(' ')).toContain('Möbler på ritningen');
		expect(list.join(' ')).not.toContain('Utanför rummen');
	});
});

describe('signsPdf', () => {
	it('is a page per room with its pieces, however many', async () => {
		const print = numbered(60, 60);
		const pages = await wordsOf(await signsPdf({ home: 'Åkergatan 4', print }, 'sv'));
		expect(pages.map(([name]) => name)).toEqual(['Kök', 'Vardagsrum']);
		for (const [i, words] of pages.entries())
			for (const { number } of print.rooms[i].pieces) expect(words).toContain(String(number));
	});
});

describe('furnishingFileName', () => {
	it('names the home in plain letters', () => {
		expect(furnishingFileName('Åkergatan 4', 'sv', false)).toBe('moblering-akergatan-4.pdf');
		expect(furnishingFileName('!', 'en', true)).toBe('door-signs.pdf');
	});
});
