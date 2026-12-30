import { BoxGeometry, Color, Group, Mesh, MeshLambertMaterial, type Material } from 'three';
import type { Furniture } from '#lib/furniture.ts';
import { partsOf } from '#lib/plan-model.ts';

/**
 * What the home in 3D and a photo of a room both draw with three.js (spec 7.21). Only
 * imported by `PlanModel.svelte` and `RoomPhoto.svelte`, which are loaded once a member asks.
 */

export const UNIT = new BoxGeometry(1, 1, 1);

export function box(
	at: { x: number; up: number; z: number },
	size: { width: number; height: number; depth: number },
	material: Material | Material[]
) {
	const mesh = new Mesh(UNIT, material);
	mesh.scale.set(size.width, size.height, size.depth);
	mesh.position.set(at.x, at.up + size.height / 2, at.z);
	mesh.castShadow = mesh.receiveShadow = true;
	return mesh;
}

/** The colours are the same in every scheme, like the drawing's. */
export const paint = (token: string) =>
	new MeshLambertMaterial({
		color: new Color(getComputedStyle(document.documentElement).getPropertyValue(token).trim())
	});

/** A piece as boxes, standing at the middle of its group. */
export function pieceGroup(piece: Furniture, material: Material): Group {
	const group = new Group();
	group.userData = { id: piece.id, width: piece.width_cm / 100, depth: piece.depth_cm / 100 };
	for (const part of partsOf(piece)) group.add(box(part, part, material));
	return group;
}
