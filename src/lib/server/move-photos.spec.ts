import sharp from 'sharp';
import { describe, expect, it, vi } from 'vitest';
import { remade, saveFriendPhoto } from './move-photos.ts';

const picture = (width: number, height: number) =>
	sharp({ create: { width, height, channels: 3, background: '#8a6' } });

describe('remade', () => {
	it('leaves out where the photo was taken, and everything else the camera wrote', async () => {
		const sent = await picture(2000, 1000)
			.jpeg()
			.withExif({
				IFD0: { Copyright: 'Somebody' },
				IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '55/1 33/1 0/1' }
			})
			.toBuffer();
		expect((await sharp(sent).metadata()).exif?.toString('latin1')).toContain('Somebody');
		const files = await remade(sent);
		const [photo, small] = await Promise.all([
			sharp(files!.photo).metadata(),
			sharp(files!.small).metadata()
		]);
		expect([photo.width, photo.height, photo.format]).toEqual([1600, 800, 'jpeg']);
		expect([small.width, small.height]).toEqual([480, 240]);
		for (const { exif, xmp, iptc, icc } of [photo, small])
			expect([exif, xmp, iptc, icc]).toEqual([undefined, undefined, undefined, undefined]);
	});

	it('turns the photo the right way before the note of how it was held is gone', async () => {
		const sent = await picture(200, 100).jpeg().withMetadata({ orientation: 6 }).toBuffer();
		const { width, height } = await sharp((await remade(sent))!.photo).metadata();
		expect([width, height]).toEqual([100, 200]);
	});

	it('refuses what is no picture, is cut off or is huge', async () => {
		const whole = await picture(400, 400).jpeg().toBuffer();
		expect(await remade(new TextEncoder().encode('\xff\xd8\xff<script>'))).toBeNull();
		expect(await remade(whole.subarray(0, whole.length / 2))).toBeNull();
		expect(await remade(await picture(5000, 5000).jpeg().toBuffer())).toBeNull();
	});
});

describe('saveFriendPhoto', () => {
	type Client = Parameters<typeof saveFriendPhoto>[0];
	const ask = { token: 't', sender: 's', id: 'i' };
	const refusing = (message: string) =>
		({ rpc: () => Promise.resolve({ data: null, error: { message } }) }) as unknown as Client;

	it('reads nothing that there is no place for', async () => {
		const read = vi.fn();
		expect(await saveFriendPhoto(refusing('photos_closed'), ask, read)).toBe('closed');
		expect(await saveFriendPhoto(refusing('too_many_photos'), ask, read)).toBe('full');
		expect(await saveFriendPhoto(refusing('photos_busy'), ask, read)).toBe('busy');
		expect(read).not.toHaveBeenCalled();
	});

	it('does nothing more when the photo is there already', async () => {
		const read = vi.fn();
		const admin = {
			rpc: () => Promise.resolve({ data: { path: 'a', small_path: 'b', done: true }, error: null })
		} as unknown as Client;
		expect(await saveFriendPhoto(admin, ask, read)).toBeNull();
		expect(read).not.toHaveBeenCalled();
	});
});
