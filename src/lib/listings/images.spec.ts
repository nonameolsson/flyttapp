import { describe, expect, it } from 'vitest';
import { largeImage, thumbnail, viewerSide } from './images.ts';

describe('largeImage', () => {
	it('asks Stångåstaden for a larger image with the same aspect ratio', () => {
		expect(
			largeImage('https://marknad.stangastaden.se/bilder/?fid=bild1..&width=750&height=435')
		).toBe('https://marknad.stangastaden.se/bilder/?fid=bild1..&width=2000&height=1160');
	});

	it('asks Simrishamns Bostäder for a larger image and keeps the other parameters', () => {
		expect(
			largeImage(
				'https://www.simrishamnsbostader.se/Content/ImageUrl?guid=abc-123&width=1024&height=768&crop=False&extension=.jpg'
			)
		).toBe(
			'https://www.simrishamnsbostader.se/Content/ImageUrl?guid=abc-123&width=2000&height=1500&crop=False&extension=.jpg'
		);
	});

	it.each(['kundportal.telge.se', 'minasidor.sollentunahem.se', 'minasidor.sveafastigheter.se'])(
		'asks %s, on the same system, for a larger image too',
		(host) => {
			const image = (width: number, height: number) =>
				`https://${host}/Content/ImageUrl?guid=abc-123&width=${width}&height=${height}&crop=False&extension=.jpg`;
			expect(largeImage(image(1024, 768))).toBe(image(2000, 1500));
		}
	);

	it('asks Balder’s image service for the widest it makes', () => {
		const image = (width: number) =>
			`https://www.balder.se/_next/image?url=https%3A%2F%2Fphotos.example%2F1.jpg&w=${width}&q=75`;
		expect(largeImage(image(1280))).toBe(image(1920));
		expect(largeImage(image(1920))).toBe(image(1920));
	});

	it('widens both of MKB’s width options', () => {
		expect(
			largeImage(
				'https://www.mkbfastighet.se/cdn-cgi/image/format=auto,width=750/contentassets/abc/1/?width=400&format=webp'
			)
		).toBe(
			'https://www.mkbfastighet.se/cdn-cgi/image/format=auto,width=2000/contentassets/abc/1/?width=2000&format=webp'
		);
	});

	it('leaves other sources and unreadable addresses alone', () => {
		expect(largeImage('https://img.qasa.se/home/abc.jpg')).toBe('https://img.qasa.se/home/abc.jpg');
		expect(largeImage('not a url')).toBe('not a url');
	});

	it('never asks for a smaller image', () => {
		const big = 'https://marknad.stangastaden.se/bilder/?fid=x&width=2400&height=1600';
		expect(largeImage(big)).toBe(big);
	});

	it('asks for the size it is given', () => {
		expect(
			largeImage('https://marknad.stangastaden.se/bilder/?fid=x&width=750&height=435', 1200)
		).toBe('https://marknad.stangastaden.se/bilder/?fid=x&width=1200&height=696');
		expect(
			largeImage(
				'https://www.mkbfastighet.se/cdn-cgi/image/format=auto,width=750/a/?width=400',
				1200
			)
		).toBe('https://www.mkbfastighet.se/cdn-cgi/image/format=auto,width=1200/a/?width=1200');
	});

	it('leaves MKB alone when the saved image is already as wide', () => {
		const wide = 'https://www.mkbfastighet.se/cdn-cgi/image/format=auto,width=1600/a/?width=800';
		expect(largeImage(wide, 1200)).toBe(wide);
	});
});

describe('viewerSide', () => {
	it('asks for the screen in device pixels, in steps of 400', () => {
		expect(viewerSide(390, 844, 3)).toBe(2000);
		expect(viewerSide(390, 844, 2)).toBe(2000);
		expect(viewerSide(360, 640, 2)).toBe(1600);
		expect(viewerSide(1280, 800, 1)).toBe(1600);
		expect(viewerSide(375, 667, 1)).toBe(800);
	});

	it('never asks for less than 800 or more than 2000', () => {
		expect(viewerSide(200, 300, 1)).toBe(800);
		expect(viewerSide(3840, 2160, 2)).toBe(2000);
		expect(viewerSide(390, 844, 0)).toBe(1200);
	});
});

describe('thumbnail', () => {
	it('asks Vercel for a small rendition where the source has only the original', () => {
		expect(thumbnail('https://hkm.nu/a b.jpg?x=1&y=2')).toBe(
			'/_vercel/image?url=https%3A%2F%2Fhkm.nu%2Fa%20b.jpg%3Fx%3D1%26y%3D2&w=640&q=75'
		);
	});

	it('leaves other sources and unreadable addresses alone', () => {
		const own = 'https://marknad.stangastaden.se/bilder/?fid=x&width=750&height=435';
		expect(thumbnail(own)).toBe(own);
		expect(thumbnail('not a url')).toBe('not a url');
	});
});
