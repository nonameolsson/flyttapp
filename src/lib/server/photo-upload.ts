import { error } from '@sveltejs/kit';
import { isJpeg, MAX_PHOTO_BYTES } from '#lib/viewing/photo.ts';

/**
 * Reads the two files the browser made of a photo (`src/lib/viewing/photo.ts`):
 * the photo and a small one for the grid.
 */

export async function readJpeg(
	file: FormDataEntryValue | null,
	most = MAX_PHOTO_BYTES
): Promise<Uint8Array> {
	if (!(file instanceof File)) error(400, 'invalid');
	if (file.size > most) error(413, 'too large');
	const bytes = new Uint8Array(await file.arrayBuffer());
	if (!isJpeg(bytes)) error(415, 'not a JPEG');
	return bytes;
}

export async function readPhotoForm(request: Request) {
	if (Number(request.headers.get('content-length')) > 2 * MAX_PHOTO_BYTES) error(413, 'too large');
	const form = await request.formData().catch(() => error(400, 'invalid'));
	const files = {
		photo: await readJpeg(form.get('photo')),
		small: await readJpeg(form.get('small'))
	};
	return { form, files };
}
