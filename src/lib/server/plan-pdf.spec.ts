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
				drawing: 1,
				scale: { ax: 0.1, ay: 0.95, bx: 0.6, by: 0.95, length_cm: 500 },
				measures: [],
				rooms: inRooms,
				mirrored: false,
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
	const bare = { scale, measures: [], rooms: [], mirrored: false, drawn: [], pieces: [] };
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

	it('takes no ink for a coloured floor, but keeps the lines on it', async () => {
		const file = await sharp({
			create: { width: 600, height: 400, channels: 3, background: '#d2b48c' }
		})
			.composite([
				{
					input: Buffer.from(
						'<svg width="600" height="400"><path d="M100 0V400" stroke="#444" stroke-width="3"/></svg>'
					)
				}
			])
			.png()
			.toBuffer();
		const { jpeg } = await printPicture(file, bare);
		const { data, info } = await sharp(jpeg).raw().toBuffer({ resolveWithObject: true });
		expect(data[(200 * info.width + 300) * info.channels]).toBeGreaterThan(250);
		expect(data[(200 * info.width + 100) * info.channels]).toBeLessThan(170);
	});

	it('is the right way up when the picture says how it was held', async () => {
		const file = await drawing(600, 400).jpeg().withMetadata({ orientation: 6 }).toBuffer();
		expect((await printPicture(file, bare)).ratio).toBeCloseTo(2 / 3);
	});

	it('is turned left to right when the app shows it mirrored, also when it was held on its side', async () => {
		const marked = sharp({ create: { width: 600, height: 400, channels: 3, background: '#fff' } })
			.composite([
				{
					input: Buffer.from(
						'<svg width="600" height="400"><path d="M5 5H595V395H5Z" fill="none" stroke="#000" stroke-width="6"/><rect x="60" y="60" width="60" height="60"/></svg>'
					)
				}
			])
			.jpeg();
		const darkIn = async (file: Buffer, at: { x: number; y: number }) => {
			const { jpeg, part } = await printPicture(file, { ...bare, mirrored: true });
			const { data, info } = await sharp(jpeg).raw().toBuffer({ resolveWithObject: true });
			const [x, y] = [
				Math.round(((at.x - part.x1) / (part.x2 - part.x1)) * info.width),
				Math.round(((at.y - part.y1) / (part.y2 - part.y1)) * info.height)
			];
			return data[(y * info.width + x) * info.channels] < 120;
		};
		const upright = await marked.toBuffer();
		expect(await darkIn(upright, { x: 1 - 90 / 600, y: 90 / 400 })).toBe(true);
		expect(await darkIn(upright, { x: 90 / 600, y: 90 / 400 })).toBe(false);
		// Turned a quarter clockwise the mark is at the top right, and mirrored at the top left.
		const held = await sharp(upright).withMetadata({ orientation: 6 }).toBuffer();
		expect(await darkIn(held, { x: 90 / 400, y: 90 / 600 })).toBe(true);
	});

	it('has the scale that was measured in the home, also without a line', async () => {
		const file = await drawing(600, 400).png().toBuffer();
		const kitchen = { plan_url: url, room: 'Kök', x: 0.2, y: 0.5, width_cm: 385 };
		const bareSides = { length_cm: null, height_cm: null, width_ok: false, length_ok: false };
		const measures = [{ ...kitchen, ...bareSides }];
		expect((await printPicture(file, { ...bare, rooms })).drawingCm).toBe(1000);
		const { drawingCm } = await printPicture(file, { ...bare, scale: null, rooms, measures });
		expect(drawingCm).toBeCloseTo(1100);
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
			(await PDFDocument.load(await make(numbered(40, 40), width, height))).getPage(0).getSize();
		expect((await sizes(900, 400)).width).toBeGreaterThan(800);
		expect((await sizes(400, 1200)).width).toBeLessThan(600);
	});

	it('has one list while no rooms are known', async () => {
		const [list] = await wordsOf(await make(numbered(3, 3, [])));
		expect(list.join(' ')).toContain('Möbler på ritningen');
		expect(list.join(' ')).not.toContain('Utanför rummen');
	});
});

