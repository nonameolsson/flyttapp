import {
	BufferGeometry,
	CanvasTexture,
	Float32BufferAttribute,
	Mesh,
	MeshBasicMaterial,
	Object3D,
	PlaneGeometry,
	SRGBColorSpace,
	Vector3
} from 'three';
import type { Flat } from '#lib/plan-model.ts';
import type { Shade } from '#lib/plan-shades.ts';

/**
 * The soft shadows that are painted on the home in 3D (spec 7.21): along walls, in corners and
 * under furniture. Only imported by `PlanModel.svelte`.
 */

const PLANE = new PlaneGeometry(1, 1);
/** Its corners, as two triangles. */
const TRIANGLES = [0, 2, 1, 2, 3, 1];
const DARK = [38, 26, 18];
/** How dark a shadow is where it is darkest, of 1. */
const DEPTH = { edge: 0.3, under: 0.62 };
/** So far from what they are painted on that the two do not flicker. */
const LIFT_M = { floor: 0.005, wall: 0.014, under: 0.007 };
/** How far a shadow reaches out from under a piece. */
const OUT_M = 0.2;

function textureOf(wide: number, high: number, dark: (x: number, y: number) => number) {
	const canvas = document.createElement('canvas');
	[canvas.width, canvas.height] = [wide, high];
	const pen = canvas.getContext('2d');
	if (pen) {
		const image = pen.createImageData(wide, high);
		for (let y = 0; y < high; y++)
			for (let x = 0; x < wide; x++)
				image.data.set([...DARK, 255 * dark(x, y)], (y * wide + x) * 4);
		pen.putImageData(image, 0, 0);
	}
	const texture = new CanvasTexture(canvas);
	texture.colorSpace = SRGBColorSpace;
	return texture;
}
/** From nothing to all, with soft ends. */
const ease = (value: number) => {
	const at = Math.min(1, Math.max(0, value));
	return at * at * (3 - 2 * at);
};

function geometryOf(shades: Shade[]): BufferGeometry {
	const [at, across]: [number[], number[]] = [[], []];
	const { position, uv } = PLANE.attributes;
	const corner = new Vector3();
	const mesh = new Object3D();
	for (const { face, on, from, to, low, high } of shades) {
		const [wide, tall] = [to - from, high - low];
		const isUpright = on === 'start' || on === 'end';
		mesh.scale.set(isUpright ? tall : wide, isUpright ? wide : tall, 1);
		const off = on === 'floor' ? (low + high) / 2 : LIFT_M.wall;
		const up = on === 'floor' ? LIFT_M.floor : (low + high) / 2;
		const [out, along] = [face.at + face.into * off, (from + to) / 2];
		const isX = face.across === 'x';
		mesh.position.set(isX ? out : along, up, isX ? along : out);
		mesh.rotation.order = 'YXZ';
		const turn = isX ? (face.into * Math.PI) / 2 : face.into > 0 ? 0 : Math.PI;
		// The way along the wall that is to the right for someone who looks at it.
		const right = isX ? -face.into : face.into;
		const roll =
			on === 'start'
				? (-right * Math.PI) / 2
				: on === 'end'
					? (right * Math.PI) / 2
					: on === 'low'
						? 0
						: Math.PI;
		mesh.rotation.set(on === 'floor' ? -Math.PI / 2 : 0, turn, roll);
		mesh.updateMatrix();
		for (const i of TRIANGLES) {
			corner.fromBufferAttribute(position, i).applyMatrix4(mesh.matrix);
			at.push(corner.x, corner.y, corner.z);
			across.push(uv.getX(i), uv.getY(i));
		}
	}
	const geometry = new BufferGeometry();
	geometry.setAttribute('position', new Float32BufferAttribute(at, 3));
	geometry.setAttribute('uv', new Float32BufferAttribute(across, 2));
	return geometry;
}

export class Painted {
	#edge: MeshBasicMaterial;
	#onWalls: MeshBasicMaterial;
	#under: MeshBasicMaterial;
	#all: BufferGeometry[] = [];

	constructor() {
		const paint = (map: CanvasTexture) =>
			new MeshBasicMaterial({ map, transparent: true, depthWrite: false, toneMapped: false });
		// Dark at its lower edge.
		this.#edge = paint(textureOf(2, 64, (_, y) => DEPTH.edge * ((y + 1) / 64) ** 2.2));
		this.#onWalls = this.#edge.clone();
		const size = 64;
		const soft = 17;
		const side = (at: number) => ease(Math.min(at, size - 1 - at) / soft);
		this.#under = paint(textureOf(size, size, (x, y) => DEPTH.under * side(x) * side(y)));
	}

	/** Those on the floor and those on the walls, each in one piece, which is drawn as quickly as one. */
	edges(shades: Shade[]): Mesh[] {
		for (const geometry of this.#all) geometry.dispose();
		const isLow = ({ on }: Shade) => on === 'floor';
		this.#all = [shades.filter(isLow), shades.filter((shade) => !isLow(shade))].map(geometryOf);
		return [this.#edge, this.#onWalls].map((material, i) => new Mesh(this.#all[i], material));
	}
	/** The walls' own come last on the way into a room, when the walls stand. */
	showOnWalls(share: number) {
		this.#onWalls.opacity = share;
	}

	/** Under something that stands on the floor, a little larger than it is. */
	under({ x1, x2, z1, z2 }: Flat, turn = 0) {
		const mesh = new Mesh(PLANE, this.#under);
		mesh.scale.set(x2 - x1 + 2 * OUT_M, z2 - z1 + 2 * OUT_M, 1);
		mesh.position.set((x1 + x2) / 2, LIFT_M.under, (z1 + z2) / 2);
		mesh.rotation.order = 'YXZ';
		mesh.rotation.set(-Math.PI / 2, turn, 0);
		return mesh;
	}

	dispose() {
		for (const geometry of this.#all) geometry.dispose();
		for (const material of [this.#edge, this.#onWalls, this.#under]) {
			material.map?.dispose();
			material.dispose();
		}
	}
}
