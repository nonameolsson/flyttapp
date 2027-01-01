import {
	CanvasTexture,
	Mesh,
	MeshStandardMaterial,
	PlaneGeometry,
	RepeatWrapping,
	SRGBColorSpace,
	type Texture
} from 'three';
import type { WallFace } from '#lib/plan-model.ts';

/**
 * The surfaces of the home in 3D (spec 7.21): boards, tiles and cupboard doors, drawn here in
 * shades of white and coloured by what the home looks like. No pictures are fetched. Only
 * imported by `PlanModel.svelte`, which is loaded once a member asks.
 */

type Pattern = 'boards-x' | 'boards-z' | 'tiles' | 'doors';
/** How many metres one drawing of each pattern covers. */
const SPAN_M: Record<Pattern, [number, number]> = {
	'boards-x': [1.6, 1.12],
	'boards-z': [1.12, 1.6],
	tiles: [0.3, 0.3],
	doors: [0.6, 0.86]
};
const PLANE = new PlaneGeometry(1, 1);
/** The shades in a pattern make it darker than its colour, so it is lit as much more. */
const LIFTED: Record<Pattern, number> = {
	'boards-x': 1.25,
	'boards-z': 1.25,
	tiles: 1.05,
	doors: 1.05
};
/** Walls get less of the light than floors do, and would look darker than what was picked. */
const WALL_LIFT = 1.3;

/** How dull each surface is: a wooden floor and tiles shine a little where the daylight meets them. */
const ROUGH = { matt: 0.95, 'boards-x': 0.42, 'boards-z': 0.42, tiles: 0.35, doors: 0.6 };

const grey = (light: number) => `hsl(0 0% ${Math.round(light * 100)}%)`;

/** The same "random" boards every time, or the floor would change with each drawing. */
function shuffled(seed: number) {
	let at = seed;
	return () => {
		at = (at * 16807) % 2147483647;
		return at / 2147483647;
	};
}

function canvasOf(pattern: Pattern) {
	const canvas = document.createElement('canvas');
	canvas.width = canvas.height = 512;
	const pen = canvas.getContext('2d');
	if (!pen) return canvas;
	const size = 512;
	pen.fillStyle = '#fff';
	pen.fillRect(0, 0, size, size);
	if (pattern === 'tiles') {
		pen.fillStyle = grey(0.78);
		pen.fillRect(0, 0, size, size);
		pen.fillStyle = grey(0.99);
		pen.fillRect(7, 7, size - 14, size - 14);
	} else if (pattern === 'doors') {
		pen.fillStyle = grey(0.62);
		pen.fillRect(0, 0, 8, size);
		pen.fillRect(size - 8, 0, 8, size);
		// The dark foot under the doors.
		pen.fillStyle = grey(0.35);
		pen.fillRect(0, size * 0.89, size, size * 0.11);
	} else {
		if (pattern === 'boards-z') {
			pen.translate(size, 0);
			pen.rotate(Math.PI / 2);
		}
		const next = shuffled(20261230);
		const [boards, high] = [8, size / 8];
		for (let row = 0; row < boards; row++) {
			const joint = ((row * 0.37 + next() * 0.2) % 1) * size;
			// One board to a row: it goes on past the edge, up to its own joint.
			pen.fillStyle = grey(0.86 + next() * 0.14);
			pen.fillRect(0, row * high, size, high);
			for (let line = 0; line < 9; line++) {
				pen.fillStyle = `rgb(0 0 0 / ${0.025 + next() * 0.05})`;
				pen.fillRect(0, (row + next()) * high, size, 1 + next() * 2);
			}
			pen.fillStyle = 'rgb(0 0 0 / 0.3)';
			pen.fillRect(0, row * high, size, 2);
			pen.fillRect(joint, row * high, 2, high);
		}
	}
	return canvas;
}

/** Makes the materials of one building at a time, and lets go of the old ones once the next is drawn. */
export class Surfaces {
	#patterns: Partial<Record<Pattern, Texture>> = {};
	#made: { material: MeshStandardMaterial; key: string; lift: number }[] = [];
	/** Of the building before, until the new one is drawn. */
	#old: MeshStandardMaterial[] = [];
	#sharp: number;

