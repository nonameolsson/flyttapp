import { PDFDocument, type PDFImage } from 'pdf-lib';
import type { ReportDoc, ReportPhoto, ReportSection } from '#lib/inspection-report.ts';
import { m } from '#lib/paraglide/messages.js';
import {
	banner,
	CONTENT,
	fileSlug,
	loadFonts,
	MARGIN,
	PAGE,
	pdfText,
	RED,
	SLATE,
	wrap,
	Writer
} from './summary-pdf.ts';

/**
 * The move-in inspection (issue #224, spec 7.19) as an A4 PDF, in the look of
 * the landlord summary. Two photos to a row, each with its number and the time
 * it was taken; every page says that it is the tenants' own record.
 */

const GAP = 14;
const CELL = (CONTENT - GAP) / 2;
const PHOTO_HEIGHT = 230;
const CAPTION = 18;

type Placed = { image: PDFImage; caption: string; width: number; height: number };

function rowsOf(photos: ReportPhoto[], images: Map<string, PDFImage>): Placed[][] {
	const placed = photos.flatMap(({ id, caption }): Placed[] => {
		const image = images.get(id);
		if (!image) return [];
		const scale = Math.min(CELL / image.width, PHOTO_HEIGHT / image.height);
		return [{ image, caption, width: image.width * scale, height: image.height * scale }];
	});
	return Array.from({ length: Math.ceil(placed.length / 2) }, (_, i) =>
		placed.slice(i * 2, i * 2 + 2)
	);
}

const rowHeight = (row: Placed[]) => Math.max(...row.map((photo) => photo.height)) + CAPTION;

function drawPhotos(w: Writer, rows: Placed[][]) {
	for (const row of rows) {
		const height = rowHeight(row);
		w.room(height);
		row.forEach((photo, i) => {
			const x = MARGIN + i * (CELL + GAP);
			w.page.drawImage(photo.image, {
				x,
				y: w.y - photo.height,
				width: photo.width,
				height: photo.height
			});
			w.page.drawText(wrap(pdfText(photo.caption, w.fonts.body), w.fonts.body, 8, CELL)[0], {
				x,
				y: w.y - height + CAPTION - 11,
				size: 8,
				font: w.fonts.body,
				color: SLATE
			});
		});
		w.y -= height + 6;
	}
}

function drawSection(w: Writer, section: ReportSection, images: Map<string, PDFImage>) {
	const rows = rowsOf(section.photos, images);
	// The heading stays with the start of what it names.
	w.room(56 + (rows.length ? rowHeight(rows[0]) : 16));
	w.heading(section.heading);
	if (section.status)
		w.paragraph(section.status, { size: 9.5, color: section.faulty ? RED : SLATE });
	if (section.text) w.paragraph(section.text);
	if (rows.length) {
		w.y -= 4;
		drawPhotos(w, rows);
	}
	w.y -= 4;
}

/** A heading above a group of sections, larger than theirs. */
function drawGroup(w: Writer, heading: string) {
	w.room(120);
	w.y -= 10;
	w.page.drawText(pdfText(heading, w.fonts.bold), {
		x: MARGIN,
		y: w.y - 16,
		size: 16,
		font: w.fonts.bold
	});
	w.y -= 24;
}

/**
 * `files` holds the JPEG of each photo by its id; `small` when they are the
 * small ones, which the report then says.
 */
export async function inspectionPdf(
	doc: ReportDoc,
	files: ReadonlyMap<string, Uint8Array>,
	{ small = false }: { small?: boolean } = {}
): Promise<Uint8Array<ArrayBuffer>> {
	const pdf = await PDFDocument.create();
	pdf.setTitle(`${doc.title} – ${doc.home}`);
	pdf.setLanguage(doc.locale === 'sv' ? 'sv-SE' : 'en-GB');
	pdf.setProducer('Flyttapp');
	pdf.setCreator('Flyttapp');

	const images = new Map<string, PDFImage>();
	for (const [id, bytes] of files) images.set(id, await pdf.embedJpg(bytes));

	const w = new Writer(pdf, await loadFonts(pdf));
	banner(w, {
		title: doc.title,
		lines: [doc.home, doc.tenants].filter((line): line is string => Boolean(line)),
		stamp: doc.made
	});

	w.facts(doc.facts);
	w.paragraph(doc.ownRecord, { size: 9.5, color: SLATE });
	if (small) w.paragraph(doc.smallPhotos, { size: 9.5, color: SLATE });
	w.y -= 6;

	if (doc.meters.length > 0) {
		w.heading(doc.metersHeading);
		w.rows(doc.meters);
		w.y -= 4;
	}

	if (doc.rooms.length > 0) {
		drawGroup(w, doc.roomsHeading);
		for (const room of doc.rooms) drawSection(w, room, images);
	}
	if (doc.faults.length > 0) {
		drawGroup(w, doc.faultsHeading);
		for (const fault of doc.faults) drawSection(w, fault, images);
	}
	const other = rowsOf(doc.other, images);
	if (other.length > 0) {
		w.room(56 + rowHeight(other[0]));
		w.heading(doc.otherHeading);
		drawPhotos(w, other);
	}

	const pages = pdf.getPages();
	pages.forEach((page, i) => {
		const options = { size: 7.5, font: w.fonts.body, color: SLATE, y: 30 };
		page.drawText(pdfText(doc.pageNote, w.fonts.body), { ...options, x: MARGIN });
		const count = pdfText(
			m.inspection_pdf_page({ page: i + 1, pages: pages.length }, { locale: doc.locale }),
			w.fonts.body
		);
		page.drawText(count, {
			...options,
			x: PAGE.width - MARGIN - w.fonts.body.widthOfTextAtSize(count, options.size)
		});
	});

	// A copy backed by a plain ArrayBuffer, which a Response body accepts.
	return new Uint8Array(await pdf.save());
}

/** The file's name, with the home's address. Plain ASCII, for the header. */
export function reportFileName(doc: Pick<ReportDoc, 'locale' | 'home'>): string {
	const stem = doc.locale === 'sv' ? 'besiktning' : 'inspection';
	const place = fileSlug(doc.home);
	return place ? `${stem}-${place}.pdf` : `${stem}.pdf`;
}
