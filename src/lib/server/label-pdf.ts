import { PDFDocument, rgb, type PDFPage } from 'pdf-lib';
import { encode } from 'uqr';
import type { BoxLabel } from '#lib/moving-boxes.ts';
import { m } from '#lib/paraglide/messages.js';
import type { Language } from '#lib/supabase/database.types.ts';
import { capsWidth, drawCaps, loadFonts, PAGE, pdfText, wrap } from './summary-pdf.ts';

/**
 * Labels for moving boxes (issue #354, spec 7.19), eight to an A4 page of plain
 * paper, to cut apart and tape on. Black on white only, as many printers are.
 * What is in a box is never on its label.
 */

const COLUMNS = 2;
const ROWS = 4;
export const LABELS_PER_PAGE = COLUMNS * ROWS;

/** Printers leave the paper's edge blank; the labels keep inside it. */
const EDGE = 20;
const WIDTH = (PAGE.width - 2 * EDGE) / COLUMNS;
const HEIGHT = (PAGE.height - 2 * EDGE) / ROWS;
const PAD = 14;
/** 37 mm. With four modules of white around it, as readers need. */
const CODE = 104;
const QUIET = 4;

const BLACK = rgb(0, 0, 0);
const CUT = rgb(0.6, 0.6, 0.6);

type Fonts = Awaited<ReturnType<typeof loadFonts>>;

/** The code's black squares, a row's neighbours as one, so that no white line shows between them. */
export function qrBars(text: string): {
	size: number;
	bars: { x: number; y: number; w: number }[];
} {
	const { data, size } = encode(text, { ecc: 'M', border: 0 });
	const bars: { x: number; y: number; w: number }[] = [];
	data.forEach((row, y) => {
		for (let x = 0; x < size; x += 1) {
			if (!row[x]) continue;
			const start = x;
			while (x + 1 < size && row[x + 1]) x += 1;
			bars.push({ x: start, y, w: x - start + 1 });
		}
	});
	return { size, bars };
}

function drawCode(page: PDFPage, text: string, left: number, top: number) {
	const { size, bars } = qrBars(text);
	const module = CODE / size;
	// One path: squares drawn one by one get hairlines between the rows on paper.
	const path = bars
		.map(({ x, y, w }) => {
			const [x1, y1] = [x * module, y * module];
			return `M${x1.toFixed(3)} ${y1.toFixed(3)}h${(w * module).toFixed(3)}v${module.toFixed(3)}h${(-w * module).toFixed(3)}z`;
		})
		.join('');
	page.drawSvgPath(path, { x: left, y: top, color: BLACK });
}

