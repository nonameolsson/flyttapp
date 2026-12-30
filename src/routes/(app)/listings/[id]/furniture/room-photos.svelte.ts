import { browser } from '$app/env';
import { resolve } from '$app/paths';
import { roomAt, type Furniture, type Place, type Point, type Room } from '#lib/furniture.ts';
import { m } from '#lib/paraglide/messages.js';
import {
	cameraFrom,
	fromWall,
	inOrder,
	isOnPhoto,
	roomLines,
	wallOf,
	type PhotoMarks,
	type Side
} from '#lib/photo-camera.ts';
import {
	keepPhotoMarks,
	parsePhotoMarks,
	photoMarksKey,
	type MarkedPhoto,
	type MarkedPhotos
} from '#lib/photo-marks.ts';
import { standsAt, type Flat } from '#lib/plan-model.ts';

export type RoomPhoto = {
	/** The viewing photo's id, or its address in the ad. */
	key: string;
	src: string;
	/** A small picture of the household's own photo; the ad's are made by `ListingPhoto`. */
	small: string | null;
	name: string;
};

const START: PhotoMarks['corners'] = [
	{ x: 0.25, y: 0.72 },
	{ x: 0.75, y: 0.72 },
	{ x: 0.25, y: 0.28 },
	{ x: 0.75, y: 0.28 }
];
/** Where the rings for the floor's edges wait until they are moved. */
const EDGES: [Point, Point] = [
	{ x: 0.1, y: 0.9 },
	{ x: 0.9, y: 0.9 }
];

/**
 * The household's furniture on a photo of a room (spec 7.21): which photo is chosen, what is
 * marked on it, and where the camera was. Shared by the photo (`RoomPhoto.svelte`) and what
 * stands under or beside it (`RoomPhotoTools.svelte`).
 */
export class RoomPhotos {
	#from;
	#kept = $state.raw<MarkedPhotos>({});
	/** Which photo is chosen. */
	key = $state<string | null>(null);
	/** The rings are shown, not the furniture. */
	marking = $state(true);
	roomIndex = $state(0);
	side = $state<Side>('up');
	corners = $state.raw(START);
	edges = $state.raw<PhotoMarks['edges']>([null, null]);
	/** Which ring the next tap moves: the corners, then the edges. */
	ring = $state(0);
	/** The photo's width over its height; null until it has loaded. */
	shape = $state<number | null>(null);
	missing = $state(false);
	/** This browser cannot draw 3D. */
	unsupported = $state(false);
	/** Showing was tried before every corner was placed. */
	hurried = $state(false);

	constructor(from: {
		listing: string;
		plan: string;
		photos: () => { own: string[]; ad: string[] };
		rooms: () => Room[];
		drawingCm: () => number | null;
		ratio: () => number | null;
		pieces: () => { piece: Furniture; place: Place }[];
	}) {
		this.#from = from;
		if (!browser) return;
		try {
			this.#kept = parsePhotoMarks(localStorage.getItem(photoMarksKey(from.listing)), Date.now());
		} catch {
			// No storage: the rings are then only kept while the page is open.
		}
	}

