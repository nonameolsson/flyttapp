import { PDFDocument, rgb, type PDFPage } from 'pdf-lib';
import { encode } from 'uqr';
import type { BoxLabel } from '#lib/moving-boxes.ts';
import type { Language } from '#lib/supabase/database.types.ts';
import { drawCaps, loadFonts, PAGE, pdfText, wrap } from './summary-pdf.ts';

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
/** 39 mm. With four modules of white around it, as readers need. */
const CODE = 110;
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

function drawLabel(page: PDFPage, fonts: Fonts, label: BoxLabel, left: number, top: number) {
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

	// The number fills what the code leaves, read from across a room.
	const x = left + PAD;
	const beside = codeLeft - quiet - x;
	const number = String(label.number);
	const size = Math.min(92, (92 * beside) / fonts.bold.widthOfTextAtSize(number, 92));
	page.drawText(number, { x, y: top - PAD - size * 0.72, size, font: fonts.bold, color: BLACK });

	// The room under them, over the label's whole width, on two lines at most.
	if (label.room) {
		const text = pdfText(label.room, fonts.bold);
		const width = WIDTH - 2 * PAD;
		let roomSize = 22;
		while (roomSize > 12 && wrap(text, fonts.bold, roomSize, width).length > 1) roomSize -= 1;
		wrap(text, fonts.bold, roomSize, width)
			.slice(0, 2)
			.forEach((line, i) =>
				page.drawText(line, {
					x,
					y: top - PAD - CODE - 28 - i * roomSize * 1.15,
					size: roomSize,
					font: fonts.bold,
					color: BLACK
				})
			);
	}

	// The marks in frames along the bottom.
	let markLeft = x;
	for (const mark of label.marks) {
		const text = pdfText(mark, fonts.bold).toLocaleUpperCase();
		const width = fonts.bold.widthOfTextAtSize(text, 10) + (text.length - 1) * 10 * 0.12 + 12;
		page.drawRectangle({
			x: markLeft,
			y: top - HEIGHT + PAD - 4,
			width,
			height: 18,
			borderColor: BLACK,
			borderWidth: 1.5
		});
		drawCaps(page, text, {
			x: markLeft + 6,
			y: top - HEIGHT + PAD + 1.5,
			size: 10,
			font: fonts.bold,
			color: BLACK
		});
		markLeft += width + 6;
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
			PAGE.height - EDGE - Math.floor(at / COLUMNS) * HEIGHT
		);
	});
	// A copy backed by a plain ArrayBuffer, which a Response body accepts.
	return new Uint8Array(await pdf.save());
}
