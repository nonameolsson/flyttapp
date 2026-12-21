// Listing photos at full size. The sources save the size their own pages show
// (a card or a strip); for the photo viewer the app asks the same image
// service for a larger rendition. The viewer falls back to the saved address
// when the larger one fails, so a guess here never costs the photo.

/** The longest side the viewer asks for: sharp on a phone held sideways. */
const LONG_SIDE = 2000;

function sized(url: URL, width: number, height?: number): string {
	url.searchParams.set('width', String(width));
	if (height !== undefined) url.searchParams.set('height', String(height));
	return url.toString();
}

/** A larger rendition of a saved listing photo, or the same address when the source has none. */
export function largeImage(address: string): string {
	let url: URL;
	try {
		url = new URL(address);
	} catch {
		return address;
	}

	const width = Number(url.searchParams.get('width'));
	const height = Number(url.searchParams.get('height'));

	switch (url.hostname) {
		// Stångåstaden and Simrishamns Bostäder resize to the width and height
		// asked for; keep the saved aspect ratio.
		case 'marknad.stangastaden.se':
		case 'www.simrishamnsbostader.se': {
			if (!(width > 0) || !(height > 0) || Math.max(width, height) >= LONG_SIDE) return address;
			const scale = LONG_SIDE / Math.max(width, height);
			return sized(url, Math.round(width * scale), Math.round(height * scale));
		}
		// MKB serves through Cloudflare image resizing: the width sits both in
		// the /cdn-cgi/image/ options and in the query.
		case 'www.mkbfastighet.se': {
			url.pathname = url.pathname.replace(
				/(\/cdn-cgi\/image\/[^/]*?)width=\d+/,
				`$1width=${LONG_SIDE}`
			);
			if (url.searchParams.has('width')) url.searchParams.set('width', String(LONG_SIDE));
			return url.toString();
		}
		default:
			return address;
	}
}
