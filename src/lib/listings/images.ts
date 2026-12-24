// Listing photos in the size they are shown. The sources save the size their own pages show
// (a card or a strip); for the photo viewer the app asks the same image
// service for a larger rendition. The viewer falls back to the saved address
// when the larger one fails, so a guess here never costs the photo.

import { RESIZED_HOSTS, THUMBNAIL_WIDTH } from './image-service.ts';

/** The most the viewer ever asks for. */
const MAX_SIDE = 2000;
/** The least: sources whose saved image is already larger are left alone. */
const MIN_SIDE = 800;

/**
 * The longest side to ask for on this screen: the screen's longest side in
 * device pixels, rounded up to a step of 400 so the image services cache a
 * few sizes rather than one per phone.
 */
export function viewerSide(width: number, height: number, pixelRatio: number): number {
	const needed = Math.max(width, height) * (pixelRatio > 0 ? pixelRatio : 1);
	return Math.min(MAX_SIDE, Math.max(MIN_SIDE, Math.ceil(needed / 400) * 400));
}

/**
 * A small rendition for the strip, the feed and compare, or the same address
 * when the source already saves a small one. Vercel makes it, so it exists
 * only on a deployment, and not once the month's quota is spent: fall back to
 * the saved address when it fails (`ListingPhoto.svelte`).
 */
export function thumbnail(address: string): string {
	let url: URL;
	try {
		url = new URL(address);
	} catch {
		return address;
	}
	if (url.protocol !== 'https:' || !RESIZED_HOSTS.includes(url.hostname)) return address;
	return `/_vercel/image?url=${encodeURIComponent(address)}&w=${THUMBNAIL_WIDTH}&q=75`;
}

function sized(url: URL, width: number, height?: number): string {
	url.searchParams.set('width', String(width));
	if (height !== undefined) url.searchParams.set('height', String(height));
	return url.toString();
}

/** A larger rendition of a saved listing photo, or the same address when the source has none. */
export function largeImage(address: string, longSide: number = MAX_SIDE): string {
	let url: URL;
	try {
		url = new URL(address);
	} catch {
		return address;
	}

	const width = Number(url.searchParams.get('width'));
	const height = Number(url.searchParams.get('height'));

	switch (url.hostname) {
		// Stångåstaden, and the landlords read by `rental-object-list.ts`, resize to the width and height
		// asked for; keep the saved aspect ratio.
		case 'marknad.stangastaden.se':
		case 'www.simrishamnsbostader.se':
		case 'kundportal.telge.se':
		case 'minasidor.sollentunahem.se':
		case 'minasidor.sveafastigheter.se': {
			if (!(width > 0) || !(height > 0) || Math.max(width, height) >= longSide) return address;
			const scale = longSide / Math.max(width, height);
			return sized(url, Math.round(width * scale), Math.round(height * scale));
		}
		// MKB serves through Cloudflare image resizing: the width sits both in
		// the /cdn-cgi/image/ options and in the query.
		case 'www.mkbfastighet.se': {
			const current = Math.max(
				Number(/\/cdn-cgi\/image\/[^/]*?width=(\d+)/.exec(url.pathname)?.[1] ?? 0),
				width || 0
			);
			if (current >= longSide) return address;
			url.pathname = url.pathname.replace(
				/(\/cdn-cgi\/image\/[^/]*?)width=\d+/,
				`$1width=${longSide}`
			);
			if (url.searchParams.has('width')) url.searchParams.set('width', String(longSide));
			return url.toString();
		}
		// Balder's own image service; 1920 is the widest it makes.
		case 'www.balder.se': {
			if (url.pathname !== '/_next/image' || Number(url.searchParams.get('w')) >= 1920)
				return address;
			url.searchParams.set('w', '1920');
			return url.toString();
		}
		default:
			return address;
	}
}
