import { fitWithin } from './sign.ts';

const JPEG_QUALITY = 0.85;

/**
 * A photo redrawn as a smaller JPEG, in the browser. Drawing it again leaves
 * out everything but the picture, such as where it was taken (spec 10), and
 * keeps the request within Vercel's limit. Null when the browser cannot open
 * the file as a picture.
 */
export async function shrinkPhoto(file: Blob): Promise<Blob | null> {
	const address = URL.createObjectURL(file);
	try {
		const image = new Image();
		image.src = address;
		await image.decode();
		const { width, height } = fitWithin(image.naturalWidth, image.naturalHeight);
		const canvas = document.createElement('canvas');
		canvas.width = width;
		canvas.height = height;
		const context = canvas.getContext('2d');
		if (!context) return null;
		// A see-through picture would turn black as a JPEG.
		context.fillStyle = 'white';
		context.fillRect(0, 0, width, height);
		context.drawImage(image, 0, 0, width, height);
		return await new Promise((done) => canvas.toBlob(done, 'image/jpeg', JPEG_QUALITY));
	} catch {
		return null;
	} finally {
		URL.revokeObjectURL(address);
	}
}