	readonly all = $derived.by((): RoomPhoto[] => {
		const { own, ad } = this.#from.photos();
		return [
			...own.map((photo, i) => {
				const src = resolve('/(app)/listings/[id]/photos/[photo]', {
					id: this.#from.listing,
					photo
				});
				return {
					key: photo,
					src,
					small: `${src}?size=small`,
					name: m.fit_photo_own({ n: i + 1 })
				};
			}),
			...ad.map((src, i) => ({ key: src, src, small: null, name: m.fit_photo_ad({ n: i + 1 }) }))
		];
	});
	readonly photo = $derived(this.all.find(({ key }) => key === this.key) ?? null);
	readonly rooms = $derived.by(() => this.#from.rooms());
	readonly room = $derived.by((): Room | undefined => this.rooms[this.roomIndex] ?? this.rooms[0]);
	readonly ratio = $derived.by(() => this.#from.ratio());

	/** The room in metres on the ground. */
	readonly ground = $derived.by((): Flat | null => {
		const [cm, ratio, room] = [this.#from.drawingCm(), this.ratio, this.room];
		if (!cm || !ratio || !room) return null;
		const [a, b] = [
			standsAt({ x: room.x1, y: room.y1 }, cm, ratio),
			standsAt({ x: room.x2, y: room.y2 }, cm, ratio)
		];
		return { x1: a.x, z1: a.z, x2: b.x, z2: b.z };
	});
	/** Every corner has been placed: before that, nothing can be said of them. */
	readonly placed = $derived(this.corners.every((corner, i) => corner !== START[i]));
	readonly ordered = $derived(inOrder({ corners: this.corners, edges: this.edges }));
	readonly fit = $derived.by(() =>
		this.ground && this.shape && this.placed
			? cameraFrom(
					{ corners: this.corners, edges: this.edges },
					wallOf(this.ground, this.side),
					this.shape
				)
			: null
	);
	readonly lines = $derived.by(() =>
		this.fit && this.ground && this.shape
			? roomLines(this.fit.camera, wallOf(this.ground, this.side), this.shape)
			: []
	);
	/** The furniture that stands in the room, and where it is from the marked wall. */
	readonly standing = $derived.by(() => {
		const [cm, ratio, room, ground] = [this.#from.drawingCm(), this.ratio, this.room, this.ground];
		if (!cm || !ratio || !room || !ground) return [];
		return this.#from
			.pieces()
			.filter(({ place }) => roomAt(place, this.rooms) === room)
			.map(({ piece, place }) => {
				const at = standsAt(place, cm, ratio);
				const shown =
					!!this.fit &&
					!!this.shape &&
					isOnPhoto({ piece, place, at }, ground, this.side, this.fit.camera, this.shape);
				return { piece, shown, ...fromWall(at, place.turn, ground, this.side) };
			});
	});

	pointOf(ring: number): Point {
		return ring < 4 ? this.corners[ring] : (this.edges[ring - 4] ?? EDGES[ring - 4]);
	}
	put(ring: number, to: Point) {
		this.hurried = false;
		if (ring < 4) this.corners = this.corners.with(ring, to) as PhotoMarks['corners'];
		else this.edges = this.edges.with(ring - 4, to) as PhotoMarks['edges'];
	}

	choose(key: string | null) {
		this.key = key;
		this.shape = null;
		this.missing = this.hurried = false;
		this.ring = 0;
		this.corners = START;
		this.edges = [null, null];
		this.marking = true;
		const kept: MarkedPhoto | undefined = key === null ? undefined : this.#kept[key];
		if (!kept || kept.plan !== this.#from.plan) return;
		// Rooms are known by their order, which may have changed since.
		const room = roomAt(kept.room, this.rooms);
		if (!room) return;
		this.roomIndex = this.rooms.indexOf(room);
		this.side = kept.side;
		this.corners = kept.corners;
		this.edges = kept.edges;
		this.marking = false;
	}

	/** Shows the furniture and keeps the rings; false when they are not placed yet. */
	show(): boolean {
		this.hurried = !this.placed;
		if (!this.fit || !this.key || !this.room) return false;
		this.marking = false;
		const { x1, x2, y1, y2 } = this.room;
		const { side, corners, edges } = this;
		this.#kept = {
			...this.#kept,
			[this.key]: {
				plan: this.#from.plan,
				room: { x: (x1 + x2) / 2, y: (y1 + y2) / 2 },
				side,
				corners,
				edges
			}
		};
		try {
			localStorage.setItem(
				photoMarksKey(this.#from.listing),
				keepPhotoMarks(this.#kept, Date.now())
			);
		} catch {
			// Kept while the page is open.
		}
		return true;
	}
}
