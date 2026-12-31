import {
	PDFDocument,
	StandardFonts,
	rgb,
	type PDFFont,
	type PDFImage,
	type PDFPage
} from 'pdf-lib';
import type { SummaryDoc, SummaryRow } from '#lib/finance/summary.ts';

/**
 * The landlord summary (spec 7.5) as an A4 PDF in the ticket-wallet look:
 * navy band, jet-red rule, keyline fact boxes and figures typed in carbon
 * Courier. Uses the PDF standard fonts, so no font files are bundled; they
 * cover Swedish and other Western European letters.
 */

const NAVY = rgb(0x14 / 255, 0x29 / 255, 0x5a / 255);
const NAVY_MUTED = rgb(0xb4 / 255, 0xc0 / 255, 0xdc / 255);
export const RED = rgb(0xc6 / 255, 0x2a / 255, 0x26 / 255);
export const INK = rgb(0x14 / 255, 0x1c / 255, 0x2b / 255);
export const SLATE = rgb(0x4a / 255, 0x56 / 255, 0x70 / 255);
const RULE = rgb(0xc3 / 255, 0xc9 / 255, 0xd4 / 255);
const CARBON = rgb(0x4b / 255, 0x2a / 255, 0x7a / 255);
const WHITE = rgb(1, 1, 1);

export const PAGE = { width: 595.28, height: 841.89 };
export const MARGIN = 48;
export const CONTENT = PAGE.width - 2 * MARGIN;

type Fonts = { body: PDFFont; bold: PDFFont; carbon: PDFFont };

/** Letters without a mark that can be taken off, by the nearest one the fonts have. */
const NEAREST: Record<string, string> = {
	Ł: 'L',
	ł: 'l',
	ı: 'i',
	đ: 'd',
	Đ: 'D',
	ħ: 'h',
	Ħ: 'H',
	ŧ: 't',
	Ŧ: 'T'
};

/** An emoji and what joins or colours it. */
const EMOJI =
	/ *(?:\p{Extended_Pictographic}|\p{Regional_Indicator}|\p{Emoji_Modifier}|\ufe0f|\u200d|\u20e3)+/gu;

/**
 * Text the standard fonts can draw: odd spaces become plain ones, emoji are left
 * out, a letter with a mark the fonts lack loses it ("ż" becomes "z"), and what
 * has no Latin letter near it becomes '?'.
 */
export function pdfText(value: string, font: PDFFont): string {
	const known = new Set(font.getCharacterSet());
	const has = (char: string) => char === '\n' || known.has(char.codePointAt(0)!);
	const plain = value
		.normalize('NFC')
		.replace(/[\u00a0\u2007\u2009\u202f]/g, ' ')
		.replace(/\r\n?/g, '\n')
		.replace(EMOJI, (found) => ([...found].every(has) ? found : ''));
	return [...plain]
		.map((char) => {
			if (has(char)) return char;
			const near = NEAREST[char] ?? char.normalize('NFD')[0];
			return has(near) ? near : '?';
		})
		.join('');
}

/** Breaks text into lines that fit the width; keeps the writer's own line breaks. */
export function wrap(value: string, font: PDFFont, size: number, width: number): string[] {
	const lines: string[] = [];
	for (const paragraph of value.split('\n')) {
		let line = '';
		for (const word of paragraph.split(/ +/)) {
			const candidate = line ? `${line} ${word}` : word;
			if (font.widthOfTextAtSize(candidate, size) <= width) {
				line = candidate;
				continue;
			}
			if (line) lines.push(line);
			// A single word wider than the line is cut where it must be.
			let rest = word;
			while (font.widthOfTextAtSize(rest, size) > width && rest.length > 1) {
				let cut = rest.length - 1;
				while (cut > 1 && font.widthOfTextAtSize(rest.slice(0, cut), size) > width) cut--;
				lines.push(rest.slice(0, cut));
				rest = rest.slice(cut);
			}
			line = rest;
		}
		lines.push(line);
	}
	return lines;
}

