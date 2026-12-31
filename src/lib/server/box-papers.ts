import { PDFDocument, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import { BOX_MARKS, markLabel, type MovingBox } from '#lib/moving-boxes.ts';
import { roomNamed, tapeLabel, type MovingPiece, type MovingRoom } from '#lib/moving-day.ts';
import { m } from '#lib/paraglide/messages.js';
import type { Language } from '#lib/supabase/database.types.ts';
import { CONTENT, loadFonts, MARGIN, PAGE, pdfText, wrap } from './summary-pdf.ts';

/**
 * The papers of moving day besides the labels (issues #378 and #355, spec 7.19):
 * a sign for the door of each room that boxes go to, with the same letter and
 * tape as on their labels, and a list to tick off with a pen. Black on white
 * only, and never what is in a box.
 */

const BLACK = rgb(0, 0, 0);
const GREY = rgb(0.35, 0.35, 0.35);

type Fonts = Awaited<ReturnType<typeof loadFonts>>;
type Paper = { home: string; language: Language; made?: Date };

async function start(title: string, language: Language) {
	const pdf = await PDFDocument.create();
	pdf.setTitle(title);
	pdf.setLanguage(language === 'sv' ? 'sv-SE' : 'en-GB');
	pdf.setProducer('Flyttapp');
	pdf.setCreator('Flyttapp');
	return { pdf, fonts: await loadFonts(pdf) };
}

function cut(value: string, font: PDFFont, size: number, width: number): string {
	const text = pdfText(value.replace(/\s+/g, ' '), font);
	if (font.widthOfTextAtSize(text, size) <= width) return text;
	let end = text.length;
	while (end > 1 && font.widthOfTextAtSize(`${text.slice(0, end)}…`, size) > width) end -= 1;
	return `${text.slice(0, end).trimEnd()}…`;
}

function drawFeet(pdf: PDFDocument, fonts: Fonts, { home, language, made = new Date() }: Paper) {
	const date = made.toLocaleString(language === 'sv' ? 'sv-SE' : 'en-GB', {
		timeZone: 'Europe/Stockholm',
		dateStyle: 'medium',
		timeStyle: 'short'
	});
	const look = { size: 8, font: fonts.body, color: GREY, y: 24 };
	const pages = pdf.getPages();
	pages.forEach((page, i) => {
		const count = `${i + 1}/${pages.length}`;
		const right = MARGIN + CONTENT - fonts.body.widthOfTextAtSize(count, look.size);
		page.drawText(count, { ...look, x: right });
		const text = m.boxes_paper_foot({ date, home }, { locale: language });
		page.drawText(cut(text, fonts.body, look.size, right - MARGIN - 12), { ...look, x: MARGIN });
	});
}

/** The letter in a frame, `height` high. Returns the frame's width. */
function drawLetter(
	page: PDFPage,
	font: PDFFont,
	letter: string,
	at: { x: number; top: number; height: number; line: number; width?: number }
): number {
	const tall = /[ÅÄÖ]/.test(letter) ? 0.93 : 0.72;
	const inner = at.height * 0.76;
	const natural = font.widthOfTextAtSize(letter, inner / tall);
	const width = at.width ?? Math.max(at.height, natural + at.height * 0.3);
	const size = (inner / tall) * Math.min(1, (width * 0.86) / natural);
	page.drawRectangle({
		x: at.x,
		y: at.top - at.height,
		width,
		height: at.height,
		borderColor: BLACK,
		borderWidth: at.line
	});
	page.drawText(letter, {
		x: at.x + (width - font.widthOfTextAtSize(letter, size)) / 2,
		y: at.top - (at.height + size * tall) / 2,
		size,
		font,
		color: BLACK
	});
	return width;
}

/** At the top of a sign that also has other things on it. Returns where it ends. */
export function drawRoomLetter(
	page: PDFPage,
	fonts: Fonts,
	{ letter, tape }: Pick<MovingRoom, 'letter' | 'tape'>,
	language: Language
): number {
	const top = PAGE.height - MARGIN;
	const height = 110;
	const width = drawLetter(page, fonts.bold, letter, { x: MARGIN, top, height, line: 5 });
	if (tape)
		page.drawText(pdfText(tapeLabel[tape](language), fonts.bold), {
			x: MARGIN + width + 24,
			y: top - height / 2 - 11,
			size: 32,
			font: fonts.bold,
			color: BLACK
		});
	return top - height - 14;
}

/** A page per room: the letter as large as the paper allows, the name and the tape. */
export async function boxSignsPdf(
	rooms: readonly MovingRoom[],
	paper: Paper
): Promise<Uint8Array<ArrayBuffer>> {
	const locale = { locale: paper.language };
	const { pdf, fonts } = await start(m.print_signs_title({}, locale), paper.language);
	for (const { name, letter, tape } of rooms) {
		const page = pdf.addPage([PAGE.width, PAGE.height]);
		const top = PAGE.height - MARGIN;
		const height = 380;
		drawLetter(page, fonts.bold, letter, { x: MARGIN, top, height, line: 10, width: CONTENT });

		const text = pdfText(name, fonts.bold);
		let size = 84;
		const longest = () =>
			Math.max(...text.split(' ').map((word) => fonts.bold.widthOfTextAtSize(word, size)));
		while (size > 24 && (longest() > CONTENT || wrap(text, fonts.bold, size, CONTENT).length > 2))
			size -= 2;
		let y = top - height - 24;
		for (const line of wrap(text, fonts.bold, size, CONTENT)) {
			y -= size * 0.78;
			page.drawText(line, { x: MARGIN, y, size, font: fonts.bold, color: BLACK });
			y -= size * 0.34;
		}
		if (!tape) continue;
		y -= 34;
		page.drawText(pdfText(tapeLabel[tape](paper.language), fonts.bold), {
			x: MARGIN,
			y,
			size: 36,
			font: fonts.bold,
			color: BLACK
		});
		y -= 18;
		page.drawRectangle({
			x: MARGIN,
			y: y - 56,
			width: CONTENT,
			height: 56,
			borderColor: GREY,
			borderWidth: 1,
			borderDashArray: [6, 4]
		});
		page.drawText(pdfText(m.boxes_signs_tape({}, locale), fonts.body), {
			x: MARGIN + 12,
			y: y - 33,
			size: 14,
			font: fonts.body,
			color: GREY
		});
	}
	drawFeet(pdf, fonts, paper);
	return new Uint8Array(await pdf.save());
}

const ROW = 26;
const TICK = { out: MARGIN + CONTENT - 78, in: MARGIN + CONTENT - 24, size: 16 };

/** Boxes by number and then the furniture, each with a square per end. */
export async function boxListPdf(
	{
		boxes,
		rooms,
		pieces
	}: {
		boxes: readonly MovingBox[];
		rooms: readonly MovingRoom[];
		pieces: readonly MovingPiece[];
	},
	paper: Paper
): Promise<Uint8Array<ArrayBuffer>> {
	const locale = { locale: paper.language };
	const title = m.boxes_list_title({ home: paper.home }, locale);
	const { pdf, fonts } = await start(title, paper.language);
	let page: PDFPage;
	let y = 0;
	const text = (value: string, x: number, size: number, width: number, font = fonts.body) =>
		page.drawText(cut(value, font, size, width), { x, y, size, font, color: BLACK });
	const line = (thickness: number) =>
		page.drawLine({
			start: { x: MARGIN, y: y - 8 },
			end: { x: MARGIN + CONTENT, y: y - 8 },
			thickness,
			color: BLACK
		});
	const newPage = () => {
		page = pdf.addPage([PAGE.width, PAGE.height]);
		y = PAGE.height - MARGIN - 16;
		text(title, MARGIN, 18, CONTENT, fonts.bold);
	};
	const heading = (value: string) => {
		y -= 32;
		text(value, MARGIN, 13, 300, fonts.bold);
		for (const [end, label] of [
			['out', m.boxes_list_out({}, locale)],
			['in', m.boxes_list_in({}, locale)]
		] as const)
			page.drawText(label, { x: TICK[end] - 4, y, size: 11, font: fonts.bold, color: BLACK });
		line(1.2);
	};
	const row = (name: string, draw: () => void) => {
		if (y - ROW < MARGIN + 8) {
			newPage();
			heading(name);
		}
		y -= ROW;
		draw();
		for (const end of ['out', 'in'] as const)
			page.drawRectangle({
				x: TICK[end],
				y: y - 3,
				width: TICK.size,
				height: TICK.size,
				borderColor: BLACK,
				borderWidth: 1.2
			});
		line(0.4);
	};

	newPage();
	const boxesName = m.boxes_day_ticks({}, locale);
	if (boxes.length > 0) heading(boxesName);
	for (const box of boxes)
		row(boxesName, () => {
			const room = roomNamed(rooms, box.room);
			text(String(box.number), MARGIN, 17, 40, fonts.bold);
			text(room?.letter ?? '', MARGIN + 46, 17, 48, fonts.bold);
			text(box.room ?? '', MARGIN + 98, 13, 160);
			const marks = BOX_MARKS.filter((mark) => box[mark]).map((mark) =>
				markLabel[mark](paper.language)
			);
			text(marks.join(', '), MARGIN + 266, 10, TICK.out - MARGIN - 276);
		});
	const piecesName = m.boxes_day_pieces({}, locale);
	if (pieces.length > 0) {
		if (y - 3 * ROW < MARGIN) newPage();
		heading(piecesName);
	}
	for (const piece of pieces)
		row(piecesName, () => text(piece.name, MARGIN, 13, TICK.out - MARGIN - 12));
	drawFeet(pdf, fonts, paper);
	return new Uint8Array(await pdf.save());
}
