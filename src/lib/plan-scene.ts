import {
	BoxGeometry,
	Color,
	EdgesGeometry,
	Group,
	LineSegments,
	Mesh,
	MeshLambertMaterial,
	type LineBasicMaterial,
	type Material
} from 'three';
import { cornerBoxes, isCornerSofa, type Arm } from '#lib/corner-sofa.ts';
import type { Furniture } from '#lib/furniture.ts';
import { partsOf } from '#lib/plan-model.ts';

/**
 * What the home in 3D and a photo of a room both draw with three.js (spec 7.21). Only
 * imported by `PlanModel.svelte` and `RoomPhoto.svelte`, which are loaded once a member asks.
 */

export const UNIT = new BoxGeometry(1, 1, 1);
const EDGES = new EdgesGeometry(UNIT);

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
export function pieceGroup(
	piece: Furniture,
	material: Material,
	/** Drawn along its edges, so that it shows on a floor of the same colour. */
	edge?: LineBasicMaterial,
	/** Which end of a corner sofa has its short part. */
	arm: Arm = -1
): Group {
	const group = new Group();
	group.userData = { id: piece.id, width: piece.width_cm / 100, depth: piece.depth_cm / 100 };
	for (const part of isCornerSofa(piece) ? cornerBoxes(piece, arm) : partsOf(piece)) {
		const mesh = box(part, part, material);
		if (edge) {
			const lines = new LineSegments(EDGES, edge);
			// A tap is on the piece itself.
			lines.raycast = () => {};
			mesh.add(lines);
		}
		group.add(mesh);
	}
	return group;
}