/** Tracked capitals, like the labels in the app. */
export function drawCaps(
	page: PDFPage,
	text: string,
	opts: { x: number; y: number; size: number; font: PDFFont; color: ReturnType<typeof rgb> }
) {
	const tracking = opts.size * 0.12;
	let x = opts.x;
	for (const char of text.toLocaleUpperCase()) {
		page.drawText(char, { ...opts, x });
		x += opts.font.widthOfTextAtSize(char, opts.size) + tracking;
	}
}

export function capsWidth(text: string, font: PDFFont, size: number): number {
	const upper = text.toLocaleUpperCase();
	return font.widthOfTextAtSize(upper, size) + Math.max(0, upper.length - 1) * size * 0.12;
}

/** Lines of tracked capitals that fit the width, broken between words where it can. */
function wrapCaps(value: string, font: PDFFont, size: number, width: number): string[] {
	const lines: string[] = [];
	let line = '';
	for (const word of value.split(/\s+/).filter(Boolean)) {
		const candidate = line ? `${line} ${word}` : word;
		if (capsWidth(candidate, font, size) <= width) {
			line = candidate;
			continue;
		}
		if (line) lines.push(line);
		line = '';
		for (const char of word) {
			if (line && capsWidth(line + char, font, size) > width) {
				lines.push(line);
				line = '';
			}
			line += char;
		}
	}
	if (line) lines.push(line);
	return lines;
}

export class Writer {
	page!: PDFPage;
	y = 0;

	constructor(
		private pdf: PDFDocument,
		readonly fonts: Fonts,
		/** A page to go on writing on, from `y` and down. */
		on?: { page: PDFPage; y: number }
	) {
		if (!on) this.newPage();
		else [this.page, this.y] = [on.page, on.y];
	}

	newPage() {
		this.page = this.pdf.addPage([PAGE.width, PAGE.height]);
		this.y = PAGE.height - MARGIN;
	}

	/** Starts a new page when fewer than `height` points are left. */
	room(height: number) {
		if (this.y - height < MARGIN + 24) this.newPage();
	}

	paragraph(
		value: string,
		opts: { size?: number; color?: ReturnType<typeof rgb>; width?: number } = {}
	) {
		const size = opts.size ?? 10.5;
		const lineHeight = size * 1.45;
		const lines = wrap(
			pdfText(value, this.fonts.body),
			this.fonts.body,
			size,
			opts.width ?? CONTENT
		);
		for (const line of lines) {
			this.room(lineHeight);
			this.page.drawText(line, {
				x: MARGIN,
				y: this.y - size,
				size,
				font: this.fonts.body,
				color: opts.color ?? INK
			});
			this.y -= lineHeight;
		}
	}

	heading(value: string) {
		const lines = wrapCaps(pdfText(value, this.fonts.bold), this.fonts.bold, 12, CONTENT);
		this.room(24 + lines.length * 16);
		this.y -= 8;
		lines.forEach((line, i) => {
			drawCaps(this.page, line, {
				x: MARGIN,
				y: this.y - 12 - i * 16,
				size: 12,
				font: this.fonts.bold,
				color: INK
			});
		});
		this.y -= 20 + (lines.length - 1) * 16;
		this.page.drawLine({
			start: { x: MARGIN, y: this.y },
			end: { x: MARGIN + CONTENT, y: this.y },
			thickness: 1.5,
			color: NAVY,
			dashArray: [4, 3]
		});
		this.y -= 10;
	}

	/** Ruled fact boxes in one row (wraps to more rows when there are many). */
	facts(rows: SummaryRow[]) {
		if (rows.length === 0) return;
		const perRow = Math.min(rows.length, 4);
		const boxWidth = CONTENT / perRow;
		const boxHeight = 44;
		for (let start = 0; start < rows.length; start += perRow) {
			this.room(boxHeight + 8);
			const top = this.y;
			const slice = rows.slice(start, start + perRow);
			this.page.drawRectangle({
				x: MARGIN,
				y: top - boxHeight,
				width: boxWidth * slice.length,
				height: boxHeight,
				borderColor: NAVY,
				borderWidth: 1
			});
			slice.forEach((row, i) => {
				const x = MARGIN + i * boxWidth;
				if (i > 0) {
					this.page.drawLine({
						start: { x, y: top },
						end: { x, y: top - boxHeight },
						thickness: 1,
						color: NAVY
					});
				}
				drawCaps(this.page, pdfText(row.label, this.fonts.bold), {
					x: x + 7,
					y: top - 14,
					size: 7,
					font: this.fonts.bold,
					color: SLATE
				});
				let size = 13;
				const value = pdfText(row.value, this.fonts.carbon);
				while (size > 8 && this.fonts.carbon.widthOfTextAtSize(value, size) > boxWidth - 14) size--;
				this.page.drawText(value, {
					x: x + 7,
					y: top - 34,
					size,
					font: this.fonts.carbon,
					color: CARBON
				});
			});
			this.y = top - boxHeight - 8;
		}
	}

