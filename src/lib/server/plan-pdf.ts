import {
	clip,
	endPath,
	PDFDocument,
	popGraphicsState,
	pushGraphicsState,
	rectangle,
	rgb,
	type PDFFont,
	type PDFImage,
	type PDFPage
} from 'pdf-lib';
import { armAt, cornerParts, cornerPoints, isCornerSofa } from '#lib/corner-sofa.ts';
import { reach, roomAt, type Furniture, type Place, type Room } from '#lib/furniture.ts';
import { roomNamed, type MovingRoom } from '#lib/moving-day.ts';
import { m } from '#lib/paraglide/messages.js';
import { hasBack } from '#lib/plan-model.ts';
import {
	cornersOf,
	cornersOfBox,
	placeLabels,
	placeName,
	type Box,
	type FurnishingPrint,
	type Looks,
	type Numbered,
	type RoomList,
	type Shape,
	type Size,
	type Spot
} from '#lib/plan-print.ts';
import type { Language } from '#lib/supabase/database.types.ts';
import type { PrintPicture } from './plan-print.ts';
import {
	CONTENT,
	fileSlug,
	loadFonts,
	MARGIN,
	PAGE,
	pdfText,
	wrap,
	Writer
} from './summary-pdf.ts';
import { drawRoomLetter } from './box-papers.ts';

/**
 * The furniture plan for the day of the move (spec 7.21, 7.19) as an A4 PDF:
 * the drawing with a number on each piece, then a list per room to tick, on the
 * same sheet when it is short. All in black and white, as it is meant for a
 * printer. `signsPdf()` makes a page per room to put on its door.
 */

/** Black, so that a printer needs no other ink. */
const INK = rgb(0, 0, 0);
const WHITE = rgb(1, 1, 1);
const GREY = rgb(0.35, 0.35, 0.35);
/** The drawing's own margin: about what a home printer cannot reach. */
const EDGE = 26;
const HEAD = 66;
const FOOT = 20;

type Fonts = Awaited<ReturnType<typeof loadFonts>>;
type Context = { fonts: Fonts; language: Language; home: string; made: Date };
type Plan = FurnishingPrint['plans'][number];

