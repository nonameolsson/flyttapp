// When a photo was taken, read from the camera's own file before the browser redraws it,
// which leaves it out (issue #436). Pure, so it is tested.

/** What the camera writes is at the start of the file. */
const HEAD_BYTES = 128 * 1024;
const TAKEN = 0x9003;
const OFFSET = 0x9011;
const EXIF_IFD = 0x8769;
const ASCII = 2;

/** "2027:01:16 14:03:22" as the clock on the phone was, with its offset when the camera says it. */
function toTime(text: string, offset: string | undefined): number | null {
	const [, year, month, day, hour, minute, second] =
		/^(\d{4}):(\d\d):(\d\d) (\d\d):(\d\d):(\d\d)/.exec(text) ?? [];
	if (!year) return null;
	const zone = offset && /^[+-]\d\d:\d\d/.exec(offset)?.[0];
	// Without one, as the clock is where the photo is sent from.
	const time = Date.parse(`${year}-${month}-${day}T${hour}:${minute}:${second}${zone ?? ''}`);
	return Number.isNaN(time) ? null : time;
}

/** The text fields of a directory in the camera's notes, and where the next one is. */
function readDirectory(view: DataView, start: number, at: number, little: boolean) {
	const texts = new Map<number, string>();
	let exif: number | null = null;
	const count = view.getUint16(start + at, little);
	for (let i = 0; i < count; i++) {
		const entry = start + at + 2 + i * 12;
		const tag = view.getUint16(entry, little);
		if (tag === EXIF_IFD) exif = view.getUint32(entry + 8, little);
		if ((tag !== TAKEN && tag !== OFFSET) || view.getUint16(entry + 2, little) !== ASCII) continue;
		const length = view.getUint32(entry + 4, little);
		const from = length > 4 ? start + view.getUint32(entry + 8, little) : entry + 8;
		let text = '';
		for (let j = 0; j < Math.min(length, 32); j++)
			text += String.fromCharCode(view.getUint8(from + j));
		texts.set(tag, text);
	}
	return { texts, exif };
}

/** The time in a JPEG's own notes; null without any, and for other kinds of files. */
export function takenIn(bytes: ArrayBuffer): number | null {
	const view = new DataView(bytes);
	try {
		if (view.getUint16(0) !== 0xffd8) return null;
		for (let at = 2; view.getUint8(at) === 0xff; at += 2 + view.getUint16(at + 2)) {
			const marker = view.getUint8(at + 1);
			// The picture itself begins: nothing more is said of it.
			if (marker === 0xda) return null;
			// "Exif\0\0", then the notes with addresses of their own.
			if (marker !== 0xe1 || view.getUint32(at + 4) !== 0x45786966) continue;
			const start = at + 10;
			const little = view.getUint16(start) === 0x4949;
			const { exif } = readDirectory(view, start, view.getUint32(start + 4, little), little);
			if (exif === null) return null;
			const { texts } = readDirectory(view, start, exif, little);
			return toTime(texts.get(TAKEN) ?? '', texts.get(OFFSET));
		}
	} catch {
		// Cut off or broken: the same as no time.
	}
	return null;
}

/** A file made so close to when it was picked says when that was, and not when it was taken. */
const PICKED_MS = 60_000;

/**
 * When the photo was taken: what the camera noted, or else the file's own time unless the
 * phone made the file when it was picked. Null when nobody can say.
 */
export async function takenAt(file: File, now = Date.now()): Promise<number | null> {
	const noted = takenIn(
		await file
			.slice(0, HEAD_BYTES)
			.arrayBuffer()
			.catch(() => new ArrayBuffer(0))
	);
	if (noted !== null) return noted;
	return now - file.lastModified > PICKED_MS ? file.lastModified : null;
}