	/** Label and value rows, the label in caps on the left. */
	rows(rows: SummaryRow[], width = CONTENT) {
		const labelWidth = 130;
		const valueWidth = width - labelWidth;
		for (const row of rows) {
			const font = row.figure ? this.fonts.carbon : this.fonts.body;
			const size = row.figure ? 11 : 10.5;
			const lines = wrap(pdfText(row.value, font), font, size, valueWidth);
			const height = Math.max(1, lines.length) * size * 1.4 + 6;
			this.room(height);
			drawCaps(this.page, pdfText(row.label, this.fonts.bold), {
				x: MARGIN,
				y: this.y - 10,
				size: 7.5,
				font: this.fonts.bold,
				color: SLATE
			});
			lines.forEach((line, i) => {
				this.page.drawText(line, {
					x: MARGIN + labelWidth,
					y: this.y - size - i * size * 1.4,
					size,
					font,
					color: row.figure ? CARBON : INK
				});
			});
			this.y -= height;
			this.page.drawLine({
				start: { x: MARGIN, y: this.y + 3 },
				end: { x: MARGIN + width, y: this.y + 3 },
				thickness: 0.5,
				color: RULE
			});
		}
	}
}

/** The navy band with the title, then the jet-red rule; the writer goes on below it. */
export function banner(
	w: Writer,
	{ title, lines, stamp }: { title: string; lines: string[]; stamp: string }
) {
	const { fonts } = w;
	const under = lines.flatMap((line) => wrap(pdfText(line, fonts.body), fonts.body, 11, CONTENT));
	// A long title would reach under the stamp at the top right.
	const stampText = pdfText(stamp, fonts.bold);
	const bandHeight = 54 + under.length * 16;
	w.page.drawRectangle({
		x: 0,
		y: PAGE.height - bandHeight,
		width: PAGE.width,
		height: bandHeight,
		color: NAVY
	});
	w.page.drawRectangle({
		x: 0,
		y: PAGE.height - bandHeight - 4,
		width: PAGE.width,
		height: 4,
		color: RED
	});
	drawCaps(w.page, pdfText(title, fonts.bold), {
		x: MARGIN,
		y: PAGE.height - 34,
		size: 18,
		font: fonts.bold,
		color: WHITE
	});
	under.forEach((line, i) => {
		w.page.drawText(line, {
			x: MARGIN,
			y: PAGE.height - 56 - i * 16,
			size: 11,
			font: fonts.body,
			color: NAVY_MUTED
		});
	});
	const stampWidth = capsWidth(stampText, fonts.bold, 7.5);
	drawCaps(w.page, stampText, {
		x: PAGE.width - MARGIN - stampWidth,
		y: PAGE.height - (capsWidth(title, fonts.bold, 18) + stampWidth + 12 > CONTENT ? 14 : 30),
		size: 7.5,
		font: fonts.bold,
		color: NAVY_MUTED
	});
	w.y = PAGE.height - bandHeight - 4 - 24;
}

export async function loadFonts(pdf: PDFDocument): Promise<Fonts> {
	return {
		body: await pdf.embedFont(StandardFonts.Helvetica),
		bold: await pdf.embedFont(StandardFonts.HelveticaBold),
		carbon: await pdf.embedFont(StandardFonts.CourierBold)
	};
}

/** The largest a member's photo is drawn, in points. */
const PHOTO = { width: 96, height: 120 };