async function start(title: string, { home, language }: Pick<Context, 'home' | 'language'>) {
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

/** Which drawing something is on, in the app's own words; nothing when only one is printed. */
const drawingName = ({ plans }: FurnishingPrint, plan: number, language: Language) =>
	plans.length > 1 ? m.floor_plan_title_n({ n: plans[plan].drawing }, { locale: language }) : null;

/** A line through points that are given with y down from the page's top. */
function outline(page: PDFPage, points: Spot[], look: { width: number; closed?: boolean }) {
	const path = points.map(({ x, y }, i) => `${i ? 'L' : 'M'}${x.toFixed(2)} ${y.toFixed(2)}`);
	page.drawSvgPath(path.join(' ') + (look.closed ? ' Z' : ''), {
		x: 0,
		y: page.getHeight(),
		borderColor: INK,
		borderWidth: look.width,
		...(look.closed ? { color: WHITE } : {})
	});
}

/** A piece's label: its number in a frame, and its name after or under it where it fits. */
type PieceLook = Size & {
	figure: number;
	frame: Size;
	name: { text: string; size: number; under: boolean } | null;
};

/** The number's and the name's sizes to try on a plan of the whole home, and first on a sign. */
const SIZES = [
	[14, 12],
	[12, 10],
	[10, 8]
] as const;
const SIGN_SIZES = [[22, 20], [18, 16], ...SIZES] as const;

function looksOf(
	number: number,
	name: string,
	fonts: Fonts,
	sizes: readonly (readonly [number, number])[]
): Looks<PieceLook> {
	const text = pdfText(name.replace(/\s+/g, ' ').trim(), fonts.body);
	const alone = (figure: number): PieceLook => {
		const frame = {
			width: Math.max(
				figure * 1.3,
				fonts.bold.widthOfTextAtSize(String(number), figure) + figure / 2
			),
			height: figure * 1.3
		};
		return { ...frame, figure, frame, name: null };
	};
	const named = (figure: number, size: number): PieceLook[] => {
		const { frame } = alone(figure);
		const wide = fonts.body.widthOfTextAtSize(text, size) + 2;
		return [
			{
				figure,
				frame,
				width: frame.width + 3 + wide,
				height: frame.height,
				name: { text, size, under: false }
			},
			{
				figure,
				frame,
				width: Math.max(frame.width, wide),
				height: frame.height + size * 1.25,
				name: { text, size, under: true }
			}
		];
	};
	return {
		within: [
			...(text ? sizes.flatMap(([figure, size]) => named(figure, size)) : []),
			...sizes.map(([figure]) => alone(figure))
		],
		beside: [alone(12), alone(10)]
	};
}

/** `look` with its middle at `at`, which is given with y down from the page's top. */
function drawLook(page: PDFPage, fonts: Fonts, number: number, look: PieceLook, at: Spot) {
	const { figure, frame, name } = look;
	const [left, top] = [at.x - look.width / 2, page.getHeight() - at.y + look.height / 2];
	const x = name?.under ? at.x - frame.width / 2 : left;
	page.drawRectangle({
		x,
		y: top - frame.height,
		...frame,
		color: WHITE,
		borderColor: INK,
		borderWidth: 0.6
	});
	const text = String(number);
	page.drawText(text, {
		x: x + (frame.width - fonts.bold.widthOfTextAtSize(text, figure)) / 2,
		y: top - frame.height / 2 - figure * 0.36,
		size: figure,
		font: fonts.bold,
		color: INK
	});
	if (!name) return;
	page.drawText(name.text, {
		x: name.under
			? at.x - fonts.body.widthOfTextAtSize(name.text, name.size) / 2
			: left + frame.width + 3,
		y: name.under ? top - frame.height - name.size : top - frame.height / 2 - name.size * 0.36,
		size: name.size,
		font: fonts.body,
		color: INK
	});
}

/** Which part of a drawing goes where on the page. */
type View = {
	/** As shares of the whole drawing. */
	part: Box;
	/** Its top left corner, with y down from the page's top. */
	at: Spot;
	/** Points per centimetre in the home. */
	scale: number;
	/** The paper that numbers may stand on. */
	area: Box;
	sizes?: typeof SIZES | typeof SIGN_SIZES;
};

/** How large a part of the drawing is in the home, in centimetres. */
const realSize = ({ x1, y1, x2, y2 }: Box, { drawingCm, ratio }: PrintPicture): Size => ({
	width: (x2 - x1) * drawingCm,
	height: ((y2 - y1) * drawingCm) / ratio
});

/** The L that a corner sofa is, on the page; its first two corners are its back. */
function bentCorners(
	{ piece, place }: { piece: Furniture; place: Place },
	{ x, y, turn }: Shape,
	scale: number,
	rooms: Room[],
	{ drawingCm, ratio }: PrintPicture
): Spot[] {
	const arm = armAt(piece, place, roomAt(place, rooms), drawingCm, ratio);
	const angle = (turn * Math.PI) / 180;
	return cornerPoints(piece, arm).map((corner) => {
		const [dx, dy] = [
			(corner.x - piece.width_cm / 2) * scale,
			(corner.y - piece.depth_cm / 2) * scale
		];
		return {
			x: x + dx * Math.cos(angle) - dy * Math.sin(angle),
			y: y + dx * Math.sin(angle) + dy * Math.cos(angle)
		};
	});
}

/** A part of the drawing with the pieces and the names of the rooms on it. */
function drawDrawing(
	page: PDFPage,
	fonts: Fonts,
	/** `around` are the rooms the pieces stand in, where their names are not to be drawn. */
	{ rooms, pieces, around = rooms }: Pick<Plan, 'rooms' | 'pieces'> & { around?: Room[] },
	picture: PrintPicture,
	image: PDFImage,
	{ part, at, scale, area, sizes = SIZES }: View
) {
	const { drawingCm, ratio } = picture;
	const onPage = ({ x, y }: Spot): Spot => ({
		x: at.x + (x - part.x1) * drawingCm * scale,
		y: at.y + ((y - part.y1) * drawingCm * scale) / ratio
	});
	const paper = (box: Box) => {
		const [from, to] = [onPage({ x: box.x1, y: box.y1 }), onPage({ x: box.x2, y: box.y2 })];
		return {
			x: from.x,
			y: page.getHeight() - to.y,
			width: to.x - from.x,
			height: to.y - from.y
		};
	};
	const shown = paper(part);
	page.pushOperators(
		pushGraphicsState(),
		rectangle(shown.x, shown.y, shown.width, shown.height),
		clip(),
		endPath()
	);
	page.drawImage(image, paper(picture.part));
	page.pushOperators(popGraphicsState());
	// A balcony that a member has put outside the landlord's picture is not drawn on it.
	for (const { x1, y1, x2, y2 } of around) {
		if (x1 >= 0 && y1 >= 0 && x2 <= 1 && y2 <= 1) continue;
		const corners = cornersOfBox({ x1, y1, x2, y2 }).map(onPage);
		outline(page, corners, { width: 0.8, closed: true });
	}

	const shapes = pieces.map(({ piece, place }): Shape => ({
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
		const corners = isCornerSofa(pieces[i].piece)
			? bentCorners(pieces[i], shape, scale, around, picture)
			: cornersOf(shape);
		outline(page, corners, { width: 1.3, closed: true });
		if (hasBack(pieces[i].piece.name)) outline(page, corners.slice(0, 2), { width: 3.5 });
	}

	const labels = placeLabels(
		shapes.map((shape, i) => {
			const { piece } = pieces[i];
			if (!isCornerSofa(piece)) return shape;
			// On the part along its back: the middle of the whole is in the open corner.
			const height = cornerParts(piece, 1).long.d * scale;
			const up = (shape.height - height) / 2;
			const angle = (shape.turn * Math.PI) / 180;
			return {
				...shape,
				height,
				x: shape.x + up * Math.sin(angle),
				y: shape.y - up * Math.cos(angle)
			};
		}),
		pieces.map(({ number, piece }) => looksOf(number, piece.name, fonts, sizes)),
		area
	);
	for (const label of labels) {
		if (!label.to) continue;
		outline(page, [label, label.to], { width: 0.8 });
		page.drawCircle({
			x: label.to.x,
			y: page.getHeight() - label.to.y,
			size: 1.8,
			color: INK
		});
	}
	labels.forEach((label, i) => drawLook(page, fonts, pieces[i].number, label.look, label));

	const taken: (Spot & Size)[] = labels.map(({ x, y, look }) => ({
		x,
		y,
		width: look.width,
		height: look.height
	}));
	for (const room of rooms) {
		const [a, b] = [onPage({ x: room.x1, y: room.y1 }), onPage({ x: room.x2, y: room.y2 })];
		// As large as the room allows, but always so that it can be read.
		let size = 12;
		const text = pdfText(room.name, fonts.bold);
		while (size > 7 && fonts.bold.widthOfTextAtSize(text, size) + 8 > b.x - a.x) size -= 0.5;
		const box = { width: fonts.bold.widthOfTextAtSize(text, size) + 4, height: size + 3 };
		const spot = placeName({ x1: a.x, y1: a.y, x2: b.x, y2: b.y }, box, shapes, taken);
		taken.push({ ...spot, ...box });
		page.drawRectangle({
			x: spot.x - box.width / 2,
			y: page.getHeight() - spot.y - box.height / 2,
			...box,
			color: WHITE
		});
		page.drawText(text, {
			x: spot.x - box.width / 2 + 2,
			y: page.getHeight() - spot.y - size * 0.35,
			size,
			font: fonts.bold,
			color: INK
		});
	}
}

/** Lines to fill in by hand. Never a door code, which the app is not to ask for. */
function drawBlanks(page: PDFPage, { fonts, language }: Context, x: number, y: number) {
	const locale = { locale: language };
	for (const [label, length] of [
		[m.print_floor({}, locale), 130],
		[m.print_phone({}, locale), 170]
	] as const) {
		page.drawText(label, { x, y, size: 10, font: fonts.body, color: INK });
		x += fonts.body.widthOfTextAtSize(label, 10) + 6;
		page.drawLine({
			start: { x, y: y - 2 },
			end: { x: x + length, y: y - 2 },
			thickness: 0.7,
			color: INK
		});
		x += length + 16;
	}
}

/** The list goes under the drawing when that leaves the drawing at least this large. */
const SHRUNK = 0.65;

/**
 * The drawing on a page of its own, lying down when that makes it larger, or
 * with `below` points free under it when it is not much smaller then. Returns
 * where that free space starts, or null when there is none.
 */
async function drawPlan(
	pdf: PDFDocument,
	context: Context,
	plan: Plan,
	picture: PrintPicture,
	{ title, below }: { title: string; below: number | null }
): Promise<{ page: PDFPage; y: number } | null> {
	const { fonts, language, home } = context;
	const locale = { locale: language };
	const { width: wide, height: high } = realSize(picture.part, picture);
	const fits = ({ width, height }: Size, free = 0) =>
		Math.min((width - 2 * EDGE) / wide, (height - 2 * EDGE - HEAD - FOOT - free) / high);
	const lying = { width: PAGE.height, height: PAGE.width };
	const alone = fits(lying) > fits(PAGE) ? lying : PAGE;
	const together = below !== null && fits(PAGE, below) >= fits(alone) * SHRUNK;
	const sheet = together ? PAGE : alone;
	const scale = together ? fits(PAGE, below) : fits(sheet);
	const page = pdf.addPage([sheet.width, sheet.height]);

	page.drawText(oneLine(`${title} – ${home}`, fonts.bold, 14, sheet.width - 2 * EDGE), {
		x: EDGE,
		y: sheet.height - EDGE - 12,
		size: 14,
		font: fonts.bold,
		color: INK
	});
	const note = together ? m.print_plan_note_below({}, locale) : m.print_plan_note({}, locale);
	page.drawText(oneLine(note, fonts.body, 9, sheet.width - 2 * EDGE), {
		x: EDGE,
		y: sheet.height - EDGE - 27,
		size: 9,
		font: fonts.body,
		color: INK
	});
	drawBlanks(page, context, EDGE, sheet.height - EDGE - 52);

	const at = { x: (sheet.width - wide * scale) / 2, y: EDGE + HEAD };
	const end = at.y + high * scale;
	drawDrawing(page, fonts, plan, picture, await pdf.embedJpg(picture.jpeg), {
		part: picture.part,
		at,
		scale,
		area: {
			x1: EDGE / 2,
			y1: EDGE + HEAD - 8,
			x2: sheet.width - EDGE / 2,
			y2: together ? end + 6 : sheet.height - EDGE - 8
		}
	});
	return together ? { page, y: sheet.height - end - 8 } : null;
}

const ROW = 21;
const TITLE = 32;
const AFTER = 6;
const COLUMN = { number: MARGIN + 24, name: MARGIN + 54, room: MARGIN + 230 };

type Section = {
	name: string;
	/** A line under the name. */
	note?: string;
	rows: { piece: Furniture; number: number | null }[];
};
const NOTE = 16;
const sectionHeight = ({ note, rows }: Section) =>
	TITLE + (note ? NOTE : 0) + rows.length * ROW + AFTER;

function drawRow(w: Writer, piece: Furniture, number: number | null, language: Language) {
	const base = w.y - 14;
	w.page.drawRectangle({
		x: MARGIN,
		y: base - 2,
		width: 12,
		height: 12,
		borderColor: INK,
		borderWidth: 1
	});
	const size = sizeText(piece);
	const right = PAGE.width - MARGIN;
	const width = w.fonts.body.widthOfTextAtSize(size, 11);
	w.page.drawText(size, { x: right - width, y: base, size: 11, font: w.fonts.body, color: INK });
	const from = number === null ? COLUMN.number : COLUMN.name;
	let to = right - width - 12;
	if (number === null) {
		// Where it is to stand, to write in by hand.
		const label = m.print_room({}, { locale: language });
		w.page.drawText(label, { x: COLUMN.room, y: base, size: 9, font: w.fonts.body, color: INK });
		w.page.drawLine({
			start: { x: COLUMN.room + w.fonts.body.widthOfTextAtSize(label, 9) + 5, y: base - 2 },
			end: { x: to, y: base - 2 },
			thickness: 0.7,
			color: INK
		});
		to = COLUMN.room - 10;
	} else
		w.page.drawText(String(number), {
			x: COLUMN.number,
			y: base,
			size: 12,
			font: w.fonts.bold,
			color: INK
		});
	w.page.drawText(oneLine(piece.name, w.fonts.body, 12, to - from), {
		x: from,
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

function drawSection(w: Writer, { name, note, rows }: Section, language: Language) {
	const title = (text: string) => {
		w.page.drawText(oneLine(text, w.fonts.bold, 14, CONTENT), {
			x: MARGIN,
			y: w.y - 24,
			size: 14,
			font: w.fonts.bold,
			color: INK
		});
		w.y -= TITLE;
	};
	// The heading stays with the first of what it names.
	w.room(TITLE + (note ? NOTE : 0) + ROW);
	title(name);
	if (note) {
		w.page.drawText(oneLine(note, w.fonts.body, 10, CONTENT), {
			x: MARGIN,
			y: w.y - 9,
			size: 10,
			font: w.fonts.body,
			color: INK
		});
		w.y -= NOTE;
	}
	for (const { piece, number } of rows) {
		const { page } = w;
		w.room(ROW);
		if (w.page !== page) title(m.print_continued({ name }, { locale: language }));
		drawRow(w, piece, number, language);
	}
	w.y -= AFTER;
}

/** A list per room, what stands outside them, and last what is not placed. */
function sectionsOf(print: FurnishingPrint, language: Language): Section[] {
	const locale = { locale: language };
	// Without rooms there is one list, which needs no name of its own.
	const single = print.plans.every(({ rooms }) => rooms.length === 0);
	const sections = print.rooms
		.filter(({ pieces }) => pieces.length > 0)
		.map(({ plan, room, pieces }): Section => {
			const name =
				room?.name ?? (single ? m.print_placed({}, locale) : m.print_outside({}, locale));
			const drawing = drawingName(print, plan, language);
			return { name: drawing ? `${name} · ${drawing}` : name, rows: pieces };
		});
	if (print.unplaced.length > 0)
		sections.push({
			name: m.print_unplaced({}, locale),
			note: m.print_unplaced_ask({}, locale),
			rows: print.unplaced.map((piece) => ({ piece, number: null }))
		});
	return sections;
}

/**
 * At the foot of every page: when it was made, so that an old copy can be told
 * from a new one, the home, and the page's number.
 */
function drawFeet(pdf: PDFDocument, { fonts, language, home, made }: Context) {
	const date = made.toLocaleString(language === 'sv' ? 'sv-SE' : 'en-GB', {
		timeZone: 'Europe/Stockholm',
		dateStyle: 'medium',
		timeStyle: 'short'
	});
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
				m.print_foot({ date, home }, { locale: language }),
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
	language: Language,
	made = new Date()
): Promise<Uint8Array<ArrayBuffer>> {
	const locale = { locale: language };
	const title = m.print_title({}, locale);
	const { pdf, fonts } = await start(title, { home, language });
	const context: Context = { fonts, language, home, made };
	const sections = sectionsOf(print, language);
	const note = m.print_list_note({}, locale);
	const noted = wrap(pdfText(note, fonts.body), fonts.body, 10, CONTENT).length * 14.5;
	// Down to where the writer would turn the page.
	const below =
		8 + noted + sections.reduce((sum, one) => sum + sectionHeight(one), 0) + MARGIN - EDGE + 8;

	let free: { page: PDFPage; y: number } | null = null;
	for (const [i, plan] of print.plans.entries()) {
		const drawing = drawingName(print, i, language);
		free = await drawPlan(pdf, context, plan, pictures[i], {
			title: drawing ? `${title}, ${drawing}` : title,
			below: print.plans.length === 1 ? below : null
		});
	}

	const w = new Writer(pdf, fonts, free ?? undefined);
	if (!free) {
		w.page.drawText(oneLine(m.print_list_title({ home }, locale), fonts.bold, 18, CONTENT), {
			x: MARGIN,
			y: w.y - 16,
			size: 18,
			font: fonts.bold,
			color: INK
		});
		w.y -= 26;
	}
	w.paragraph(note, { size: 10 });
	if (!free) {
		drawBlanks(w.page, context, MARGIN, w.y - 20);
		w.y -= 26;
	}
	for (const section of sections) drawSection(w, section, language);
	drawFeet(pdf, context);
	// A copy backed by a plain ArrayBuffer, which a Response body accepts.
	return new Uint8Array(await pdf.save());
}

/** Above the foot of a door sign. */
const SIGN_END = 44;
/** A room's drawing smaller than this helps no one. */
const SIGN_DRAWING = 200;

/**
 * A page per room with its name in large letters, what goes in it and, when the
 * drawings could be had, where in the room it stands.
 */
export async function signsPdf(
	{ home, print }: { home: string; print: FurnishingPrint },
	pictures: PrintPicture[] | null,
	language: Language,
	made = new Date(),
	/** The rooms that moving boxes go to: the same letter and tape stand on their labels. */
	boxRooms: readonly MovingRoom[] = []
): Promise<Uint8Array<ArrayBuffer>> {
	const locale = { locale: language };
	const { pdf, fonts } = await start(m.print_signs_title({}, locale), { home, language });
	const images = new Map<number, PDFImage>();
	for (const { plan, room, pieces } of print.rooms) {
		if (!room) continue;
		const drawing = drawingName(print, plan, language);
		const boxRoom = roomNamed(boxRooms, room.name);
		let page = pdf.addPage([PAGE.width, PAGE.height]);
		let y = drawSignName(
			page,
			fonts,
			room.name,
			drawing,
			boxRoom ? drawRoomLetter(page, fonts, boxRoom, language) : undefined
		);
		if (pieces.length === 0) {
			page.drawText(pdfText(m.print_sign_empty({}, locale), fonts.body), {
				x: MARGIN,
				y: y - 34,
				size: 24,
				font: fonts.body,
				color: INK
			});
			continue;
		}
		const picture = pictures?.[plan];
		// As large as there is space for, but never too small to read from a step away.
		const space = (y - SIGN_END) * (picture ? 0.4 : 1);
		const row = Math.min(40, Math.max(20, space / pieces.length));
		for (const one of pieces) {
			if (y - row < SIGN_END) {
				page = pdf.addPage([PAGE.width, PAGE.height]);
				y = drawSignName(page, fonts, m.print_continued({ name: room.name }, locale), drawing);
			}
			drawSignRow(page, fonts, one, (y -= row), row * 0.62);
		}
		const box = { width: CONTENT, height: y - 24 - SIGN_END };
		if (!picture || box.height < SIGN_DRAWING) continue;
		const image = images.get(plan) ?? (await pdf.embedJpg(picture.jpeg));
		images.set(plan, image);
		drawRoom(page, fonts, { room, pieces }, picture, image, {
			...box,
			x: MARGIN,
			y: PAGE.height - y + 24
		});
	}
	drawFeet(pdf, { fonts, language, home, made });
	return new Uint8Array(await pdf.save());
}

/** So much of what is around a room is seen, in centimetres, for its doors and walls. */
const AROUND_CM = 35;

/** The room's own part of the drawing, as large as `box` allows. */
function drawRoom(
	page: PDFPage,
	fonts: Fonts,
	{ room, pieces }: { room: NonNullable<RoomList['room']>; pieces: Numbered[] },
	picture: PrintPicture,
	image: PDFImage,
	box: Spot & Size
) {
	const { drawingCm, ratio } = picture;
	const standing = pieces.map(({ piece, place }): Box => {
		const half = reach(piece, place.turn, drawingCm, ratio);
		return {
			x1: place.x - half.x,
			y1: place.y - half.y,
			x2: place.x + half.x,
			y2: place.y + half.y
		};
	});
	const all: Box[] = [room, ...standing];
	const [x, y] = [AROUND_CM / drawingCm, (AROUND_CM * ratio) / drawingCm];
	const part: Box = {
		x1: Math.min(...all.map(({ x1 }) => x1)) - x,
		y1: Math.min(...all.map(({ y1 }) => y1)) - y,
		x2: Math.max(...all.map(({ x2 }) => x2)) + x,
		y2: Math.max(...all.map(({ y2 }) => y2)) + y
	};
	const real = realSize(part, picture);
	const scale = Math.min(box.width / real.width, box.height / real.height);
	const at = { x: box.x + (box.width - real.width * scale) / 2, y: box.y };
	drawDrawing(page, fonts, { rooms: [], pieces, around: [room] }, picture, image, {
		part,
		at,
		scale,
		sizes: SIGN_SIZES,
		area: {
			x1: at.x,
			y1: at.y,
			x2: at.x + real.width * scale,
			y2: at.y + real.height * scale
		}
	});
}

/**
 * The name as large as the page is wide, on two lines when it is long, and which
 * drawing the room is on. Returns where it ends.
 */
function drawSignName(
	page: PDFPage,
	fonts: Fonts,
	name: string,
	drawing: string | null,
	top = PAGE.height - MARGIN
): number {
	const font = fonts.bold;
	const text = pdfText(name, font);
	let size = 96;
	const longest = () =>
		Math.max(...text.split(' ').map((word) => font.widthOfTextAtSize(word, size)));
	while (size > 24 && (longest() > CONTENT || wrap(text, font, size, CONTENT).length > 2))
		size -= 2;
	let y = top;
	for (const line of wrap(text, font, size, CONTENT)) {
		y -= size;
		page.drawText(line, { x: MARGIN, y, size, font, color: INK });
		y -= size * 0.12;
	}
	if (drawing) {
		y -= 26;
		page.drawText(drawing, { x: MARGIN, y, size: 22, font: fonts.body, color: INK });
	}
	y -= 18;
	page.drawLine({
		start: { x: MARGIN, y },
		end: { x: MARGIN + CONTENT, y },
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
	const small = Math.max(12, size * 0.75);
	const wide = fonts.body.widthOfTextAtSize(text, small);
	const name = MARGIN + size * 2.1;
	page.drawText(String(number), { x: MARGIN, y, size, font: fonts.bold, color: INK });
	page.drawText(oneLine(piece.name, fonts.body, size, right - wide - 12 - name), {
		x: name,
		y,
		size,
		font: fonts.body,
		color: INK
	});
	page.drawText(text, { x: right - wide, y, size: small, font: fonts.body, color: INK });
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
