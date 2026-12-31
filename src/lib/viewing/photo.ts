// The photos of a viewing (issue #193, spec 7.15): their limits, and making
// them small enough to send from a stairwell. Redrawing a photo also leaves
// out where it was taken, which the camera writes into the file.

/** As the bucket and `private.check_viewing_photo()` say. */
export const MAX_PHOTOS = 40;
export const MAX_PHOTO_BYTES = 4 * 1024 * 1024;

const LONGEST_SIDE = 1600;
/** For the grid: a tile is about 130 px wide, on screens with three pixels to each. */
const SMALL_SIDE = 480;
/** Tried in turn until the photo fits. */
const QUALITIES = [0.8, 0.6, 0.4];

/** The two files of a photo: full size, and small for the grid. */
export type PhotoFiles = { photo: Blob; small: Blob };

/** A photo as the page reads it; its files have their own addresses. */
export type ViewingPhoto = {
	id: string;
	/** The check it was taken for, by its key or text; null for one of the home. */
	item: string | null;
	uploaded_by: string | null;
	created_at: string;
};

/** A photo as a page shows it, small and at full size. */
export type GridPhoto = {
	id: string;
	src: string;
	/** The same photo, small enough for a tile. */
	small: string;
	/** The check it was taken for, or null. */
	item: string | null;
	/** What it shows, who took it and when. */
	caption: string;
	/** Not on the server yet: on its way, or stuck on this phone. */
	badge?: string;
};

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

type Drawable = ImageBitmap | HTMLImageElement | HTMLCanvasElement;

/** Draws the image on the canvas, no larger than the longest side, as a JPEG that fits. */
async function redraw(
	canvas: HTMLCanvasElement,
	image: Drawable,
	longest: number,
	most = MAX_PHOTO_BYTES
): Promise<Blob | null> {
	const size =
		image instanceof HTMLImageElement
			? fitWithin(image.naturalWidth, image.naturalHeight, longest)
			: fitWithin(image.width, image.height, longest);
	Object.assign(canvas, size);
	const context = canvas.getContext('2d');
	if (!context) return null;
	// A see-through picture would turn black as a JPEG.
	context.fillStyle = 'white';
	context.fillRect(0, 0, size.width, size.height);
	context.imageSmoothingQuality = 'high';
	context.drawImage(image, 0, 0, size.width, size.height);
	for (const quality of QUALITIES) {
		const file = await new Promise<Blob | null>((done) =>
			canvas.toBlob(done, 'image/jpeg', quality)
		);
		if (file && file.size <= most) return file;
	}
	return null;
}

/**
 * The photo as two JPEGs, or null when the browser cannot read the file. The
 * small one is made for the grid unless its longest side and bytes are given.
 */
export async function shrinkPhoto(
	file: Blob,
	{ side = SMALL_SIDE, bytes = MAX_PHOTO_BYTES } = {}
): Promise<PhotoFiles | null> {
	const canvas = document.createElement('canvas');
	const smallCanvas = document.createElement('canvas');
	try {
		const image = await decode(file);
		const photo = await redraw(canvas, image, LONGEST_SIDE);
		if (!(image instanceof HTMLImageElement)) image.close();
		// From the redrawn one: the camera's own is slow to draw twice.
		const small = photo && (await redraw(smallCanvas, canvas, side, bytes));
		return photo && small ? { photo, small } : null;
	} catch {
		return null;
	} finally {
		// iOS keeps a canvas's memory until it has no size.
		for (const one of [canvas, smallCanvas]) one.width = one.height = 0;
	}
}
