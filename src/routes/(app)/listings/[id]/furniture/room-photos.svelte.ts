import { armAt } from '#lib/corner-sofa.ts';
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
	SIDES,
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

/** Where the rings wait until they are moved: the wall's corners, then the floor's edges. */
const WAITING: Point[] = [
	{ x: 0.25, y: 0.72 },
	{ x: 0.75, y: 0.72 },
	{ x: 0.25, y: 0.28 },
	{ x: 0.75, y: 0.28 },
	{ x: 0.1, y: 0.9 },
	{ x: 0.9, y: 0.9 }
];
const CORNERS = 4;

/** What is asked of the member: which room and wall it is, then the rings; then the furniture. */
type Step = 'where' | 'rings' | 'shown';
/** What each ring stands for, in the same order. */
export const ringNames = () => [
	m.fit_photo_corner_floor_left(),
	m.fit_photo_corner_floor_right(),
	m.fit_photo_corner_ceiling_left(),
	m.fit_photo_corner_ceiling_right(),
	m.fit_photo_edge_left(),
	m.fit_photo_edge_right()
];
const NONE: (Point | null)[] = WAITING.map(() => null);

function draws3d(): boolean {
	const context = document.createElement('canvas').getContext('webgl2');
	context?.getExtension('WEBGL_lose_context')?.loseContext();
	return context !== null;
}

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
	#step = $state<Step>('where');
	/** Asked again when the photo's room has been removed: the rings mean nothing without it. */
	get step(): Step {
		return this.room && this.side ? this.#step : 'where';
	}
	set step(to) {
		this.#step = to;
	}
	/** The middle of the photo's room, as a place in the list changes when rooms do. */
	#roomMiddle = $state.raw<Point | null>(null);
	get roomIndex() {
		return this.room ? this.rooms.indexOf(this.room) : -1;
	}
	set roomIndex(i) {
		const { x1, x2, y1, y2 } = this.rooms[i];
		this.#roomMiddle = { x: (x1 + x2) / 2, y: (y1 + y2) / 2 };
	}
	/** The wall farthest away; null until the member has said which. */
	side = $state<Side | null>(null);
	/** Where each ring has been placed; null while it waits. */
	rings = $state.raw(NONE);
	/** How the rings were before each move, so that it can be undone. */
	#before = $state.raw<{ ring: number; rings: (Point | null)[] }[]>([]);
	/** The ring that the arrow keys are moving: every step of theirs is one move. */
	#stepped: number | null = null;
	/** A ring is on its way with the finger: what is said about it waits. */
	dragging = $state(false);
	/** Which ring the next tap places; null when a tap should move none. */
	ring = $state<number | null>(0);
	/** The photo's width over its height; null until it has loaded. */
	shape = $state<number | null>(null);
	missing = $state(false);
	/** This browser cannot draw 3D. */
	unsupported = $state(false);
	/** The device has taken the drawn furniture back, usually for want of memory. */
	lost = $state(false);
	/** Another photo was asked for, so the list of them takes the keyboard's place. */
	returned = false;
	/** How often showing was tried in vain since a ring last moved, so that why is said each time. */
	refused = $state(0);

	constructor(from: {
		listing: string;
		plan: string;
		/** Where the drawing is shown from. */
		picture: string;
		/** The drawing is shown left to right. */
		mirrored: boolean;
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

	/** The page where photos are taken during a viewing. */
	get viewing() {
		return resolve('/(app)/listings/[id]/viewing', { id: this.#from.listing });
	}
	get mirrored() {
		return this.#from.mirrored;
	}
	get picture() {
		return this.#from.picture;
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
	/** The room of a photo whose wall has been marked before; null for any other photo. */
	markedAs(key: string): string | null {
		const kept = this.#kept[key];
		if (!kept || kept.plan !== this.#from.plan) return null;
		if (kept.rings.slice(0, CORNERS).includes(null)) return null;
		return roomAt(kept.room, this.rooms)?.name ?? null;
	}
	readonly photo = $derived(this.all.find(({ key }) => key === this.key) ?? null);
	readonly rooms = $derived.by(() => this.#from.rooms());
	readonly room = $derived.by((): Room | undefined =>
		this.#roomMiddle ? (roomAt(this.#roomMiddle, this.rooms) ?? undefined) : undefined
	);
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
	/** What is marked; null until every corner is placed, as nothing can be said before that. */
	readonly marks = $derived.by((): PhotoMarks | null => {
		const [a, b, c, d, left, right] = this.rings;
		return a && b && c && d ? { corners: [a, b, c, d], edges: [left, right] } : null;
	});
	/** The corner to place next; null once all four are. */
	readonly next = $derived.by(() => {
		const i = this.rings.slice(0, CORNERS).indexOf(null);
		return i < 0 ? null : i;
	});
	/** The rings along the floor are not in the way before the wall is marked. */
	readonly asked = $derived(
		this.rings.flatMap((at, i) => (i < CORNERS || at || this.next === null ? [i] : []))
	);
	readonly ordered = $derived(this.marks !== null && inOrder(this.marks));
	readonly fit = $derived.by(() =>
		this.ground && this.side && this.shape && this.marks
			? cameraFrom(this.marks, wallOf(this.ground, this.side), this.shape)
			: null
	);
	readonly lines = $derived.by(() =>
		this.fit && this.ground && this.side && this.shape
			? roomLines(this.fit.camera, wallOf(this.ground, this.side), this.shape)
			: []
	);
	/** The furniture that stands in the room, and where it is from the marked wall. */
	readonly standing = $derived.by(() => {
		const { ratio, room, ground, side } = this;
		const cm = this.#from.drawingCm();
		if (!cm || !ratio || !room || !ground || !side) return [];
		return this.#from
			.pieces()
			.filter(({ place }) => roomAt(place, this.rooms) === room)
			.map(({ piece, place }) => {
				const at = standsAt(place, cm, ratio);
				const shown =
					!!this.fit &&
					!!this.shape &&
					isOnPhoto({ piece, place, at }, ground, side, this.fit.camera, this.shape);
				const arm = armAt(piece, place, room, cm, ratio);
				return { piece, shown, arm, ...fromWall(at, place.turn, ground, side) };
			});
	});

	pointOf(ring: number): Point {
		return this.rings[ring] ?? WAITING[ring];
	}
	/** A move of a ring begins; the arrow keys' steps in a row are one move. */
	begin(ring: number, step = false) {
		if (!step || this.#stepped !== ring) {
			this.#before = [...this.#before, { ring, rings: this.rings }];
		}
		this.#stepped = step ? ring : null;
	}
	put(ring: number, to: Point) {
		this.refused = 0;
		this.rings = this.rings.with(ring, to);
	}
	/** A ring has been let go of: the next one is in turn, and a stray tap moves none of them. */
	placed() {
		this.ring = this.next;
		this.keep();
	}
	readonly undoable = $derived(this.#before.length > 0);
	undo() {
		const last = this.#before.at(-1);
		if (!last) return;
		this.#before = this.#before.slice(0, -1);
		this.#stepped = null;
		this.refused = 0;
		this.rings = last.rings;
		this.ring = last.ring;
		this.keep();
	}
	/** An edge of the floor can be skipped, also once its ring has been placed. */
	readonly skippable = $derived(
		this.ring !== null && this.ring >= CORNERS && this.rings[this.ring] !== null
	);
	skip() {
		if (this.ring === null) return;
		this.begin(this.ring);
		this.refused = 0;
		this.rings = this.rings.with(this.ring, null);
		this.placed();
	}

	choose(key: string | null) {
		this.returned = key === null;
		this.key = key;
		this.shape = null;
		this.missing = this.lost = false;
		// Said before any ring is placed.
		this.unsupported = key !== null && !draws3d();
		this.refused = 0;
		this.ring = 0;
		this.rings = NONE;
		this.#before = [];
		this.#stepped = null;
		// Never guessed, as a wrong answer looks right; nothing to ask in a home of one room.
		this.side = null;
		if (this.rooms.length === 1) this.roomIndex = 0;
		else this.#roomMiddle = null;
		this.step = 'where';
		const kept: MarkedPhoto | undefined = key === null ? undefined : this.#kept[key];
		if (!kept || kept.plan !== this.#from.plan) return;
		if (!roomAt(kept.room, this.rooms)) return;
		this.#roomMiddle = kept.room;
		this.side = kept.side;
		this.rings = kept.rings;
		this.ring = this.next;
		this.step = kept.shown && this.marks ? 'shown' : 'rings';
	}
	/** The room and the wall are answered. */
	mark() {
		if (!this.room || !this.side) return;
		this.step = 'rings';
		this.keep();
	}
	/** The opposite wall gives the same lines and ceiling height, so only the member can tell. */
	turnRound() {
		if (!this.side) return;
		this.side = SIDES[(SIDES.indexOf(this.side) + 2) % 4];
		this.keep();
	}

	/** Shows the furniture; false when the rings do not say where it stands yet. */
	show(): boolean {
		if (!this.fit) {
			this.refused += 1;
			// The ring to look at: one that waits, or else the one that was moved last.
			this.ring = this.next ?? this.#before.at(-1)?.ring ?? null;
			return false;
		}
		this.step = 'shown';
		this.keep();
		return true;
	}

	/** Keeps what is marked on this device, also before the furniture has been shown. */
	keep() {
		if (!this.key || !this.room || !this.side || this.rings.every((ring) => ring === null)) return;
		this.roomIndex = this.rooms.indexOf(this.room);
		this.#kept = {
			...this.#kept,
			[this.key]: {
				plan: this.#from.plan,
				room: this.#roomMiddle!,
				side: this.side,
				rings: this.rings,
				shown: this.step === 'shown'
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
	}
}
