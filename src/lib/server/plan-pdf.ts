import { PDFDocument, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import type { Furniture } from '#lib/furniture.ts';
import { m } from '#lib/paraglide/messages.js';
import { hasBack } from '#lib/plan-model.ts';
import {
	cornersOf,
	placeLabels,
	placeName,
	type FurnishingPrint,
	type Numbered,
	type RoomList,
	type Shape,
	type Size,
	type Spot
} from '#lib/plan-print.ts';
import type { Language } from '#lib/supabase/database.types.ts';
import type { PrintPicture } from './plan-print.ts';
import { fileSlug, loadFonts, MARGIN, PAGE, pdfText, wrap, Writer } from './summary-pdf.ts';

/**
 * The furniture plan for the day of the move (spec 7.21, 7.19) as an A4 PDF:
 * the drawing with a number on each piece, then a list per room to tick. All
 * in black and white, as it is meant for a printer. `signsPdf()` makes a page
 * per room to put on its door.
 */

/** Black, so that a printer needs no other ink. */
const INK = rgb(0, 0, 0);
const WHITE = rgb(1, 1, 1);
const GREY = rgb(0.35, 0.35, 0.35);
/** The drawing's own margin: about what a home printer cannot reach. */
const EDGE = 26;
const HEAD = 40;
const FOOT = 20;

type Fonts = Awaited<ReturnType<typeof loadFonts>>;
type Context = { fonts: Fonts; language: Language; home: string };

async function start(title: string, { home, language }: Omit<Context, 'fonts'>) {
	const pdf = await PDFDocument.create();
	pdf.setTitle(`${title} – ${home}`);
	pdf.setLanguage(language === 'sv' ? 'sv-SE' : 'en-GB');
	pdf.setProducer('Flyttapp');
	pdf.setCreator('Flyttapp');
	return { pdf, fonts: await loadFonts(pdf) };
}

/** Text on one line, with "…" where it had to be cut. */
function oneLine(value: string, font: PDFFont, size: number, width: number): string {
	const text = pdfText(value.replace(/\s+/g, ' '), font);
	if (font.widthOfTextAtSize(text, size) <= width) return text;
	let cut = text.length;
	while (cut > 1 && font.widthOfTextAtSize(`${text.slice(0, cut)}…`, size) > width) cut--;
	return `${text.slice(0, cut).trimEnd()}…`;
}

const sizeText = ({ width_cm, depth_cm }: Furniture) => `${width_cm} × ${depth_cm} cm`;
const listName = ({ name }: RoomList, locale: { locale: Language }) =>
	name ?? m.print_outside({}, locale);

/** A line through points that are given with y down from the page's top. */
function outline(
	page: PDFPage,
	points: Spot[],
	look: { width: number; closed?: boolean; fill?: number }
) {
	const path = points.map(({ x, y }, i) => `${i ? 'L' : 'M'}${x.toFixed(2)} ${y.toFixed(2)}`);
	page.drawSvgPath(path.join(' ') + (look.closed ? ' Z' : ''), {
		x: 0,
		y: page.getHeight(),
		borderColor: INK,
		borderWidth: look.width,
		...(look.fill ? { color: WHITE, opacity: look.fill } : {})
	});
}

/** The drawing on a page of its own, lying down when that makes it larger. */
async function drawPlan(
	pdf: PDFDocument,
	{ fonts, language, home }: Context,
	plan: FurnishingPrint['plans'][number],
	picture: PrintPicture,
	title: string
) {
	const locale = { locale: language };
	const { part, ratio, drawingCm } = picture;
	const whole = { width: drawingCm, height: drawingCm / ratio };
	const [wide, high] = [(part.x2 - part.x1) * whole.width, (part.y2 - part.y1) * whole.height];
	const fits = ({ width, height }: Size) =>
		Math.min((width - 2 * EDGE) / wide, (height - 2 * EDGE - HEAD - FOOT) / high);
	const lying = { width: PAGE.height, height: PAGE.width };
	const sheet = fits(lying) > fits(PAGE) ? lying : PAGE;
	/** Points per centimetre in the home. */
	const scale = fits(sheet);
	const page = pdf.addPage([sheet.width, sheet.height]);

	const line = `${title} – ${home}`;
	page.drawText(oneLine(line, fonts.bold, 14, sheet.width - 2 * EDGE), {
		x: EDGE,
		y: sheet.height - EDGE - 12,
		size: 14,
		font: fonts.bold,
		color: INK
	});
	page.drawText(oneLine(m.print_plan_note({}, locale), fonts.body, 9, sheet.width - 2 * EDGE), {
		x: EDGE,
		y: sheet.height - EDGE - 27,
		size: 9,
		font: fonts.body,
		color: INK
	});

	const [left, top] = [(sheet.width - wide * scale) / 2, EDGE + HEAD];
	page.drawImage(await pdf.embedJpg(picture.jpeg), {
		x: left,
		y: sheet.height - top - high * scale,
		width: wide * scale,
		height: high * scale
	});
	const onPage = ({ x, y }: Spot): Spot => ({
		x: left + (x - part.x1) * whole.width * scale,
		y: top + (y - part.y1) * whole.height * scale
	});

	const shapes = plan.pieces.map(({ piece, place }): Shape => ({
		...onPage(place),
		width: piece.width_cm * scale,
		height: piece.depth_cm * scale,
		turn: place.turn
	}));
	// The largest first, so that a table stands on its rug.
	const order = shapes
		.map((shape, i) => ({ shape, i }))
		.sort((a, b) => b.shape.width * b.shape.height - a.shape.width * a.shape.height);
	for (const { shape, i } of order) {
		const corners = cornersOf(shape);
		outline(page, corners, { width: 1.3, closed: true, fill: 0.8 });
		if (hasBack(plan.pieces[i].piece.name)) outline(page, corners.slice(0, 2), { width: 3.5 });
	}

	const figure = 10;
	const labels = plan.pieces.map(({ number }) => ({
		width: Math.max(13, fonts.bold.widthOfTextAtSize(String(number), figure) + 5),
		height: 13
	}));
	const spots = placeLabels(shapes, labels, {
		width: sheet.width - EDGE / 2,
		height: sheet.height - EDGE / 2
	});
	for (const spot of spots) {
		if (!spot.to) continue;
		outline(page, [spot, spot.to], { width: 0.8 });
		page.drawCircle({ x: spot.to.x, y: sheet.height - spot.to.y, size: 1.8, color: INK });
	}
	spots.forEach(({ x, y }, i) => {
		const text = String(plan.pieces[i].number);
		page.drawRectangle({
			x: x - labels[i].width / 2,
			y: sheet.height - y - labels[i].height / 2,
			...labels[i],
			color: WHITE,
			borderColor: INK,
			borderWidth: 0.6
		});
		page.drawText(text, {
			x: x - fonts.bold.widthOfTextAtSize(text, figure) / 2,
			y: sheet.height - y - 3.6,
			size: figure,
			font: fonts.bold,
			color: INK
		});
	});

	const taken: (Spot & Size)[] = spots.map((spot, i) => ({ ...spot, ...labels[i] }));
	for (const room of plan.rooms) {
		const [a, b] = [onPage({ x: room.x1, y: room.y1 }), onPage({ x: room.x2, y: room.y2 })];
		// As large as the room allows, but always so that it can be read.
		let size = 10;
		const text = pdfText(room.name, fonts.bold);
		while (size > 7 && fonts.bold.widthOfTextAtSize(text, size) + 8 > b.x - a.x) size -= 0.5;
		const box = { width: fonts.bold.widthOfTextAtSize(text, size) + 4, height: size + 3 };
		const at = placeName({ x1: a.x, y1: a.y, x2: b.x, y2: b.y }, box, shapes, taken);
		taken.push({ ...at, ...box });
		page.drawRectangle({
			x: at.x - box.width / 2,
			y: sheet.height - at.y - box.height / 2,
			...box,
			color: WHITE,
			opacity: 0.85
		});
		page.drawText(text, {
			x: at.x - box.width / 2 + 2,
			y: sheet.height - at.y - size * 0.35,
			size,
			font: fonts.bold,
			color: INK
		});
	}
}

const ROW = 21;
const COLUMN = { number: MARGIN + 24, name: MARGIN + 54 };

function drawRow(w: Writer, piece: Furniture, number: number | null) {
	w.room(ROW);
	const base = w.y - 14;
	w.page.drawRectangle({
		x: MARGIN,
		y: base - 2,
		width: 12,
		height: 12,
		borderColor: INK,
		borderWidth: 1
	});
	if (number !== null)
		w.page.drawText(String(number), {
			x: COLUMN.number,
			y: base,
			size: 12,
			font: w.fonts.bold,
			color: INK
		});
	const size = sizeText(piece);
	const right = PAGE.width - MARGIN;
	const width = w.fonts.body.widthOfTextAtSize(size, 11);
	w.page.drawText(size, { x: right - width, y: base, size: 11, font: w.fonts.body, color: INK });
	w.page.drawText(oneLine(piece.name, w.fonts.body, 12, right - width - 12 - COLUMN.name), {
		x: COLUMN.name,
		y: base,
		size: 12,
		font: w.fonts.body,
		color: INK
	});
	w.y -= ROW;
	w.page.drawLine({
		start: { x: MARGIN, y: w.y },
		end: { x: right, y: w.y },
		thickness: 0.4,
		color: GREY
	});
}

function drawList(
	w: Writer,
	heading: string,
	rows: { piece: Furniture; number: number | null }[],
	continued: string
) {
	const title = (text: string) => {
		w.page.drawText(oneLine(text, w.fonts.bold, 14, PAGE.width - 2 * MARGIN), {
			x: MARGIN,
			y: w.y - 24,
			size: 14,
			font: w.fonts.bold,
			color: INK
		});
		w.y -= 32;
	};
	// The heading stays with the first of what it names.
	w.room(32 + ROW);
	title(heading);
	for (const { piece, number } of rows) {
		const { page } = w;
		w.room(ROW);
		if (w.page !== page) title(continued);
		drawRow(w, piece, number);
	}
	w.y -= 6;
}

/** The page's number at the foot of every page, and that the drawing is for the household itself. */
function drawFeet(pdf: PDFDocument, { fonts, language }: Context) {
	const pages = pdf.getPages();
	const look = { size: 8, font: fonts.body, color: GREY, y: 24 };
	pages.forEach((page, i) => {
		const count = pdfText(
			m.inspection_pdf_page({ page: i + 1, pages: pages.length }, { locale: language }),
			fonts.body
		);
		const width = fonts.body.widthOfTextAtSize(count, look.size);
		page.drawText(count, { ...look, x: page.getWidth() - EDGE - width });
		page.drawText(
			oneLine(
				m.print_foot({}, { locale: language }),
				fonts.body,
				look.size,
				page.getWidth() - 2 * EDGE - width - 12
			),
			{ ...look, x: EDGE }
		);
	});
}

export async function furnishingPdf(
	{ home, print }: { home: string; print: FurnishingPrint },
	pictures: PrintPicture[],
	language: Language
): Promise<Uint8Array<ArrayBuffer>> {
	const locale = { locale: language };
	const title = m.print_title({}, locale);
	const { pdf, fonts } = await start(title, { home, language });
	const context: Context = { fonts, language, home };

	for (const [i, plan] of print.plans.entries())
		await drawPlan(
			pdf,
			context,
			plan,
			pictures[i],
			print.plans.length > 1 ? `${title} ${i + 1}` : title
		);

	const w = new Writer(pdf, fonts);
	w.page.drawText(oneLine(m.print_list_title({ home }, locale), fonts.bold, 18, 499), {
		x: MARGIN,
		y: w.y - 16,
		size: 18,
		font: fonts.bold,
		color: INK
	});
	w.y -= 26;
	w.paragraph(m.print_list_note({}, locale), { size: 10 });
	// Without rooms there is one list, which needs no name of its own.
	const single = print.plans.every(({ rooms }) => rooms.length === 0);
	for (const list of print.rooms) {
		if (list.pieces.length === 0) continue;
		const name = single ? m.print_placed({}, locale) : listName(list, locale);
		drawList(w, name, list.pieces, m.print_continued({ name }, locale));
	}
	if (print.unplaced.length > 0) {
		const name = m.print_unplaced({}, locale);
		drawList(
			w,
			name,
			print.unplaced.map((piece) => ({ piece, number: null })),
			m.print_continued({ name }, locale)
		);
	}
	drawFeet(pdf, context);
	// A copy backed by a plain ArrayBuffer, which a Response body accepts.
	return new Uint8Array(await pdf.save());
}

/** A page per room with its name in large letters and what goes in it. */
export async function signsPdf(
	{ home, print }: { home: string; print: FurnishingPrint },
	language: Language
): Promise<Uint8Array<ArrayBuffer>> {
	const title = m.print_signs_title({}, { locale: language });
	const { pdf, fonts } = await start(title, { home, language });
	const width = PAGE.width - 2 * MARGIN;
	for (const { name, pieces } of print.rooms) {
		if (name === null) continue;
		const page = pdf.addPage([PAGE.width, PAGE.height]);
		let y = drawSignName(page, fonts.bold, name, width);
		if (pieces.length === 0) continue;
		// All on the page, however many they are.
		const row = Math.min(34, (y - MARGIN) / pieces.length);
		for (const one of pieces) drawSignRow(page, fonts, one, (y -= row), row * 0.62);
	}
	return new Uint8Array(await pdf.save());
}

/** The name as large as the page is wide, on two lines when it is long. Returns where it ends. */
function drawSignName(page: PDFPage, font: PDFFont, name: string, width: number): number {
	const text = pdfText(name, font);
	let size = 96;
	const longest = () =>
		Math.max(...text.split(' ').map((word) => font.widthOfTextAtSize(word, size)));
	while (size > 24 && (longest() > width || wrap(text, font, size, width).length > 2)) size -= 2;
	let y = PAGE.height - MARGIN;
	for (const line of wrap(text, font, size, width)) {
		y -= size;
		page.drawText(line, { x: MARGIN, y, size, font, color: INK });
		y -= size * 0.12;
	}
	y -= 18;
	page.drawLine({
		start: { x: MARGIN, y },
		end: { x: MARGIN + width, y },
		thickness: 2,
		color: INK
	});
	return y - 8;
}

function drawSignRow(
	page: PDFPage,
	fonts: Fonts,
	{ number, piece }: Numbered,
	y: number,
	size: number
) {
	const text = sizeText(piece);
	const right = PAGE.width - MARGIN;
	const wide = fonts.body.widthOfTextAtSize(text, size * 0.75);
	const name = MARGIN + size * 2.1;
	page.drawText(String(number), { x: MARGIN, y, size, font: fonts.bold, color: INK });
	page.drawText(oneLine(piece.name, fonts.body, size, right - wide - 12 - name), {
		x: name,
		y,
		size,
		font: fonts.body,
		color: INK
	});
	page.drawText(text, { x: right - wide, y, size: size * 0.75, font: fonts.body, color: INK });
}

/** The file's name, with the home's address. Plain ASCII, for the header. */
export function furnishingFileName(home: string, language: Language, signs: boolean): string {
	const stem =
		language === 'sv'
			? signs
				? 'dorrskyltar'
				: 'moblering'
			: signs
				? 'door-signs'
				: 'furniture-plan';
	const place = fileSlug(home);
	return place ? `${stem}-${place}.pdf` : `${stem}.pdf`;
}
