/**
 * Reads QR codes from the camera's picture (issue #379, spec 7.19), on the phone
 * only. The browser's own reader where it has one (Chrome on Android); Safari
 * has none, so there jsQR does it, fetched when the scanner is first opened.
 */

export type ReadCode = (video: HTMLVideoElement) => Promise<string | null>;

type Detector = { detect(source: HTMLVideoElement): Promise<{ rawValue: string }[]> };
type DetectorClass = {
	new (options: { formats: string[] }): Detector;
	getSupportedFormats(): Promise<string[]>;
};

/** Wide enough for a label that fills a quarter of the picture, and quick to go through. */
const WIDEST = 720;

/** The part of the picture's size that jsQR looks at. */
export function readingSize(width: number, height: number): { width: number; height: number } {
	const scale = Math.min(1, WIDEST / Math.max(width, height));
	return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

async function ownReader(): Promise<ReadCode | null> {
	const Own = (globalThis as { BarcodeDetector?: DetectorClass }).BarcodeDetector;
	if (!Own) return null;
	try {
		if (!(await Own.getSupportedFormats()).includes('qr_code')) return null;
		const detector = new Own({ formats: ['qr_code'] });
		return async (video) => (await detector.detect(video))[0]?.rawValue ?? null;
	} catch {
		// There by name only, as on some desktops.
		return null;
	}
}

/** Fails when the reader has to be fetched and there is no connection. */
export async function codeReader(): Promise<ReadCode> {
	const own = await ownReader();
	if (own) return own;
	const { default: jsQR } = await import('jsqr');
	const canvas = document.createElement('canvas');
	const context = canvas.getContext('2d', { willReadFrequently: true });
	if (!context) throw new Error('No canvas to read the picture from');
	return (video) => {
		const size = readingSize(video.videoWidth, video.videoHeight);
		if (!size.width || !size.height) return Promise.resolve(null);
		if (canvas.width !== size.width) canvas.width = size.width;
		if (canvas.height !== size.height) canvas.height = size.height;
		context.drawImage(video, 0, 0, size.width, size.height);
		const { data } = context.getImageData(0, 0, size.width, size.height);
		const found = jsQR(data, size.width, size.height, { inversionAttempts: 'dontInvert' });
		return Promise.resolve(found?.data || null);
	};
}
