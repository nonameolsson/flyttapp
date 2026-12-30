import { deflateSync } from 'node:zlib';
import { USER_AGENT } from './sources/types.ts';

/**
 * A floor plan as a picture, also when the ad has it as a PDF (spec 7.2, 7.21).
 * The page and the AI both get it from here, so a place on the drawing is the
 * same share of it to both.
 */

const FETCH_TIMEOUT_MS = 10_000;
const MAX_FILE_BYTES = 20_000_000;
/** A PDF's longest side as a picture: sharp when enlarged, and about what the AI sees. */
const LONG_SIDE_PX = 2400;
/** Vercel refuses a response of more than 4.5 MB. */
export const MAX_PICTURE_BYTES = 4_000_000;

/** The file as the source has it, or null. */
async function fetchFile(url: string, fetcher: typeof fetch): Promise<Uint8Array | null> {
	try {
		const response = await fetcher(url, {
			headers: { 'user-agent': USER_AGENT },
			signal: AbortSignal.timeout(FETCH_TIMEOUT_MS)
		});
		if (!response.ok || Number(response.headers.get('content-length')) > MAX_FILE_BYTES)
			return null;
		const bytes = new Uint8Array(await response.arrayBuffer());
		return bytes.byteLength > MAX_FILE_BYTES ? null : bytes;
	} catch {
		return null;
	}
}

/** A floor plan as a picture, whatever the source has; null when there is none to be had. */
export async function planPicture(
	url: string,
	fetcher: typeof fetch = fetch
): Promise<Uint8Array | null> {
	const file = await fetchFile(url, fetcher);
	if (!file) return null;
	// Some PDFs have a few bytes before their name.
	if (!Buffer.from(file.subarray(0, 1024)).includes('%PDF-')) return file;
	try {
		return await pdfPicture(file);
	} catch (err) {
		console.error('Drawing a PDF floor plan failed', err);
		return null;
	}
}

// PDFium is 5 MB, so it is loaded with the first PDF and then kept.
let pdfium: ReturnType<typeof loadPdfium> | undefined;
async function loadPdfium() {
	const { PDFiumLibrary } = await import('@hyzyla/pdfium');
	return PDFiumLibrary.init();
}

/** The first page of a PDF as a PNG. Each of the 52 plans tried had only one. */
export async function pdfPicture(file: Uint8Array): Promise<Uint8Array> {
	pdfium ??= loadPdfium();
	try {
		const document = await (await pdfium).loadDocument(file);
		try {
			const page = document.getPage(0);
			const { originalWidth, originalHeight } = page.getOriginalSize();
			// A scanned page can be too heavy at full size.
			for (let side = LONG_SIDE_PX; ; side /= 2) {
				const { width, height, data } = await page.render({
					scale: side / Math.max(originalWidth, originalHeight),
					render: 'bitmap'
				});
				const picture = png(width, height, data);
				if (picture.byteLength <= MAX_PICTURE_BYTES) return picture;
			}
		} finally {
			document.destroy();
		}
	} catch (err) {
		// A crash inside PDFium would break every later PDF too.
		pdfium = undefined;
		throw err;
	}
}

/** CRC-32, which every part of a PNG ends with. */
const CRC = Array.from({ length: 256 }, (_, n) => {
	for (let bit = 0; bit < 8; bit++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
	return n;
});

function chunk(type: string, data: Uint8Array): Buffer {
	const part = Buffer.alloc(data.length + 12);
	part.writeUInt32BE(data.length, 0);
	part.write(type, 4, 'latin1');
	part.set(data, 8);
	let crc = -1;
	for (const byte of part.subarray(4, -4)) crc = CRC[(crc ^ byte) & 0xff] ^ (crc >>> 8);
	part.writeUInt32BE(~crc >>> 0, data.length + 8);
	return part;
}

/** RGBA pixels as a PNG without the alpha: a page is drawn on white. */
export function png(width: number, height: number, pixels: Uint8Array): Uint8Array {
	const header = Buffer.alloc(13);
	header.writeUInt32BE(width, 0);
	header.writeUInt32BE(height, 4);
	// 8 bits per colour, RGB.
	header.set([8, 2], 8);
	const line = width * 3 + 1;
	const lines = Buffer.alloc(line * height);
	const above = width * 4;
	for (let y = 0, from = 0, to = 0; y < height; y++) {
		// Each value as its difference from the one above ("Up"), which packs drawings best.
		lines[to++] = 2;
		for (let x = 0; x < width; x++, from += 4) {
			for (let colour = from; colour < from + 3; colour++)
				lines[to++] = pixels[colour] - (y > 0 ? pixels[colour - above] : 0);
		}
	}
	return Buffer.concat([
		Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
		chunk('IHDR', header),
		chunk('IDAT', deflateSync(lines)),
		chunk('IEND', Buffer.alloc(0))
	]);
}
