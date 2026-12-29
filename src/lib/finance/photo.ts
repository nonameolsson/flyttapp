import { shrinkPhoto } from '#lib/viewing/photo.ts';

/** As `member_photo` holds, in base64 (spec 7.5). */
export const MAX_MEMBER_PHOTO_BYTES = 300_000;

/** A photo of both is shown 256 pixels wide, on screens with three pixels to each. */
const SIDE = 768;

/**
 * A member's photo as the small JPEG the summary shows (at most `SIDE`
 * pixels on its longest side, plenty for print at that size). Redrawing it leaves out
 * where it was taken. Null when the browser cannot read the file.
 */
export async function memberPhoto(file: Blob): Promise<Blob | null> {
	const files = await shrinkPhoto(file, { side: SIDE, bytes: MAX_MEMBER_PHOTO_BYTES });
	return files?.small ?? null;
}
