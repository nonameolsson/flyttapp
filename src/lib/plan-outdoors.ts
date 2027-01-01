import {
	CanvasTexture,
	EquirectangularReflectionMapping,
	Mesh,
	MeshBasicMaterial,
	PlaneGeometry,
	SRGBColorSpace
} from 'three';
import type { Flat } from '#lib/plan-model.ts';

/**
 * What is outside the windows of the home in 3D (spec 7.21): a sky and trees that the app draws,
 * the same for every home where the real view is not known. It is drawn flat and a little blurred,
 * so that nobody takes it for a photo. Only imported by `PlanModel.svelte`.
 */

/** All the way around and from straight up to straight down; the horizon is in the middle. */
const SIZE = { wide: 1024, high: 512 };
/** From straight up down to the horizon. */
export const SKY = ['#7db4de', '#b4d6ec', '#eaf3f5'];
/** From the trees furthest away to the nearest: where their tops begin, and how large they are. */
const TREES = [
	{ colour: '#b9cfc4', top: 0.492, size: 8, apart: 16 },
	{ colour: '#9dbb9a', top: 0.506, size: 9, apart: 13 },
	{ colour: '#7fa576', top: 0.53, size: 14, apart: 20 }
];
const GRASS = ['#7fa576', '#a9c48d'];

/** All around: a sky with clouds, and the drawn trees under it unless what is really there is shown. */
function draw(withTrees: boolean) {
	const canvas = document.createElement('canvas');
	const { wide, high } = SIZE;
	[canvas.width, canvas.height] = [wide, high];
	const pen = canvas.getContext('2d');
	if (!pen) return canvas;
	// The same view every time.
	let at = 7;
	const next = () => (at = (at * 16807) % 2147483647) / 2147483647;
	const blob = (x: number, y: number, across: number, up: number) => {
		// Also past the edges, where the two ends of the picture meet.
		for (const turn of [-wide, 0, wide]) {
			pen.beginPath();
			pen.ellipse(x + turn, y, across, up, 0, 0, Math.PI * 2);
			pen.fill();
		}
	};
	const air = pen.createLinearGradient(0, 0, 0, high / 2);
	for (const [i, colour] of SKY.entries()) air.addColorStop([0, 0.6, 1][i], colour);
	pen.fillStyle = air;
	pen.fillRect(0, 0, wide, high);
	pen.fillStyle = 'rgb(255 255 255 / 0.5)';
	for (let cloud = 0; cloud < 9; cloud++) {
		const [x, y] = [(cloud + next() * 0.6) * (wide / 9), high * (0.3 + next() * 0.11)];
		for (let part = 0; part < 6; part++)
			blob(x + (part - 2.5) * 11, y - Math.sin((part / 5) * Math.PI) * 5, 13, 5);
	}
	if (!withTrees) {
		pen.fillStyle = SKY[2];
		pen.fillRect(0, high / 2, wide, high);
		return canvas;
	}
	for (const { colour, top, size, apart } of TREES) {
		pen.fillStyle = colour;
		pen.fillRect(0, high * top, wide, high);
		for (let x = 0; x < wide; x += apart * (0.5 + next())) {
			const r = size * (0.5 + next() * 0.7);
			blob(x, high * top, r, r);
		}
	}
	const ground = pen.createLinearGradient(0, high * 0.545, 0, high * 0.75);
	ground.addColorStop(0, GRASS[0]);
	ground.addColorStop(1, GRASS[1]);
	pen.fillStyle = ground;
	pen.fillRect(0, high * 0.545, wide, high);
	return canvas;
}

/** The view all the way around someone who stands in a room. */
function allAround(canvas: HTMLCanvasElement) {
	const texture = new CanvasTexture(canvas);
	texture.mapping = EquirectangularReflectionMapping;
	texture.colorSpace = SRGBColorSpace;
	return texture;
}
/** Only a sky, over the real surroundings (`plan-surroundings.ts`). */
export const skyAround = () => allAround(draw(false));

const PLANE = new PlaneGeometry(1, 1);
/** The part of the view that is seen in a window from above: trees with sky over them. */
const CARD = { x: 0.1, y: 0.43, wide: 0.16, high: 0.22 };

export class Outdoors {
	/** Behind everything, for someone who stands in a room. */
	readonly around: CanvasTexture;
	#card: CanvasTexture;
	#paper: MeshBasicMaterial;

	constructor() {
		const canvas = draw(true);
		this.around = allAround(canvas);
		this.#card = new CanvasTexture(canvas);
		this.#card.repeat.set(CARD.wide, CARD.high);
		this.#card.offset.set(CARD.x, CARD.y);
		this.#card.colorSpace = SRGBColorSpace;
		this.#paper = new MeshBasicMaterial({ map: this.#card, toneMapped: false });
	}

	/** From above there is only paper behind the home, so the view is a picture in the window. */
	inWindow(hole: Flat & { across: 'x' | 'z' }, out: 1 | -1, from: number, to: number) {
		const mesh = new Mesh(PLANE, this.#paper);
		const [x, z] = [(hole.x1 + hole.x2) / 2, (hole.z1 + hole.z2) / 2];
		const isX = hole.across === 'x';
		mesh.scale.set(isX ? hole.z2 - hole.z1 : hole.x2 - hole.x1, to - from, 1);
		mesh.position.set(isX ? x + out * 0.03 : x, (from + to) / 2, isX ? z : z + out * 0.03);
		mesh.rotation.y = isX ? (-out * Math.PI) / 2 : out > 0 ? Math.PI : 0;
		return mesh;
	}

	dispose() {
		this.around.dispose();
		this.#card.dispose();
		this.#paper.dispose();
	}
}