describe('a corner sofa', () => {
	it('is the L it is, with its open corner towards the room', async () => {
		const sofa = { id: '0', name: 'Hörnsoffa', width_cm: 300, depth_cm: 200 };
		const [plan] = numbered(1, 1).plans;
		const print = (name: string) =>
			numberFurniture(
				[{ ...plan, places: new Map([['0', { x: 0.7, y: 0.5, turn: 0 }]]) }],
				[{ ...sofa, name }]
			);
		const file = await drawing(600, 400).png().toBuffer();
		const pdfium = await PDFiumLibrary.init();
		/** Whether there is ink where the lower right corner of a square piece is. */
		const cornered = async (name: string) => {
			const found = print(name);
			const pictures = (await printPictures(found.plans, answering(file)))!;
			const bytes = await furnishingPdf({ home: 'X', print: found }, pictures, 'sv');
			const document = await pdfium.loadDocument(bytes);
			const { data, width } = await document.getPage(0).render({ scale: 1, render: 'bitmap' });
			document.destroy();
			for (let y = 312; y < 332; y++)
				for (let x = 505; x < 527; x++) if (data[(y * width + x) * 4] < 128) return true;
			return false;
		};
		expect(await cornered('Säng')).toBe(true);
		expect(await cornered('Hörnsoffa')).toBe(false);
	});
});

describe('a home on two drawings', () => {
	const both = () => {
		const [plan] = numbered(2, 2).plans;
		const places = (id: string) => new Map([[id, { x: 0.2, y: 0.3, turn: 0 }]]);
		return numberFurniture(
			[
				{ ...plan, rooms, drawing: 1, places: places('0') },
				{ ...plan, rooms, drawing: 3, places: places('1') }
			],
			pieces(2)
		);
	};
	const made = new Date('2026-12-31T08:30:00Z');

	it('says on every paper which drawing, which home and when', async () => {
		const print = both();
		const file = await drawing(600, 400).png().toBuffer();
		const pictures = (await printPictures(print.plans, answering(file)))!;
		const found = { home: 'Åkergatan 4', print };
		const plan = await wordsOf(await furnishingPdf(found, pictures, 'sv', made));
		const signs = await wordsOf(await signsPdf(found, pictures, 'sv', made));
		expect(plan[1].join(' ')).toContain('Möblering, Planlösning 3');
		expect(plan[2].join(' ')).toMatch(/Kök 1 · Planlösning 1.*Kök 2 · Planlösning 3/);
		expect(signs).toHaveLength(4);
		expect(signs[2].join(' ')).toMatch(/^Kök 2 Planlösning 3/);
		expect(signs[1].join(' ')).toContain('Inga möbler ska hit.');
		for (const page of [...plan, ...signs])
			expect(page.join(' ')).toMatch(/Gjord 31 dec. 2026 09:30 · Åkergatan 4/);
	});
});

describe('signsPdf', () => {
	it('shows where in the room it stands when the drawing could be had', async () => {
		const print = numbered(2, 2);
		const file = await drawing(600, 400).png().toBuffer();
		const pictures = (await printPictures(print.plans, answering(file)))!;
		const ones = async (from: typeof pictures | null) =>
			(await wordsOf(await signsPdf({ home: 'Åkergatan 4', print }, from, 'sv')))[0].filter(
				(word) => word === '1'
			).length;
		// In the list, and once more on the drawing.
		expect(await ones(pictures)).toBe((await ones(null)) + 1);
	});

	it('is a page per room with its pieces, however many', async () => {
		const print = numbered(60, 60);
		const pages = await wordsOf(await signsPdf({ home: 'Åkergatan 4', print }, null, 'sv'));
		for (const { room, pieces } of print.rooms) {
			if (!room) continue;
			const words = pages.filter(([name]) => name === room.name).flat();
			for (const { number } of pieces) expect(words).toContain(String(number));
		}
	});
});

describe('furnishingFileName', () => {
	it('names the home in plain letters', () => {
		expect(furnishingFileName('Åkergatan 4', 'sv', false)).toBe('moblering-akergatan-4.pdf');
		expect(furnishingFileName('!', 'en', true)).toBe('door-signs.pdf');
	});
});
