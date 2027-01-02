import { describe, expect, it } from 'vitest';
import { takenAt, takenIn } from './taken.ts';

/** A JPEG's beginning with the camera's notes, as a phone writes them. */
function photo({
	taken,
	offset,
	little = false
}: {
	taken?: string;
	offset?: string;
	little?: boolean;
}) {
	const bytes = new Uint8Array(200);
	const view = new DataView(bytes.buffer);
	const write = (at: number, text: string) =>
		[...text].forEach((c, i) => (bytes[at + i] = c.charCodeAt(0)));
	// A JFIF part first, as many files have.
	view.setUint32(0, 0xffd8ffe0);
	view.setUint16(4, 4);
	view.setUint16(8, 0xffe1);
	view.setUint16(10, 180);
	write(12, 'Exif');
	const start = 18;
	write(start, little ? 'II' : 'MM');
	view.setUint16(start + 2, 42, little);
	view.setUint32(start + 4, 8, little);
	const entry = (at: number, tag: number, type: number, count: number, value: number) => {
		view.setUint16(at, tag, little);
		view.setUint16(at + 2, type, little);
		view.setUint32(at + 4, count, little);
		view.setUint32(at + 8, value, little);
	};
	view.setUint16(start + 8, 1, little);
	entry(start + 10, 0x8769, 4, 1, 30);
	const fields = [
		...(taken ? [{ tag: 0x9003, text: `${taken}\0`, at: 80 }] : []),
		...(offset ? [{ tag: 0x9011, text: `${offset}\0`, at: 110 }] : [])
	];
	view.setUint16(start + 30, fields.length, little);
	fields.forEach(({ tag, text, at }, i) => {
		entry(start + 32 + i * 12, tag, 2, text.length, at);
		write(start + at, text);
	});
	return bytes.buffer;
}

describe('takenIn', () => {
	it('reads the time and the offset the camera noted', () => {
		const at = Date.parse('2027-01-16T14:03:22+01:00');
		expect(takenIn(photo({ taken: '2027:01:16 14:03:22', offset: '+01:00' }))).toBe(at);
		expect(takenIn(photo({ taken: '2027:01:16 14:03:22', offset: '+01:00', little: true }))).toBe(
			at
		);
	});

	it('takes the phone’s own clock without an offset', () => {
		expect(takenIn(photo({ taken: '2027:01:16 14:03:22' }))).toBe(
			new Date(2027, 0, 16, 14, 3, 22).getTime()
		);
	});

	it('says nothing when the camera did not', () => {
		expect(takenIn(photo({}))).toBeNull();
		expect(takenIn(photo({ taken: '0000:00:00 00:00:00' }))).toBeNull();
		expect(takenIn(new TextEncoder().encode('<svg></svg>').buffer)).toBeNull();
		expect(takenIn(new ArrayBuffer(0))).toBeNull();
		expect(takenIn(photo({ taken: '2027:01:16 14:03:22' }).slice(0, 60))).toBeNull();
	});
});

describe('takenAt', () => {
	const now = Date.parse('2027-01-17T19:00:00Z');
	const file = (parts: BlobPart[], lastModified: number) =>
		new File(parts, 'x.jpg', { lastModified });

	it('goes by the file when the camera says nothing, unless it was made on picking it', async () => {
		const yesterday = now - 24 * 60 * 60 * 1000;
		expect(await takenAt(file(['x'], yesterday), now)).toBe(yesterday);
		expect(await takenAt(file(['x'], now - 2000), now)).toBeNull();
	});

	it('goes by the camera before the file', async () => {
		const noted = photo({ taken: '2027:01:16 14:03:22', offset: '+01:00' });
		expect(await takenAt(file([noted], now - 2000), now)).toBe(
			Date.parse('2027-01-16T14:03:22+01:00')
		);
	});
});