function drawLabel(
	page: PDFPage,
	fonts: Fonts,
	label: BoxLabel,
	left: number,
	top: number,
	locale: Language
) {
	page.drawRectangle({
		x: left,
		y: top - HEIGHT,
		width: WIDTH,
		height: HEIGHT,
		borderColor: CUT,
		borderWidth: 0.5,
		borderDashArray: [3, 3]
	});
	const quiet = (CODE / qrBars(label.url).size) * QUIET;
	const codeLeft = left + WIDTH - PAD - CODE;
	drawCode(page, label.url, codeLeft, top - PAD);

	// Beside the code: the room's letter in a frame, read from across a room, and
	// the number under it. Without a letter the frame is there to write it in.
	const x = left + PAD;
	const beside = codeLeft - quiet - x;
	// Lower when it is empty, with room under it to say what it is for.
	const frameHeight = label.letter ? 62 : 52;
	page.drawRectangle({
		x,
		y: top - PAD - frameHeight,
		width: beside,
		height: frameHeight,
		borderColor: BLACK,
		borderWidth: 3
	});
	if (label.letter) {
		const wide = fonts.bold.widthOfTextAtSize(label.letter, 66);
		const size = Math.min(66, (66 * (beside - 14)) / wide);
		// Å, Ä and Ö reach above the other capitals.
		const tall = /[ÅÄÖ]/.test(label.letter) ? 0.93 : 0.72;
		const fits = Math.min(size, (frameHeight - 10) / tall);
		page.drawText(label.letter, {
			x: x + (beside - fonts.bold.widthOfTextAtSize(label.letter, fits)) / 2,
			y: top - PAD - (frameHeight + fits * tall) / 2,
			size: fits,
			font: fonts.bold,
			color: BLACK
		});
	}
	if (!label.letter) {
		const hint = pdfText(m.boxes_label_letter({}, { locale }), fonts.body);
		const hintSize = Math.min(8, (8 * beside) / fonts.body.widthOfTextAtSize(hint, 8));
		page.drawText(hint, {
			x,
			y: top - PAD - frameHeight - 10,
			size: hintSize,
			font: fonts.body,
			color: BLACK
		});
	}
	const number = String(label.number);
	const size = Math.min(48, (48 * beside) / fonts.bold.widthOfTextAtSize(number, 48));
	page.drawText(number, { x, y: top - PAD - CODE + 1, size, font: fonts.bold, color: BLACK });

	// The room's name under them, over the label's whole width, and the tape in
	// words. Two smaller lines when one is not enough, and a line to write on
	// when no room is chosen.
	const width = WIDTH - 2 * PAD;
	let y = top - PAD - CODE - quiet;
	if (label.room) {
		const text = pdfText(label.room, fonts.bold);
		let roomSize = 26;
		while (roomSize > 17 && wrap(text, fonts.bold, roomSize, width).length > 1) roomSize -= 1;
		if (wrap(text, fonts.bold, roomSize, width).length > 1) roomSize = 14;
		for (const line of wrap(text, fonts.bold, roomSize, width).slice(0, 2)) {
			y -= roomSize * 0.76;
			page.drawText(line, { x, y, size: roomSize, font: fonts.bold, color: BLACK });
			y -= roomSize * 0.3;
		}
		if (label.tape)
			page.drawText(pdfText(label.tape, fonts.body), {
				x,
				y: y - 10,
				size: 13,
				font: fonts.body,
				color: BLACK
			});
	} else {
		y -= 24;
		page.drawLine({ start: { x, y }, end: { x: x + width, y }, thickness: 1, color: BLACK });
	}

	if (label.ahead) return drawPenMarks(page, fonts, label.marks, { x, width, top });

	// The marks in frames along the bottom, as large as they fit beside each other.
	const marks = label.marks.map((mark) => pdfText(mark, fonts.bold));
	const frame = (text: string, size: number) => capsWidth(text, fonts.bold, size) + 12;
	const all = (size: number) =>
		marks.reduce((sum, mark) => sum + frame(mark, size), 0) + 6 * (marks.length - 1);
	let markSize = 12;
	while (markSize > 8 && all(markSize) > width) markSize -= 0.5;
	let markLeft = x;
	const markBottom = top - HEIGHT + PAD - 5;
	for (const text of marks) {
		page.drawRectangle({
			x: markLeft,
			y: markBottom,
			width: frame(text, markSize),
			height: markSize + 6,
			borderColor: BLACK,
			borderWidth: 1.5
		});
		drawCaps(page, text, {
			x: markLeft + 6,
			y: markBottom + 3 + markSize * 0.14,
			size: markSize,
			font: fonts.bold,
			color: BLACK
		});
		markLeft += frame(text, markSize) + 6;
	}
}

/** A square before each mark, to tick with a pen, on a label printed before the box is packed. */
function drawPenMarks(
	page: PDFPage,
	fonts: Fonts,
	labels: readonly string[],
	{ x, width, top }: { x: number; width: number; top: number }
) {
	const marks = labels.map((mark) => pdfText(mark, fonts.bold));
	const square = 15;
	const all = (size: number) =>
		marks.reduce((sum, mark) => sum + square + 5 + fonts.bold.widthOfTextAtSize(mark, size), 0) +
		10 * (marks.length - 1);
	let size = 12;
	while (size > 7 && all(size) > width) size -= 0.5;
	const bottom = top - HEIGHT + PAD - 5;
	let left = x;
	for (const text of marks) {
		page.drawRectangle({
			x: left,
			y: bottom,
			width: square,
			height: square,
			borderColor: BLACK,
			borderWidth: 1.5
		});
		page.drawText(text, {
			x: left + square + 5,
			y: bottom + (square - size * 0.7) / 2,
			size,
			font: fonts.bold,
			color: BLACK
		});
		left += square + 15 + fonts.bold.widthOfTextAtSize(text, size);
	}
}

export async function labelPdf(
	labels: readonly BoxLabel[],
	{ title, locale }: { title: string; locale: Language }
): Promise<Uint8Array<ArrayBuffer>> {
	const pdf = await PDFDocument.create();
	pdf.setTitle(title);
	pdf.setLanguage(locale === 'sv' ? 'sv-SE' : 'en-GB');
	pdf.setProducer('Flyttapp');
	pdf.setCreator('Flyttapp');
	const fonts = await loadFonts(pdf);

	let page: PDFPage | undefined;
	labels.forEach((label, i) => {
		const at = i % LABELS_PER_PAGE;
		if (at === 0) page = pdf.addPage([PAGE.width, PAGE.height]);
		drawLabel(
			page!,
			fonts,
			label,
			EDGE + (at % COLUMNS) * WIDTH,
			PAGE.height - EDGE - Math.floor(at / COLUMNS) * HEIGHT,
			locale
		);
	});
	// A copy backed by a plain ArrayBuffer, which a Response body accepts.
	return new Uint8Array(await pdf.save());
}
