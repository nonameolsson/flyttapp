import { describe, expect, it } from 'vitest';
import { largeImage } from './images.ts';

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
});