/** One photo of both members, which is often wider than it is high. */
const PHOTO_OF_BOTH = { width: 200, height: 150 };

/** Null when the file cannot be read: the summary is worth more than its photo. */
async function embedPhoto(pdf: PDFDocument, src: string): Promise<PDFImage | null> {
	try {
		return await pdf.embedJpg(src);
	} catch (cause) {
		console.error('A photo in the summary could not be read', cause);
		return null;
	}
}

export async function summaryPdf(
	doc: SummaryDoc,
	generated: string
): Promise<Uint8Array<ArrayBuffer>> {
	const pdf = await PDFDocument.create();
	pdf.setTitle(doc.household ? `${doc.title} – ${doc.household}` : doc.title);
	pdf.setLanguage(doc.locale === 'sv' ? 'sv-SE' : 'en-GB');
	pdf.setProducer('Flyttapp');
	pdf.setCreator('Flyttapp');

	const w = new Writer(pdf, await loadFonts(pdf));

	// The household's name and the listing the summary is for each take a line
	// under the title.
	banner(w, {
		title: doc.title,
		lines: [doc.household, doc.subtitle].filter((line): line is string => Boolean(line)),
		stamp: generated
	});

	if (doc.facts.length > 0) {
		w.facts(doc.facts);
		if (doc.ratioNote) w.paragraph(doc.ratioNote, { size: 9.5, color: SLATE });
		w.y -= 6;
	}

	if (doc.intro) {
		w.heading(doc.introHeading);
		w.paragraph(doc.intro);
		w.y -= 4;
	}

	const both = doc.photo && (await embedPhoto(pdf, doc.photo.src));
	if (both) {
		const size = both.scaleToFit(PHOTO_OF_BOTH.width, PHOTO_OF_BOTH.height);
		w.room(size.height + 36);
		w.y -= 6;
		w.page.drawImage(both, { x: MARGIN, y: w.y - size.height, ...size });
		w.y -= size.height + 5;
		if (doc.photo?.caption) w.paragraph(doc.photo.caption, { size: 9.5, color: SLATE });
		w.y -= 4;
	}

	for (const member of doc.members) {
		const photo = member.photo && (await embedPhoto(pdf, member.photo.src));
		if (!photo) {
			w.heading(member.name);
			w.rows(member.rows);
			w.y -= 4;
			continue;
		}
		// The photo at the right, the rows beside it, on the same page as the name.
		const size = photo.scaleToFit(PHOTO.width, PHOTO.height);
		w.room(size.height + 60);
		w.heading(member.name);
		const { page, y } = w;
		page.drawImage(photo, {
			x: MARGIN + CONTENT - size.width,
			y: y - size.height,
			...size
		});
		// The same width whatever the photo's shape, so that the members' rows end together.
		w.rows(member.rows, CONTENT - PHOTO.width - 16);
		if (w.page === page) w.y = Math.min(w.y, y - size.height - 6);
		w.y -= 4;
	}

	if (doc.documents) {
		w.heading(doc.documents.heading);
		w.paragraph(doc.documents.lede, { size: 9.5, color: SLATE });
		w.y -= 2;
		for (const line of doc.documents.lines) w.paragraph(`–  ${line}`);
		w.y -= 4;
	}

	w.room(40);
	w.y -= 12;
	w.paragraph(doc.footer, { size: 8.5, color: SLATE });

	// A copy backed by a plain ArrayBuffer, which a Response body accepts.
	return new Uint8Array(await pdf.save());
}

/** A name as part of a file name: plain ASCII, without what trips up mail clients. */
export function fileSlug(value: string): string {
	return value
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.slice(0, 60)
		.replace(/^-|-$/g, '');
}

/**
 * The file's name: with the home's address when it is made for one, so that
 * several in a downloads folder can be told apart. Plain ASCII, for the header.
 */
export function summaryFileName(doc: SummaryDoc, home: string | null = null): string {
	const place = fileSlug(home ?? '');
	if (!place) return doc.locale === 'sv' ? 'underlag-hyresvard.pdf' : 'tenant-summary.pdf';
	return `${doc.locale === 'sv' ? 'underlag' : 'tenant-summary'}-${place}.pdf`;
}
