// The photos of a viewing (issue #193, spec 7.15): their limits, and making
// them small enough to send from a stairwell. Redrawing a photo also leaves
// out where it was taken, which the camera writes into the file.

/** As the bucket and `private.check_viewing_photo()` say. */
export const MAX_PHOTOS = 40;
export const MAX_PHOTO_BYTES = 4 * 1024 * 1024;

const LONGEST_SIDE = 1600;
/** Tried in turn until the photo fits. */
const QUALITIES = [0.8, 0.6, 0.4];

/** A photo as the page reads it; the file has its own address. */
export type ViewingPhoto = { id: string; uploaded_by: string | null; created_at: string };

/** The size to redraw to: the same shape, never larger than it was. */
export function fitWithin(
	width: number,
	height: number,
	longest = LONGEST_SIDE
): { width: number; height: number } {
	const scale = Math.min(1, longest / Math.max(width, height));
	return {
		width: Math.max(1, Math.round(width * scale)),
		height: Math.max(1, Math.round(height * scale))
	};
}

/** What the server checks of a file that says it is a JPEG. */
export function isJpeg(bytes: Uint8Array): boolean {
	return bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
export function isPhotoId(id: string): boolean {
	return UUID.test(id);
}

/** Turned the right way up by the browser, from what the camera noted. */
async function decode(file: Blob): Promise<ImageBitmap | HTMLImageElement> {
	try {
		return await createImageBitmap(file, { imageOrientation: 'from-image' });
	} catch {
		// Some browsers show formats (HEIC) that createImageBitmap does not read.
		const url = URL.createObjectURL(file);
		try {
			const image = new Image();
			image.src = url;
			await image.decode();
			return image;
		} finally {
			URL.revokeObjectURL(url);
		}
	}
}

/** A small JPEG of the photo, or null when the browser cannot read the file. */
export async function shrinkPhoto(file: Blob): Promise<Blob | null> {
	const canvas = document.createElement('canvas');
	try {
		const image = await decode(file);
		const size =
			image instanceof HTMLImageElement
				? fitWithin(image.naturalWidth, image.naturalHeight)
				: fitWithin(image.width, image.height);
		Object.assign(canvas, size);
		const context = canvas.getContext('2d');
		if (!context) return null;
		context.imageSmoothingQuality = 'high';
		context.drawImage(image, 0, 0, size.width, size.height);
		if (!(image instanceof HTMLImageElement)) image.close();
		for (const quality of QUALITIES) {
			const small = await new Promise<Blob | null>((done) =>
				canvas.toBlob(done, 'image/jpeg', quality)
			);
			if (small && small.size <= MAX_PHOTO_BYTES) return small;
		}
		return null;
	} catch {
		return null;
	} finally {
		// iOS keeps a canvas's memory until it has no size.
		canvas.width = canvas.height = 0;
	}
}