	/** `sharp`: how clear the graphics card can keep a pattern that is seen at an angle. */
	constructor(sharp: number) {
		this.#sharp = Math.min(8, sharp);
	}

	/** `key` is what its colour is set by, in `tint()`. */
	plain(key: string, lift = 1, roughness = ROUGH.matt) {
		const material = new MeshStandardMaterial({ roughness });
		this.#made.push({ material, key, lift });
		return material;
	}

	/** Colours what is built, without building it again. */
	tint(colours: Record<string, string | undefined>) {
		for (const { material, key, lift } of this.#made) {
			const colour = colours[key];
			if (!colour) continue;
			const { r, g, b } = material.color.set(colour);
			// White is kept a little darker than the paper around it, so that joints show in it.
			const cap = 1 - 0.14 * Math.max(r, g, b) ** 3;
			material.color.multiplyScalar(cap * lift);
		}
	}

	/** A pattern in its real size on a surface of so many metres. */
	patterned(
		pattern: Pattern,
		key: string,
		wide: number,
		high: number,
		lift = 1,
		roughness = ROUGH[pattern]
	) {
		const material = this.plain(key, lift * LIFTED[pattern], roughness);
		const texture = (this.#patterns[pattern] ??= new CanvasTexture(canvasOf(pattern))).clone();
		texture.colorSpace = SRGBColorSpace;
		texture.wrapS = texture.wrapT = RepeatWrapping;
		texture.anisotropy = this.#sharp;
		const [w, h] = SPAN_M[pattern];
		// Cupboards are whole doors, somewhat wider or narrower.
		if (pattern === 'doors') texture.repeat.set(Math.max(1, Math.round(wide / w)), 1);
		else texture.repeat.set(wide / w, high / h);
		material.map = texture;
		return material;
	}

	/** Boards lie along the longest side, as they mostly do. */
	floor(kind: 'wood' | 'tiles' | 'plain', key: string, wide: number, deep: number) {
		if (kind === 'plain') return this.plain(key);
		const boards = wide >= deep ? 'boards-x' : 'boards-z';
		return this.patterned(kind === 'wood' ? boards : 'tiles', key, wide, deep);
	}

	wall(kind: 'paint' | 'tiles', key: string, wide: number, high: number) {
		return kind === 'tiles'
			? this.patterned('tiles', key, wide, high, WALL_LIFT)
			: this.plain(key, WALL_LIFT);
	}

	fronts(key: string, wide: number, high: number) {
		return this.patterned('doors', key, wide, high, WALL_LIFT);
	}

	/** Before a new building. */
	clear() {
		this.#old.push(...this.#made.map(({ material }) => material));
		this.#made = [];
	}
	/**
	 * After the new building is drawn: what it has in common with the old one, the patterns and
	 * how they are shaded, then stays on the graphics card instead of being sent there again.
	 */
	letGo() {
		for (const material of this.#old) {
			material.map?.dispose();
			material.dispose();
		}
		this.#old = [];
	}
	dispose() {
		this.clear();
		this.letGo();
		for (const texture of Object.values(this.#patterns)) texture.dispose();
	}
}

/** So far in front of the wall that the two do not flicker. */
const LIFT_M = 0.004;
/** A room's own side of a wall, from the floor or from `up`. */
export function wallSide(face: WallFace, up: number, high: number, material: MeshStandardMaterial) {
	const mesh = new Mesh(PLANE, material);
	// A little past its ends, or the pale wall behind shows as a dotted line where two meet.
	mesh.scale.set(face.to - face.from + 2 * LIFT_M, high, 1);
	const [off, along] = [face.at + face.into * LIFT_M, (face.from + face.to) / 2];
	if (face.across === 'x') {
		mesh.position.set(off, up + high / 2, along);
		mesh.rotation.y = (face.into * Math.PI) / 2;
	} else {
		mesh.position.set(along, up + high / 2, off);
		mesh.rotation.y = face.into > 0 ? 0 : Math.PI;
	}
	mesh.receiveShadow = true;
	return mesh;
}
