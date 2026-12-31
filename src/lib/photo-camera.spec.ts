import { describe, expect, it } from 'vitest';
import type { Point } from '#lib/furniture.ts';
import {
	cameraFrom,
	fromWall,
	isOnPhoto,
	roomLines,
	seenAt,
	wallOf,
	type PhotoCamera,
	type PhotoMarks
} from '#lib/photo-camera.ts';
import {
	dropPhotoMarks,
	keepPhotoMarks,
	parsePhotoMarks,
	photoMarksKey
} from '#lib/photo-marks.ts';

const wall = { width: 3.6, depth: 4.8 };
/** A phone held a little to the left of the room's middle, turned right and tilted down. */
const phone: PhotoCamera = {
	lens: 0.75,
	yaw: -0.2,
	pitch: -0.08,
	roll: 0.02,
	x: -0.5,
	y: 1.55,
	z: 4.4,
	ceiling: 2.6
};

/** What a member would mark on the photo this camera takes, each mark off by up to `by`. */
function marked(camera: PhotoCamera, ratio: number, by = 0): PhotoMarks {
	let turn = 0;
	const at = (x: number, y: number, z = 0): Point => {
		const seen = seenAt(camera, { x, y, z }, ratio);
		if (!seen) throw new Error('behind the camera');
		turn += 2.4;
		return { x: seen.x + Math.cos(turn) * by, y: seen.y + Math.sin(turn) * by };
	};
	const half = wall.width / 2;
	return {
		corners: [at(-half, 0), at(half, 0), at(-half, camera.ceiling), at(half, camera.ceiling)],
		edges: [at(-half, 0, 1.2), at(half, 0, 1)]
	};
}

describe('cameraFrom', () => {
	it.each([4 / 3, 3 / 4])('finds where the photo was taken (%d)', (ratio) => {
		const fit = cameraFrom(marked(phone, ratio), wall, ratio);
		expect(fit?.unlikely).toBe(false);
		for (const key of ['yaw', 'pitch', 'roll'] as const) {
			expect(fit?.camera[key]).toBeCloseTo(phone[key], 1);
		}
		for (const key of ['x', 'y', 'z', 'ceiling'] as const) {
			expect(Math.abs((fit?.camera[key] ?? 9) - phone[key])).toBeLessThan(0.1);
		}
	});

	it('draws a sofa almost where it would be, also with marks a little off', () => {
		const ratio = 4 / 3;
		const fit = cameraFrom(marked(phone, ratio, 0.003), wall, ratio);
		for (const spot of [
			{ x: -1.1, y: 0, z: 0.9 },
			{ x: 1.1, y: 0.8, z: 0.9 }
		]) {
			const [real, found] = [
				seenAt(phone, spot, ratio),
				fit && seenAt(fit.camera, spot, ratio)
			] as Point[];
			expect(Math.hypot(real.x - found.x, real.y - found.y)).toBeLessThan(0.02);
		}
	});

	it('works without the edges of the floor', () => {
		const ratio = 4 / 3;
		const fit = cameraFrom({ ...marked(phone, ratio), edges: [null, null] }, wall, ratio);
		expect(fit?.unlikely).toBe(false);
		expect(Math.abs((fit?.camera.ceiling ?? 0) - 2.6)).toBeLessThan(0.15);
	});

	it('says that another wall is unlikely, and gives up on corners in the wrong order', () => {
		const marks = marked(phone, 4 / 3);
		expect(cameraFrom(marks, { width: 6, depth: 3.6 }, 4 / 3)?.unlikely).toBe(true);
		const [a, b, c, d] = marks.corners;
		expect(cameraFrom({ ...marks, corners: [c, d, a, b] }, wall, 4 / 3)).toBeNull();
	});

	it('draws the room through the marks', () => {
		const marks = marked(phone, 4 / 3);
		const [floor] = roomLines(phone, wall, 4 / 3);
		expect(floor[0].x).toBeCloseTo(marks.corners[0].x);
		expect(floor[1].y).toBeCloseTo(marks.corners[1].y);
	});
});

describe('fromWall', () => {
	const room = { x1: 1, x2: 5, z1: 2, z2: 5 };
	const by = (side: Parameters<typeof wallOf>[1]) => {
		const { x, z } = fromWall({ x: 1.5, z: 2.5 }, 0, room, side);
		return [x, z].map((value) => Math.round(value * 100) / 100);
	};
	it('measures from the wall that is looked at', () => {
		// Half a metre from the left and the upper wall on the drawing.
		expect(by('up')).toEqual([-1.5, 0.5]);
		expect(by('down')).toEqual([1.5, 2.5]);
		expect(by('left')).toEqual([1, 0.5]);
		expect(by('right')).toEqual([-1, 3.5]);
		expect(wallOf(room, 'up')).toEqual({ width: 4, depth: 3 });
		expect(wallOf(room, 'left')).toEqual({ width: 3, depth: 4 });
	});

	it('knows what is outside the photo', () => {
		const piece = { id: 'a', name: 'Pall', width_cm: 40, depth_cm: 40 };
		const home = { x1: 0, x2: 3.6, z1: 0, z2: 4.8 };
		const on = (x: number, z: number) =>
			isOnPhoto({ piece, place: { x: 0, y: 0, turn: 0 }, at: { x, z } }, home, 'up', phone, 4 / 3);
		expect(on(1.8, 1)).toBe(true);
		expect(on(1.8, 4.7)).toBe(false);
	});
});

describe('kept marks', () => {
	const photo = {
		plan: 'p',
		room: { x: 0.5, y: 0.5 },
		side: 'up' as const,
		rings: [...marked(phone, 4 / 3).corners, { x: 0.1, y: 0.9 }, null],
		shown: false
	};
	it('are read back until they are too old', () => {
		const raw = keepPhotoMarks({ a: photo }, 0);
		expect(parsePhotoMarks(raw, 1000)).toEqual({ a: photo });
		expect(parsePhotoMarks(raw, 200 * 24 * 60 * 60 * 1000)).toEqual({});
		expect(parsePhotoMarks('{"at":1,"photos":{"a":{}}}', 2)).toEqual({});
		expect(parsePhotoMarks('nonsense', 2)).toEqual({});
	});

	it('are dropped at sign-out, and nothing else is', () => {
		const kept = new Map([
			[photoMarksKey('x'), keepPhotoMarks({ a: photo }, 0)],
			['other', '1']
		]);
		const storage = {
			get length() {
				return kept.size;
			},
			key: (i: number) => [...kept.keys()][i] ?? null,
			getItem: (key: string) => kept.get(key) ?? null,
			removeItem: (key: string) => void kept.delete(key)
		};
		dropPhotoMarks(storage, 'old', 1000);
		expect(kept.size).toBe(2);
		dropPhotoMarks(storage, 'all', 1000);
		expect([...kept.keys()]).toEqual(['other']);
	});
});
