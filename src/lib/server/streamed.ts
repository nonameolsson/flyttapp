/** Sent in pieces: Vercel refuses a response over 4.5 MB unless it is streamed. */
const CHUNK = 256 * 1024;

export function streamed(bytes: Uint8Array<ArrayBuffer>): ReadableStream<Uint8Array> {
	let at = 0;
	return new ReadableStream({
		pull(controller) {
			controller.enqueue(bytes.subarray(at, at + CHUNK));
			at += CHUNK;
			if (at >= bytes.length) controller.close();
		}
	});
}
