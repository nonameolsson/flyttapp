<script lang="ts">
	import AiMark from '#lib/ai-work/AiMark.svelte';
	import { onMount, tick, untrack } from 'svelte';
	import { cubicOut } from 'svelte/easing';
	import { prefersReducedMotion, Tween } from 'svelte/motion';
	import {
		Color,
		DirectionalLight,
		Group,
		AmbientLight,
		HemisphereLight,
		LineBasicMaterial,
		MeshBasicMaterial,
		type Material,
		MeshStandardMaterial,
		NeutralToneMapping,
		PerspectiveCamera,
		Raycaster,
		Scene,
		SpotLight,
		Vector2,
		Vector3,
		WebGLRenderer
	} from 'three';
	import { armAt } from '#lib/corner-sofa.ts';
	import { roomAt, type Furniture, type Place, type Room } from '#lib/furniture.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { measuredText, type CorrectedPlan } from '#lib/plan-measure.ts';
	import type { FloorKind, Kitchen, Look, Unit, WallKind } from '#lib/plan-materials.ts';
	import {
		clearOf,
		distanceTo,
		eyeIn,
		firstHeading,
		fovInside,
		hides,
		inRoom,
		isRug,
		kitchenUnits,
		leavesOf,
		PITCH,
		spotsBeside,
		spotsIn,
		standsAt,
		type Eye,
		type HomeModel,
		wallFaces,
		type HomeView
	} from '#lib/plan-model.ts';
	import type { HomeView as Around } from '#lib/outside.ts';
	import { Outdoors } from '#lib/plan-outdoors.ts';
	import { Surroundings } from '#lib/plan-surroundings.ts';
	import { isBetween, isGlass } from '#lib/plan-sun.ts';
	import { Painted } from '#lib/plan-painted.ts';
	import { box, paint, pieceGroup, UNIT } from '#lib/plan-scene.ts';
	import { shadesOf, skirtingOf } from '#lib/plan-shades.ts';
	import {
		ahead,
		alongWay,
		clearance,
		ease,
		facesWall,
		fly,
		glide,
		LOOK,
		roomUnder,
		routeTo,
		sharesOfLight,
		slide,
		standing as standingAt,
		standNear,
		tiltWithin,
		turnFrom,
		walkMs,
		type Pose,
		type Spot
	} from '#lib/plan-walk.ts';
	import { Surfaces, wallSide } from '#lib/plan-surfaces.ts';
	import {
		cutAt,
		frameOf,
		handleOf,
		isFarSide,
		leafOf,
		sillBoard,
		splitWalls,
		type OuterWalls,
		type Walls
	} from '#lib/plan-windows.ts';

	/**
	 * The home in 3D with the household's furniture (spec 7.21), from above or from inside a
	 * room. It imports three.js, so it is loaded once a member asks for it.
	 * The furniture is chosen by buttons laid over the picture, as on the drawing.
	 */
	let {
		rooms,
		home,
		drawingCm,
		ceiling,
		measured,
		ratio,
		pieces,
		sunlight,
		outside = null,
		looks,
		kitchen,
		busy = null,
		current = null,
		near = null,
		selected = $bindable(),
		view = $bindable(),
		unsupported = $bindable(),
		named = $bindable(null),
		onturn,
		ondrawing,
		locale = getLocale()
	}: {
		rooms: Room[];
		home: HomeModel | null;
		drawingCm: number;
		/** How high the ceiling is, in cm, when it is measured. */
		ceiling: number | null;
		/** Which sides of each room are measured, in the rooms' order. */
		measured: CorrectedPlan['measured'];
		ratio: number;
		pieces: { piece: Furniture; place: Place }[];
		/** The way towards the sun, how high it is and where north is (degrees); `plain` shows only north. */
		sunlight: { x: number; z: number; elevation: number; north: number; plain: boolean } | null;
		/**
		 * What is really outside the windows, from how many stairs up it is seen and where north is;
		 * without it the view is the one that the app draws for every home.
		 */
		outside?: { view: Around; floor: number; north: number } | null;
		/** What each room's floor and walls are made of, in the rooms' order; null where that is not known. */
		looks: Look[];
		kitchen: Kitchen | null;
		/** The colours are on their way, so what is shown is not how the home looks. */
		busy?: 'looks' | 'windows' | null;
		/** The room whose floor and walls are being corrected. */
		current?: number | null;
		/** The room that is being furnished: only its name is shown, and never on the furniture. */
		near?: number | null;
		selected: string | null;
		/** Where the member looks from; the page keeps it while the drawing is shown. */
		view: HomeView;
		/** This browser cannot show 3D. */
		unsupported: boolean;
		/** How many names there are to tap; null until the first picture is drawn. */
		named?: number | null;
		/** Turns a piece so many degrees; left out where nothing can be changed (a shared link). */
		onturn?: (id: string, by: number) => void;
		/** Back to the drawing; left out where there is none. */
		ondrawing?: () => void;
		/** A shared link has a language of its own. */
		locale?: ReturnType<typeof getLocale>;
	} = $props();

	/** From above the walls are cut low, so that they do not hide the rooms, but for those behind them. */
	const CUT_M = 1.1;
	/** To the ceiling, as a member measured it or as it usually is. */
	const wallM = $derived(ceiling ? ceiling / 100 : 2.4);
	/** Built-in wardrobes: almost to the ceiling, and a little lower than the walls when cut. */
	const CLOSET_CUT_M = 1.05;
	const closetM = $derived(Math.min(2.3, wallM - 0.1));
	const RAIL_M = 1;
	const doorM = $derived(Math.min(2, wallM - 0.05));
	/** The usual heights of a window's lower and upper edge. */
	const SILL_M = 0.9;
	const HANDLE_M = 1;
	const headM = $derived(Math.min(2.1, wallM - 0.05));
	/** The floors above, which shade the balcony; no one knows how many. */
	const ABOVE_M = 6;
	/** The compass; the same size however large the text is. */
	const NORTH_PX = 44;
	const FOV_ABOVE = 40;
	const ZOOM = { min: 0.25, max: 1.4, step: 1.25 };
	const TURN = Math.PI / 6;

	const LEVEL_M = 1.5;
	/** A worktop's usual height and thickness. */
	const TOP_M = { up: 0.86, high: 0.04 };

	let width = $state(0);
	let height = $state(0);
	let canvas = $state<HTMLCanvasElement>();
	/** A phone may take the picture back while the app is away; it is then drawn again. */
	let lost = $state(false);

	/** The room the member stands in; null from above. */
	const room = $derived(view.where === null ? null : (home?.floors[view.where] ?? null));
	const within = $derived(room !== null);
	/** On the way out of a room, up to where the home is seen from above. */
	let leaving = $state(false);
	/** Whether the walls stand whole. The same in every room, as the home is built again for it. */
	const inside = $derived(within || leaving);
	/** The sky and trees may be seen: in a window of this room or the next, from a balcony, or from above. */
	const isView = $derived(!!home?.lights.length);
	let waysHigh = $state(0);
	let waysWide = $state(0);
	/** A low picture has the buttons beside the home, and any other one has them at its foot. */
	const isLow = $derived(height > 0 && width / height >= 1.5);
	/** The compass has no room beside buttons at the foot, and stands above them. */
	const isTight = $derived(width < 260 && !isLow);
	const foot = $derived(height && !isLow ? waysHigh + 12 : 0);
	const side = $derived(isLow ? waysWide + 12 : 0);
	/** Names keep clear of the compass too. */
	const namesFoot = $derived(foot + (sunlight && isTight ? NORTH_PX + 8 : 0));

	/** What an enlarged home is seen around. It glides there, but follows two fingers at once. */
	const middle = $derived(
		home
			? { x: (home.bounds.x1 + home.bounds.x2) / 2, z: (home.bounds.z1 + home.bounds.z2) / 2 }
			: { x: 0, z: 0 }
	);
	const target = new Tween(
		untrack(() => view.at ?? middle),
		{ easing: cubicOut }
	);
	let byHand = false;
	$effect(() => {
		const duration = byHand || prefersReducedMotion.current ? 0 : 250;
		void target.set({ ...(view.at ?? middle) }, { duration });
	});

	/** The names that can be tapped: the rooms from above, and what is through each door inside. */
	type Name = { key: string; to: number; name: string; door?: { x: number; z: number } };
	const names = $derived.by((): Name[] => {
		if (!home) return [];
		const { where } = view;
		if (where === null) {
			const all = home.floors.map(({ name }, to) => ({ key: `room-${to}`, to, name }));
			return near === null ? all : all.filter(({ to }) => to === near);
		}
		return home.ways.flatMap(({ rooms: [a, b], x, z }, i) => {
			if (a !== where && b !== where) return [];
			const to = a === where ? b : a;
			return [{ key: `way-${i}`, to, name: rooms[to].name, door: { x, z } }];
		});
	});

	/** `edge` is the side to turn to for a door that is not in the picture. */
	type Mark = { left: number; top: number; near: number; edge?: 'left' | 'right' };
	/** Where the names and the buttons are on the picture, as it was last drawn. */
	let marks = $state<{ names: Record<string, Mark>; pieces: Record<string, Mark> }>({
		names: {},
		pieces: {}
	});

	const scene = new Scene();
	const camera = new PerspectiveCamera(FOV_ABOVE, 1, 0.05, 200);
	const building = new Group();
	const furniture = new Group();
	// Together they add up to π straight from above, so that a floor gets the colour it was given.
	const PLAIN = { sun: 1, sky: 0.8, all: 1.41 };
	/** In a room most of the light comes from its windows, by the lamps in them. */
	const INDOORS = { sun: 0.25, sky: 1, all: 1.25 };
	const sun = new DirectionalLight(0xffffff, PLAIN.sun);
	const sky = new HemisphereLight(0xffffff, 0xe4ddd2, PLAIN.sky);
	const all = new AmbientLight(0xffffff, PLAIN.all);
	/**
	 * The daylight from the windows of the room that one stands in. Always as many, and dark when
	 * they are not needed: with another number the graphics card must prepare everything again.
	 */
	const LAMP = { perM2: 1.9, colour: 0xfffaf0, behindM: 0.25, wide: 1.35, fades: 1.6 };
	const lamps = Array.from({ length: 4 }, () => {
		const lamp = new SpotLight(LAMP.colour, 0, 0, LAMP.wide, 1, LAMP.fades);
		scene.add(lamp, lamp.target);
		return lamp;
	});
	/** The whole home as the sun meets it: the walls seen from above are cut, and it has no roof. */
	const shade = new Group();
	/** The shadow under each piece, in the same order. */
	const under = new Group();
	/** What keeps its height while the walls grow around it on the way into a room. */
	const fitted = new Group();
	scene.add(building, fitted, shade, furniture, under, sun, sun.target, sky, all);
	let renderer: WebGLRenderer | undefined;
	/** The shadows are drawn again only when something that throws one has changed. */
	const reshade = () => {
		if (renderer) renderer.shadowMap.needsUpdate = true;
	};

	/** Drawn behind the rooms' floors, which it lies under the edges of. */
	const UNDER = { polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 };
	let paints: Record<
		| 'floor'
		| 'unknown'
		| 'sill'
		| 'outside'
		| 'wall'
		| 'top'
		| 'closet'
		| 'piece'
		| 'chosen'
		| 'glass'
		| 'skirting',
		MeshStandardMaterial
	>;
	/** Seen against the light, so they are the same whichever way they face the sun. */
	let whites: Record<'ceiling' | 'frame' | 'shade', MeshBasicMaterial>;
	let outdoors: Outdoors;
	/** Throws a shadow and is not seen. */
	const unseen = new MeshBasicMaterial({ colorWrite: false, depthWrite: false });

	let edge: LineBasicMaterial;
	let painted: Painted;
	let surfaces: Surfaces;
	/** What everything is made of, apart from its colour. The home is built again only for this. */
	const kinds = $derived(
		JSON.stringify(looks.map(({ floor, wall }) => [floor?.kind ?? null, wall?.kind ?? null]))
	);
	const made = $derived(JSON.parse(kinds) as [FloorKind | null, WallKind | null][]);
	const unitsKey = $derived(JSON.stringify(kitchen?.units ?? []));
	const units = $derived(JSON.parse(unitsKey) as Unit[]);
	/** Beside rooms that look like the photos, one that nobody has seen must not seem to. */
	const isSomeKnown = $derived(made.some(([floor, wall]) => floor || wall));
	const isUnknown = (room: number) => isSomeKnown && !made[room]?.[0] && !made[room]?.[1];

	type Ground = { x1: number; z1: number; x2: number; z2: number };
	const standing = (
		{ x1, x2, z1, z2 }: Ground,
		up: number,
		high: number,
		material: Material | Material[]
	) =>
		box(
			{ x: (x1 + x2) / 2, up, z: (z1 + z2) / 2 },
			{ width: x2 - x1, height: high, depth: z2 - z1 },
			material
		);

	function ground(area: Ground, material: MeshStandardMaterial) {
		const mesh = standing(area, -0.1, 0.1, material);
		// Its sides would draw lines where two floors meet.
		mesh.castShadow = false;
		return mesh;
	}

	/** A dark frame around a door, or an opening towards a wall of the same shade is not seen. */
	function frame(hole: Ground & { across: 'x' | 'z' }, from: number, to: number, into: Group) {
		const wide = 0.05;
		const out = 0.012;
		const edge = {
			x1: hole.x1 - out,
			x2: hole.x2 + out,
			z1: hole.z1 - out,
			z2: hole.z2 + out
		};
		const posts =
			hole.across === 'x'
				? [
						{ ...edge, z2: hole.z1 + wide },
						{ ...edge, z1: hole.z2 - wide }
					]
				: [
						{ ...edge, x2: hole.x1 + wide },
						{ ...edge, x1: hole.x2 - wide }
					];
		for (const post of posts) into.add(standing(post, from, to - from, paints.top));
		into.add(standing(edge, to - wide, wide * 1.4, paints.top));
	}

	function pane(area: Ground, from: number, to: number, into: Group) {
		const mesh = standing(area, from, to - from, paints.glass);
		mesh.castShadow = mesh.receiveShadow = false;
		into.add(mesh);
	}

	/**
	 * A window's frame with the sashes, and a sill where it is known which side is indoors. Cut with
	 * its wall from above, so that it is seen to be the same thing there as where the wall is whole.
	 */
	function fitWindow(hole: Ground & { across: 'x' | 'z' }, whole: boolean, into: Group) {
		const { frame: white, shade } = whites;
		const out = wayOutOf(hole);
		const parts = cutAt(frameOf(hole, SILL_M, headM), whole ? headM : CUT_M);
		if (out) parts.push(sillBoard(hole, out, SILL_M));
		// Its sides are darker than what faces the room, or the bars would be one white patch.
		const faces =
			hole.across === 'x'
				? [white, white, white, shade, shade, shade]
				: [shade, shade, white, shade, white, white];
		for (const { from, to, ...area } of parts) {
			const mesh = standing(area, from, to - from, faces);
			mesh.castShadow = mesh.receiveShadow = false;
			into.add(mesh);
		}
	}
	/** The front door, and any other that has no room or balcony on one side. */
	const leadsOut = (door: Ground) =>
		!!home?.passages.some(
			({ rooms, ...at }) =>
				rooms.includes(null) &&
				at.x1 < door.x2 &&
				at.x2 > door.x1 &&
				at.z1 < door.z2 &&
				at.z2 > door.z1
		);
	const wayOutOf = (hole: Ground) =>
		home?.lights.find(
			(light) =>
				light.x1 < hole.x2 && light.x2 > hole.x1 && light.z1 < hole.z2 && light.z2 > hole.z1
		)?.into[0]?.out;

	/** Every rectangle of floor, with the room it belongs to. */
	const areas = $derived(
		home ? [...home.floors.map((floor, room) => ({ ...floor, room })), ...home.extras] : []
	);

	/** A door's floor goes on from a room beside it, or is plain where neither is known. */
	function sillOf(door: Ground): MeshStandardMaterial {
		const near = 0.05;
		const beside = areas.find(
			(area) =>
				made[area.room]?.[0] &&
				!home?.floors[area.room].outside &&
				area.x1 < door.x2 + near &&
				area.x2 > door.x1 - near &&
				area.z1 < door.z2 + near &&
				area.z2 > door.z1 - near
		);
		const kind = beside && made[beside.room][0];
		if (!kind) return isSomeKnown ? paints.unknown : paints.sill;
		const [wide, deep] = [door.x2 - door.x1, door.z2 - door.z1];
		return Object.assign(surfaces.floor(kind, `floor ${beside.room}`, wide, deep), UNDER);
	}

	/** Over the walls, each room's own colour on its side of them. */
	function paintWalls(part: Walls, whole: boolean, into: Group) {
		if (!home) return;
		for (const face of wallFaces({ ...home, ...part })) {
			const kind = made[face.room]?.[1];
			const isAbove = face.part === 'door' || face.part === 'head';
			if (!kind || home.floors[face.room].outside || (isAbove && !whole)) continue;
			const up = face.part === 'door' ? doorM : face.part === 'head' ? headM : 0;
			const high = (face.part === 'sill' ? SILL_M : whole ? wallM : CUT_M) - up;
			const material = surfaces.wall(kind, `wall ${face.room}`, face.to - face.from, high);
			into.add(wallSide(face, up, high, material));
		}
	}

	/** Some of the walls with their windows and what is over their doors, whole or cut low. */
	function raise(part: Walls, whole: boolean, into: Group) {
		const { wall, top } = paints;
		// The cut through a wall is dark, as walls are on the drawing.
		const cut = [wall, wall, inside ? wall : top, wall, wall, wall];
		paintWalls(part, whole, into);
		for (const { rail, ...area } of part.walls) {
			const high = rail ? RAIL_M : whole ? wallM : CUT_M;
			into.add(standing(area, -0.1, high + 0.1, cut));
		}
		for (const door of part.doors) {
			// Nothing is known of what is behind a door out of the home, so it is closed.
			if (leadsOut(door)) {
				const leaf = leafOf(door);
				into.add(standing(leaf, 0, whole ? doorM : CUT_M, paints.closet));
				if (whole) into.add(standing(handleOf(leaf), HANDLE_M, 0.03, top));
			}
			if (!whole) continue;
			into.add(standing(door, doorM, wallM - doorM, cut));
			frame(door, 0, doorM, into);
		}
		for (const hole of part.windows) {
			into.add(standing(hole, -0.1, SILL_M + 0.1, wall));
			fitWindow(hole, whole, into);
			if (whole) into.add(standing(hole, headM, wallM - headM, cut));
			else pane(hole, SILL_M, CUT_M, into);
		}
	}

	/** The outer walls as they are on the near side of the home and on the far side; one of them shows. */
	let sides: { away: OuterWalls['away']; near: Group; far: Group; panes: Group[] }[] = [];
	function raiseSides(outer: OuterWalls[]) {
		sides = outer.map((side) => {
			const [near, far] = [new Group(), new Group()];
			raise(side, false, near);
			raise(side, true, far);
			const panes = side.windows.flatMap((hole) => {
				const out = side.away[hole.across];
				return out ? [new Group().add(outdoors.inWindow(hole, out, SILL_M, headM))] : [];
			});
			if (panes.length > 0) far.add(...panes);
			// The shadows stay as they are while the home turns, as of low walls all around.
			for (const group of [near, far]) for (const one of group.children) one.castShadow = false;
			for (const area of side.walls) building.add(standing(area, 0, CUT_M, unseen));
			for (const area of side.windows) building.add(standing(area, 0, SILL_M, unseen));
			building.add(near, far);
			return { away: side.away, near, far, panes };
		});
	}

	/** Where little light gets, and the skirting boards, on every wall that rooms have. */
	function paintShades() {
		if (!home) return;
		const { floors } = home;
		const faces = wallFaces(home).filter(({ room }) => !floors[room].outside);
		fitted.add(...painted.edges(shadesOf(faces, inside ? wallM : null)));
		if (!inside) return;
		for (const face of faces) {
			// Tiles go all the way down.
			const board = made[face.room]?.[1] === 'tiles' ? null : skirtingOf(face);
			if (board) fitted.add(standing(board, 0, board.high, paints.skirting));
		}
	}

	function fitKitchen() {
		if (!home || units.length === 0) return;
		const top = surfaces.plain('top');
		for (const unit of kitchenUnits(units, home, drawingCm, ratio)) {
			const [wide, deep] = [unit.x2 - unit.x1, unit.z2 - unit.z1];
			const [front, side] = [wide, deep].map((long) => surfaces.fronts('fronts', long, TOP_M.up));
			fitted.add(standing(unit, 0, TOP_M.up, [side, side, top, top, front, front]));
			fitted.add(standing(unit, TOP_M.up, TOP_M.high, top), painted.under(unit));
		}
	}

	function tint() {
		const colours: Record<string, string | undefined> = {
			fronts: kitchen?.fronts,
			top: kitchen?.top
		};
		for (const [i, { floor, wall }] of looks.entries()) {
			colours[`floor ${i}`] = floor?.colour;
			colours[`wall ${i}`] = wall?.colour;
		}
		surfaces.tint(colours);
	}

	/**
	 * On the way in the walls grow from what was seen from above: those on the far side stand whole
	 * already. They are put away on arrival for walls in one piece, where no joint can show.
	 */
	let rising: { away: OuterWalls['away'] | null; group: Group }[] = [];
	let arrived: Group | null = null;
	let closets = new Group();
	let ceilings = new Group();
	let isUnderCeiling = false;
	function raiseAll(all: HomeModel) {
		const { inner, outer } = splitWalls(all, wallM);
		arrived = new Group();
		raise(all, true, arrived);
		rising = [{ ...inner, away: null }, ...outer].map(({ away, ...part }) => {
			const group = new Group();
			raise(part, true, group);
			return { away, group };
		});
		building.add(arrived, ...rising.map(({ group }) => group));
	}
	/** What stands, and how high, this far into the home. */
	function grow({ in: share, y }: Pose) {
		const isIn = share === 1;
		const part = (CUT_M + (wallM - CUT_M) * share) / wallM;
		if (arrived) arrived.visible = isIn;
		for (const { away, group } of rising) {
			group.visible = !isIn;
			group.scale.y = away && isFarSide(away, view.above) ? 1 : part;
		}
		closets.scale.y = inside ? part : 1;
		// Neither hides the home nor stands around it until one is under the ceiling.
		isUnderCeiling = inside && y < wallM;
		ceilings.visible = isUnderCeiling;
		// Where the walls are not yet, a shadow would hang in the air.
		painted.showOnWalls(Math.max(0, share * 5 - 4));
		for (const { away, near, far } of sides) {
			far.visible = isFarSide(away, view.heading);
			near.visible = !far.visible;
		}
	}

	function build() {
		building.clear();
		fitted.clear();
		surfaces.clear();
		[sides, rising, arrived] = [[], [], null];
		[closets, ceilings] = [new Group(), new Group()];
		building.add(closets, ceilings);
		reshade();
		if (!home) return;
		const { floor, outside, top } = paints;
		for (const { room, ...area } of areas) {
			const kind = made[room]?.[0];
			const [wide, deep] = [area.x2 - area.x1, area.z2 - area.z1];
			const seen = kind
				? surfaces.floor(kind, `floor ${room}`, wide, deep)
				: isSomeKnown
					? paints.unknown
					: floor;
			building.add(ground(area, home.floors[room].outside ? outside : seen));
			if (!inside || home.floors[room].outside) continue;
			const over = standing(area, wallM, 0.02, whites.ceiling);
			over.castShadow = over.receiveShadow = false;
			ceilings.add(over);
		}
		if (inside) raiseAll(home);
		else {
			const { inner, outer } = splitWalls(home, wallM);
			raise(inner, false, building);
			raiseSides(outer);
		}
		paintShades();
		fitKitchen();
		const tall = inside ? closetM : CLOSET_CUT_M;
		for (const wardrobe of home.wardrobes) {
			closets.add(standing(wardrobe, 0, tall, paints.closet));
			fitted.add(painted.under(wardrobe));
			// The lines between its doors go on over its top, so that they show from above too.
			for (const line of leavesOf(wardrobe)) closets.add(standing(line, 0.05, tall - 0.05, top));
		}
		for (const door of home.doors) {
			// Some way in on the rooms' floors, or the background shows as a line between them.
			const under = 0.03;
			const along = door.across === 'x' ? { x: under, z: 0 } : { x: 0, z: under };
			const area = {
				x1: door.x1 - along.x,
				x2: door.x2 + along.x,
				z1: door.z1 - along.z,
				z2: door.z2 + along.z
			};
			building.add(ground(area, sillOf(door)));
		}
	}

	/** The room whose light it is, also in a doorway and on the way out. */
	let litRoom: number | null = null;
	/**
	 * The daylight where the eye is: through the largest windows of the room, and in a doorway as
	 * much from either side, so that the light changes little by little on a walk.
	 */
	function light(pose: Pose) {
		if (!home) return;
		const { floors, lights, doors } = home;
		const here = pose.in < 1 ? null : roomUnder(home, pose);
		litRoom = here ?? view.where ?? litRoom;
		const shares = litRoom === null ? [] : sharesOfLight(home, litRoom, pose.in < 1 ? null : pose);
		const shareOf = (room: number) =>
			pose.in * (shares.find((share) => share.room === room)?.share ?? 0);
		const isSunny = !!sunlight && !sunlight.plain;
		if (!isSunny) {
			const indoors = shares
				.filter(({ room }) => floors[room] && !floors[room].outside)
				.reduce((sum, { room }) => sum + shareOf(room), 0);
			const between = (from: number, to: number) => from + (to - from) * indoors;
			sun.intensity = between(PLAIN.sun, INDOORS.sun);
			sky.intensity = between(PLAIN.sky, INDOORS.sky);
			all.intensity = between(PLAIN.all, INDOORS.all);
		}
		const brightest = lights
			.flatMap((hole) => {
				const isDoor = doors.some(
					(door) => door.x1 < hole.x2 && door.x2 > hole.x1 && door.z1 < hole.z2 && door.z2 > hole.z1
				);
				const wide = hole.across === 'x' ? hole.z2 - hole.z1 : hole.x2 - hole.x1;
				const [from, to] = isDoor ? [0, doorM] : [SILL_M, headM];
				const size = wide * (to - from);
				return hole.into.map(({ room, out }) => ({
					...hole,
					out,
					up: (from + to) / 2,
					strong: LAMP.perM2 * size * shareOf(room) * (isSunny ? 0.4 : 1)
				}));
			})
			.filter(({ strong }) => strong > 0)
			.sort((a, b) => b.strong - a.strong);
		for (const [i, lamp] of lamps.entries()) {
			const from = brightest[i];
			lamp.intensity = from?.strong ?? 0;
			if (!from) continue;
			const [x, z] = [(from.x1 + from.x2) / 2, (from.z1 + from.z2) / 2];
			const way = from.across === 'x' ? { x: from.out, z: 0 } : { x: 0, z: from.out };
			lamp.position.set(x + way.x * LAMP.behindM, from.up, z + way.z * LAMP.behindM);
			lamp.target.position.set(x - way.x * 2, from.up - 0.6, z - way.z * 2);
		}
	}

	/** What stands in the sun's way, whole, and the light itself. */
	function shine() {
		shade.clear();
		reshade();
		if (!home) return;
		const { x1, x2, z1, z2 } = home.bounds;
		const [x, z, reach] = [(x1 + x2) / 2, (z1 + z2) / 2, Math.hypot(x2 - x1, z2 - z1) / 2 + 1];
		sun.target.position.set(x, 0, z);
		sun.position.set(x - reach * 0.6, reach * 2, z + reach * 0.5);
		sun.color.set(0xffffff);
		if (sunlight && !sunlight.plain) {
			const up = Math.sin((sunlight.elevation * Math.PI) / 180);
			const flat = Math.cos((sunlight.elevation * Math.PI) / 180);
			const far = reach * 2;
			sun.position.set(x + sunlight.x * flat * far, up * far, z + sunlight.z * flat * far);
			// Low sun is warm, and is made stronger, or a floor that it only grazes shows nothing.
			sun.color.set(0xffb45e).lerp(new Color(0xfff3d6), Math.min(1, sunlight.elevation / 25));
			sun.intensity = Math.min(9, 3 / up);
			sky.intensity = 1.8;
			all.intensity = 0;
			// A little larger, or the light leaks through where two boxes meet.
			const more = 0.02;
			const stands = ({ x1, x2, z1, z2 }: Ground, from: number, to: number) => {
				const area = { x1: x1 - more, x2: x2 + more, z1: z1 - more, z2: z2 + more };
				shade.add(standing(area, from, to - from, unseen));
			};
			for (const { rail, ...area } of home.walls) if (!rail) stands(area, 0, wallM);
			for (const door of home.doors) if (leadsOut(door)) stands(door, 0, doorM);
			for (const hole of home.windows) {
				stands(hole, 0, SILL_M);
				stands(hole, headM, wallM);
			}
			// The front door is shut; those between rooms are open, and a balcony's is of glass.
			for (const door of home.doors)
				stands(door, isGlass(home, door) || isBetween(home, door) ? doorM : 0, wallM);
			for (const { x1, x2, z1, z2 } of [
				...home.floors.filter(({ outside }) => !outside),
				...home.extras.filter(({ room }) => !home.floors[room].outside)
			]) {
				const wall = 0.15;
				stands(
					{ x1: x1 - wall, x2: x2 + wall, z1: z1 - wall, z2: z2 + wall },
					wallM,
					wallM + ABOVE_M
				);
			}
		}
		sun.castShadow = true;
		sun.shadow.mapSize.set(2048, 2048);
		sun.shadow.normalBias = 0.03;
		Object.assign(sun.shadow.camera, {
			left: -reach,
			right: reach,
			top: reach,
			bottom: -reach,
			near: 0.1,
			far: reach * 4
		});
		sun.shadow.camera.updateProjectionMatrix();
	}

	function furnish() {
		furniture.clear();
		under.clear();
		reshade();
		for (const { piece, place } of pieces) {
			const arm = armAt(piece, place, roomAt(place, rooms), drawingCm, ratio);
			const paint = selected === piece.id ? paints.chosen : paints.piece;
			// From above a piece is small, and its edges tell a sofa from a bed.
			const group = pieceGroup(piece, paint, inside ? undefined : edge, arm);
			const { x, z } = standsAt(place, drawingCm, ratio);
			group.position.set(x, 0, z);
			group.rotation.y = (-place.turn * Math.PI) / 180;
			furniture.add(group);
			const [w, d] = [piece.width_cm / 200, piece.depth_cm / 200];
			const shadow = painted.under(
				{ x1: x - w, x2: x + w, z1: z - d, z2: z + d },
				group.rotation.y
			);
			if (isRug(piece.name)) shadow.scale.setScalar(0);
			under.add(shadow);
		}
	}

	/** Built once for a home, and only when someone goes into a room; it takes a moment on a phone. */
	let surroundings = $state.raw<Surroundings | null>(null);
	const around = $derived(outside?.view ?? null);
	$effect(() => {
		if (!ready || !around || !inside) return;
		const built = new Surroundings(around);
		surroundings = built;
		return () => {
			surroundings = null;
			built.dispose();
		};
	});

	/** What is outside is a picture of its own, and the home is drawn over it. */
	function draw() {
		if (!renderer) return;
		scene.background = home && isUnderCeiling && !surroundings ? outdoors.around : null;
		if (isUnderCeiling && surroundings && outside) {
			const { scene: map, camera: eye } = surroundings.seenBy(camera, { ...outside, middle });
			renderer.render(map, eye);
			renderer.autoClear = false;
			renderer.clearDepth();
		}
		renderer.render(scene, camera);
		renderer.autoClear = true;
	}

	/** Metres on the ground per pixel in the middle of the picture. */
	let perPx = 0;
	/** What is seen from where the member is, once they have come there. */
	function poseOf(): Pose | null {
		if (!home) return null;
		const { heading, zoom, spot, tilt } = view;
		if (room) {
			const isThere = spot && clearance(home, spot) > 0;
			const at = isThere ? spot : eyeIn(clearOf(room, home.wardrobes), heading);
			return standingAt(at, heading, tilt ?? 0, fovInside(width / height));
		}
		const { x, z } = target.current;
		const [dx, dz] = [Math.sin(heading), -Math.cos(heading)];
		const free = (height - foot) / height;
		const aspect = (width - side) / height;
		const far = distanceTo(home.bounds, heading, CUT_M, FOV_ABOVE, aspect, free, wallM) * zoom;
		const flat = Math.cos(PITCH) * far;
		perPx = (2 * far * Math.tan((FOV_ABOVE * Math.PI) / 360)) / height;
		const at = { x: x - dx * flat, y: Math.sin(PITCH) * far, z: z - dz * flat };
		return { ...at, heading, pitch: -PITCH, fov: FOV_ABOVE, in: 0 };
	}

	/** On the way from one view to another: what is seen at each share of it. */
	type Motion = {
		kind: 'glide' | 'fly' | 'walk';
		ms: number;
		start: number | null;
		at: (share: number) => Pose | null;
	};
	let motion: Motion | null = null;
	/** Names and buttons are put away while walking, as they would fly across the picture. */
	let moving = $state<'fly' | 'walk' | null>(null);
	/** Asks for one more picture. */
	let beat = $state(0);
	const again = () => untrack(() => beat++);
	/** What was last drawn. */
	let seen: Pose | null = null;

	function play(kind: Motion['kind'], ms: number, at: Motion['at']) {
		// Counted from the first picture, as the home may have to be built for it.
		motion = { kind, ms, start: null, at };
		moving = kind === 'glide' ? null : kind;
		again();
	}
	function arrive() {
		if (motion?.kind === 'fly') reshade();
		motion = null;
		moving = null;
		leaving = false;
	}
	/** The view follows at once what was changed in it, or glides there. */
	function glideOn() {
		const from = seen;
		if (!from || prefersReducedMotion.current || (motion && motion.kind !== 'glide')) return;
		play('glide', 260, (share) => {
			const to = poseOf();
			return to && glide(from, to, share);
		});
	}
	/** Where there is no way to walk, the new view comes up instead of only being there. */
	const fade = () => canvas?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220 });
	/** Stops a walk where it is, so that the member can go on from there. */
	function halt() {
		if (!motion || motion.kind === 'fly' || !within || !seen || !home) return;
		if (motion.kind === 'walk' || view.spot) view.spot = { x: seen.x, z: seen.z };
		view.heading = seen.heading;
		view.tilt = seen.pitch - LOOK;
		enter(roomUnder(home, seen));
		arrive();
	}

	function aim(now: number) {
		if (motion) motion.start ??= now;
		const share = motion ? Math.min(1, (now - motion.start!) / motion.ms) : 1;
		const pose = (motion ? motion.at(share) : null) ?? poseOf();
		if (!pose || !home) return;
		seen = pose;
		camera.aspect = width / height;
		camera.fov = pose.fov;
		camera.position.set(pose.x, pose.y, pose.z);
		const flat = Math.cos(pose.pitch);
		camera.lookAt(
			pose.x + Math.sin(pose.heading) * flat,
			pose.y + Math.sin(pose.pitch),
			pose.z - Math.cos(pose.heading) * flat
		);
		const out = (1 - pose.in) / 2;
		camera.setViewOffset(width, height, side * out, foot * out, width, height);
		grow(pose);
		light(pose);
		camera.updateProjectionMatrix();
		camera.updateMatrixWorld();
		// A piece that the member would stand inside is left out while they do.
		for (const [i, group] of furniture.children.entries()) {
			const { width: w, depth: d } = group.userData as { width: number; depth: number };
			group.updateMatrixWorld();
			const eye = group.worldToLocal(camera.position.clone());
			const visible =
				pose.in < 1 || Math.abs(eye.x) > w / 2 + 0.15 || Math.abs(eye.z) > d / 2 + 0.15;
			if (visible !== group.visible) reshade();
			group.visible = under.children[i].visible = visible;
		}
		if (!motion) return;
		if (share === 1) arrive();
		again();
	}

	const point = new Vector3();
	function markAt(x: number, y: number, z: number): Mark | null {
		const near = point.set(x, y, z).distanceTo(camera.position);
		point.project(camera);
		if (point.z > 1 || Math.abs(point.x) > 1 || Math.abs(point.y) > 1) return null;
		return { left: (point.x + 1) * 50, top: (1 - point.y) * 50, near };
	}

	const stageAt = <T extends HTMLElement>(selector: string) =>
		canvas?.parentElement?.querySelector<T>(selector) ?? null;
	const nameTag = (key: string) => stageAt(`[data-name="${key}"] span`);

	/** A part of the picture, in pixels. */
	type Patch = { x1: number; y1: number; x2: number; y2: number };
	const meets = (a: Patch, b: Patch) => a.x1 < b.x2 && b.x1 < a.x2 && a.y1 < b.y2 && b.y1 < a.y2;
	const shared = (a: Patch, b: Patch) =>
		Math.max(0, Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1)) *
		Math.max(0, Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1));
	const patchAt = ({ left, top }: Mark, tag: HTMLElement): Patch => {
		const [x, y] = [(left / 100) * width, (top / 100) * height];
		const [w, h] = [tag.offsetWidth / 2 + 2, tag.offsetHeight / 2 + 2];
		return { x1: x - w, x2: x + w, y1: y - h, y2: y + h };
	};
	/** Moves a mark so that all of what stands there is in the picture. */
	function keptIn(at: Mark, wide: number, high: number): Mark {
		const kept = (share: number, half: number, size: number) =>
			(Math.min(size - half, Math.max(half, (share / 100) * size)) / size) * 100;
		return { ...at, left: kept(at.left, wide / 2, width), top: kept(at.top, high / 2, height) };
	}

	const ray = new Raycaster();
	/** What is on the ground under a point of the picture. */
	function groundAt(x: number, y: number) {
		ray.setFromCamera(new Vector2((x / width) * 2 - 1, 1 - (y / height) * 2), camera);
		const { origin, direction } = ray.ray;
		const far = -origin.y / direction.y;
		return { x: origin.x + direction.x * far, z: origin.z + direction.z * far };
	}
	const corners = ({ x1, x2, y1, y2 }: Patch) => [
		groundAt(x1, y1),
		groundAt(x2, y1),
		groundAt(x1, y2),
		groundAt(x2, y2)
	];
	const isOn = (area: Ground) => (at: { x: number; z: number }) =>
		at.x > area.x1 && at.x < area.x2 && at.z > area.z1 && at.z < area.z2;

	/** The part of the picture that a piece covers. */
	function covered(group: Group): Patch {
		const patch = { x1: Infinity, y1: Infinity, x2: -Infinity, y2: -Infinity };
		for (const part of group.children) {
			for (const x of [-0.5, 0.5]) {
				for (const y of [-0.5, 0.5]) {
					for (const z of [-0.5, 0.5]) {
						part.localToWorld(point.set(x, y, z)).project(camera);
						const [left, top] = [((point.x + 1) / 2) * width, ((1 - point.y) / 2) * height];
						patch.x1 = Math.min(patch.x1, left);
						patch.x2 = Math.max(patch.x2, left);
						patch.y1 = Math.min(patch.y1, top);
						patch.y2 = Math.max(patch.y2, top);
					}
				}
			}
		}
		return patch;
	}

	/** Which of its places each name last had, so that it stays there while the home turns. */
	const kept: Record<string, number> = {};
	/** Names from above: on free floor, else over furniture, else outside the home, else not at all. */
	function placeNames(taken: Patch[]): Record<string, Mark> {
		if (!home) return {};
		const placed: Record<string, Mark> = {};
		furniture.updateMatrixWorld(true);
		const pieceParts = (furniture.children as Group[]).map(covered);
		const panesSeen = sides.flatMap(({ far, panes }) => (far.visible ? panes.map(covered) : []));
		for (const { key, to } of names) {
			const tag = nameTag(key);
			if (!tag) continue;
			const area = home.floors[to];
			const free = (spot: { x: number; z: number }, fits: (patch: Patch) => boolean) => {
				const at = markAt(spot.x, 0, spot.z);
				if (!at) return null;
				const patch = patchAt(at, tag);
				const isShown =
					patch.x1 >= 0 &&
					patch.x2 <= width - side &&
					patch.y1 >= 0 &&
					patch.y2 <= height - namesFoot;
				return isShown && !taken.some((other) => meets(patch, other)) && fits(patch)
					? { at, patch }
					: null;
			};
			const { wardrobes: closets } = home;
			const walls = [...home.walls, ...home.windows.map((hole) => ({ ...hole, rail: false }))];
			const isSeen = (at: { x: number; z: number }) =>
				!walls.some((wall) => hides(wall, wall.rail ? RAIL_M : CUT_M, camera.position, at)) &&
				!closets.some((closet) => hides(closet, CLOSET_CUT_M, camera.position, at));
			const onFloor = (patch: Patch) => {
				const points = corners(patch);
				return points.every(isOn(area)) && points.every(isSeen);
			};
			const overFurniture = (patch: Patch) =>
				pieceParts.reduce((sum, other) => sum + shared(patch, other), 0);
			const spots = spotsIn(area);
			const order = [kept[key] ?? 0, ...spots.keys()];
			let found: ReturnType<typeof free> = null;
			for (const i of order) {
				found = free(spots[i], (patch) => onFloor(patch) && overFurniture(patch) === 0);
				if (!found) continue;
				kept[key] = i;
				break;
			}
			// Where it covers as little of the furniture as can be.
			let least = Infinity;
			for (const spot of found || near !== null ? [] : spots) {
				const next = free(spot, onFloor);
				const over = next ? overFurniture(next.patch) : Infinity;
				if (over < least) [found, least] = [next, over];
			}
			const clear = (patch: Patch) =>
				!home?.floors.some((floor) => corners(patch).some(isOn(floor)));
			// A whole window stays in sight if the room's name has anywhere else to be: partly over
			// the room's own wall, or outside the home beside the room.
			const offWindows = (patch: Patch) => !panesSeen.some((pane) => meets(patch, pane));
			const offOthers = (patch: Patch) =>
				!home?.floors.some((floor, i) => i !== to && corners(patch).some(isOn(floor)));
			const within = found || near !== null ? [] : spots.filter(isSeen);
			for (const spot of within)
				found ??= free(spot, (patch) => offOthers(patch) && offWindows(patch));
			const beside = found || near !== null ? [] : spotsBeside(area, home.floors);
			for (const spot of beside)
				if (spot.isNearest) found ??= free(spot, (patch) => clear(patch) && offWindows(patch));
			for (const spot of beside) found ??= free(spot, clear);
			if (!found) continue;
			placed[key] = found.at;
			taken.push(found.patch);
		}
		return placed;
	}

	/** The buttons that turn and zoom, in the picture's lower right corner. */
	const buttons: Patch = $derived({
		x1: width - waysWide - 8,
		x2: width,
		y1: height - waysHigh - 8,
		y2: height
	});
	/** A room that is not a rectangle has doors around its corner. */
	const isHidden = (eye: Eye, door: { x: number; z: number }) =>
		[...(home?.walls ?? []), ...(home?.wardrobes ?? [])].some((box) =>
			hides(box, wallM, eye, door)
		);
	/** How much wider a name is with an arrow. */
	const ARROW_PX = 14;
	/** Names inside a room: at the top of each opening, or at the picture's side. */
	function placeWays(taken: Patch[]): Record<string, Mark> {
		const placed: Record<string, Mark> = {};
		// The way out is on the picture too, and large with large text.
		const over = [{ x1: 0, x2: upWide + 12, y1: 0, y2: upHigh + 12 }, ...taken];
		const aside: { way: Name; turn: number }[] = [];
		const put = (way: Name, seen: Mark, wide = 0) => {
			const tag = nameTag(way.key);
			if (!tag) return;
			let at = keptIn(seen, tag.offsetWidth + wide + 4, tag.offsetHeight + 4);
			// Above the buttons on the picture, never on them.
			if (meets(patchAt(at, tag), buttons))
				at = { ...at, top: ((buttons.y1 - tag.offsetHeight / 2 - 2) / height) * 100 };
			// Further down in its opening when something else is there.
			for (const other of [...over].sort((a, b) => a.y2 - b.y2)) {
				if (!meets(patchAt(at, tag), other)) continue;
				at = { ...at, top: ((other.y2 + tag.offsetHeight / 2 + 3) / height) * 100 };
			}
			const patch = patchAt(at, tag);
			if (patch.y2 > height || [...over, buttons].some((other) => meets(patch, other))) return;
			placed[way.key] = at;
			over.push(patch);
		};
		for (const way of names) {
			const { door } = way;
			if (!door) continue;
			const seen = isHidden(camera.position, door)
				? null
				: (markAt(door.x, doorM - 0.15, door.z) ?? markAt(door.x, LEVEL_M, door.z));
			// Right in front of a door its name would stand on what is beyond it.
			if (seen && Math.hypot(door.x - camera.position.x, door.z - camera.position.z) < 0.7)
				continue;
			if (seen) put(way, seen);
			else {
				const { x, z } = camera.position;
				aside.push({ way, turn: turnFrom(view.heading, Math.atan2(door.x - x, z - door.z)) });
			}
		}
		// The nearest door on each side that is out of the picture, so that there is always a way on.
		aside.sort((a, b) => Math.abs(a.turn) - Math.abs(b.turn));
		for (const edge of ['left', 'right'] as const) {
			const next = aside.find(({ turn }) => (edge === 'left' ? turn < 0 : turn >= 0));
			if (!next) continue;
			const isThere = marks.names[next.way.key]?.edge;
			const left = edge === 'left' ? 0 : 100;
			// The arrow is not in the name's width until it is shown.
			put(next.way, { left, top: 42, near: 0, edge }, isThere ? 0 : ARROW_PX);
		}
		return placed;
	}

	/** Where the keyboard's place goes once the new view is drawn, as what was pressed is gone. */
	let landing: string | null = null;

	const PIECE_PX = 52;
	function mark() {
		if (!home) return;
		const shown: Record<string, Mark> = {};
		// The words in the picture's corner.
		const taken: Patch[] = rough
			? [{ x1: rough.offsetLeft, x2: width, y1: 0, y2: rough.offsetTop + rough.offsetHeight }]
			: [];
		// The compass is in the lower left corner, or right above that where it is tight.
		if (sunlight && !isTight) {
			const reach = NORTH_PX + 12;
			taken.push({ x1: 0, x2: reach, y1: height - reach, y2: height });
		}
		for (const { piece, place } of pieces) {
			if (!isHere({ place })) continue;
			const { x, z } = standsAt(place, drawingCm, ratio);
			const seen = markAt(x, 0.4, z);
			if (!seen) continue;
			const tag = stageAt(`[data-piece="${CSS.escape(piece.id)}"] span`);
			const at = keptIn(seen, Math.max(PIECE_PX, (tag?.offsetWidth ?? 0) + 4), PIECE_PX);
			shown[piece.id] = at;
			if (tag && piece.id === selected) taken.push(patchAt(at, tag));
		}
		marks = { pieces: shown, names: within ? placeWays(taken) : placeNames(taken) };
		named = Object.keys(marks.names).length;
		if (!landing) return;
		const to = landing;
		landing = null;
		void tick().then(() => (stageAt(to) ?? canvas)?.focus({ preventScroll: true }));
	}
	let rough = $state<HTMLElement>();
	let roughWide = $state(0);
	let upWide = $state(0);
	let upHigh = $state(0);
	/** With very large text only the room's name has space on the picture. */
	const isLarge = $derived(view.where !== null && upHigh > 60);
	/** With large text the way out and "approximate" do not fit side by side. */
	const isUnder = $derived(view.where !== null && upWide + roughWide + 24 > width);

	onMount(() => {
		try {
			renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
		} catch {
			// No 3D on this device or in this browser.
			unsupported = true;
			return;
		}
		renderer.shadowMap.enabled = true;
		// Bright daylight on a pale wall stays a colour instead of turning white.
		renderer.toneMapping = NeutralToneMapping;
		renderer.shadowMap.autoUpdate = false;
		canvas?.addEventListener('webglcontextlost', () => (lost = true));
		canvas?.addEventListener('webglcontextrestored', () => {
			lost = false;
			reshade();
		});
		const solid = (token: string) =>
			new MeshStandardMaterial({ color: paint(token).color, roughness: 0.9 });
		paints = {
			floor: solid('--color-model-floor'),
			unknown: solid('--color-model-unknown'),
			sill: Object.assign(solid('--color-model-floor'), UNDER),
			outside: solid('--color-model-outside'),
			// Behind what is on it, or its ends show as dotted lines where two parts of a wall meet.
			wall: Object.assign(solid('--color-model-wall'), UNDER),
			top: solid('--color-model-cut'),
			closet: solid('--color-model-closet'),
			// Drawn behind their own edges.
			piece: Object.assign(solid('--color-model-piece'), UNDER),
			chosen: Object.assign(solid('--color-light'), UNDER),
			skirting: solid('--color-model-frame'),
			glass: Object.assign(solid('--color-model-glass'), { transparent: true, opacity: 0.5 })
		};
		const white = (token: string) =>
			new MeshBasicMaterial({ color: paint(token).color, toneMapped: false });
		whites = {
			ceiling: white('--color-model-ceiling'),
			frame: white('--color-model-frame'),
			shade: white('--color-model-frame-shade')
		};
		outdoors = new Outdoors();
		edge = new LineBasicMaterial({ color: paints.top.color });
		painted = new Painted();
		surfaces = new Surfaces(renderer.capabilities.getMaxAnisotropy());
		ready = true;
		return () => {
			for (const material of [...Object.values(paints), ...Object.values(whites)])
				material.dispose();
			outdoors.dispose();
			unseen.dispose();
			surfaces.dispose();
			edge.dispose();
			painted.dispose();
			UNIT.dispose();
			sun.dispose();
			renderer?.dispose();
		};
	});
	let ready = $state(false);

	// Drawn only when something has changed, never on its own.
	$effect(() => {
		if (ready) build();
	});
	// After it, also when only a colour has changed.
	$effect(() => {
		void [home, inside, made, units];
		if (ready) tint();
	});
	$effect(() => {
		if (ready) shine();
	});
	$effect(() => {
		if (ready) furnish();
	});
	$effect(() => {
		if (!ready || !width || !height) return;
		renderer?.setPixelRatio(Math.min(devicePixelRatio, 2));
		renderer?.setSize(width, height, false);
	});
	$effect(() => {
		if (!ready || lost || !width || !height) return;
		// Read here, as they are drawn in the next frame.
		void [
			home,
			inside,
			sunlight,
			outside,
			surroundings,
			looks,
			kitchen,
			pieces,
			selected,
			room,
			view.heading,
			view.zoom,
			view.spot,
			view.tilt,
			moving,
			beat,
			target.current,
			names,
			namesFoot,
			foot,
			side,
			isUnder,
			busy
		];
		const frame = requestAnimationFrame((now) => {
			walkOn(now);
			aim(now);
			draw();
			surfaces.letGo();
			if (!moving) mark();
		});
		return () => cancelAnimationFrame(frame);
	});

	/** The way to look on stepping into a room, so that there is a way on to tap. */
	function headingIn(room: number, via?: Spot) {
		if (!home?.floors[room]) return view.above;
		const aspect = width / height || 1;
		return firstHeading(
			clearOf(home.floors[room], home.wardrobes),
			home.ways.filter(({ rooms }) => rooms.includes(room)),
			Math.tan((fovInside(aspect) * Math.PI) / 360) * aspect,
			isHidden,
			via,
			pieces
				.filter(({ place }) => inRoom(place, room, rooms, home.extras, drawingCm, ratio))
				.map(({ piece, place }) => ({
					...standsAt(place, drawingCm, ratio),
					reach: Math.max(piece.width_cm, piece.depth_cm) / 200,
					share: (piece.width_cm * piece.depth_cm) / floorOf(room)
				}))
		);
	}
	/** How much floor the furniture in a room takes, in square cm. */
	const floorOf = (room: number) =>
		pieces.reduce(
			(sum, { piece, place }) =>
				inRoom(place, room, rooms, home?.extras ?? [], drawingCm, ratio)
					? sum + piece.width_cm * piece.depth_cm
					: sum,
			0
		);
	function go(to: number | null, via?: Spot) {
		const [from, was] = [seen, view.where];
		// On a phone on its side the buttons to walk with may be below the screen.
		if (to !== null) {
			const behavior = prefersReducedMotion.current ? 'auto' : 'smooth';
			canvas?.parentElement?.scrollIntoView({ block: 'nearest', behavior });
		}
		if (was === null) view.above = view.heading;
		view.where = to;
		view.heading = to === null ? view.above : headingIn(to, via);
		view.spot = null;
		view.tilt = 0;
		const end = poseOf();
		if (!from || !end || !home) return;
		const isFlying = motion?.kind === 'fly';
		motion = null;
		moving = null;
		leaving = false;
		if (prefersReducedMotion.current) {
			fade();
			return;
		}
		if (was === null && to === null) return;
		if (was === null || to === null || isFlying) {
			leaving = to === null;
			play('fly', 900, (share) => {
				const at = poseOf();
				return at && fly(from, at, share);
			});
			return;
		}
		const way = routeTo(home, from, end, via);
		if (way) walk(way, from, end);
		else fade();
	}
	function walk(way: Spot[], from: Pose, end: Pose) {
		play('walk', walkMs(way), (share) => {
			const on = ease(share);
			const pitch = from.pitch + (end.pitch - from.pitch) * on;
			return { ...end, pitch, ...alongWay(way, on, from.heading, end.heading) };
		});
	}
	/** Walking has led to a room, and what was chosen is in another. */
	function enter(to: number | null) {
		if (to === null || to === view.where) return;
		view.where = to;
		letGo();
	}
	/** To where the floor was tapped, looking the same way. */
	function walkTo(at: Spot) {
		const to = home && standNear(home, at);
		if (!home || !to || !seen) return;
		halt();
		const from = seen;
		const way = routeTo(home, from, to);
		if (!way) return;
		view.spot = to;
		enter(roomUnder(home, to));
		const end = poseOf();
		if (prefersReducedMotion.current) fade();
		else if (end) walk(way, from, end);
	}
	/** A step ahead or back, for those who do not tap the floor. */
	function stepBy(metres: number) {
		const from = home && standsNow();
		if (!home || !from) return;
		const to = ahead(home, from, view.heading, metres);
		const isStopped = Math.hypot(to.x - from.x, to.z - from.z) < 0.1;
		blocked = isStopped ? blocked + 1 : 0;
		if (isStopped) return;
		view.spot = to;
		view.tilt = 0;
		enter(roomUnder(home, to));
		glideOn();
	}
	/** Where the member stands, or is on the way to with a step. */
	function standsNow(): Spot | null {
		if (motion?.kind === 'walk') halt();
		const at = motion?.kind === 'fly' ? null : poseOf();
		return at && within ? { x: at.x, z: at.z } : null;
	}
	/** How many times in a row a wall has stopped the member. */
	let blocked = $state(0);
	/** Where the member has come to, for a screen reader. */
	const said = $derived(
		blocked > 0
			? m.fit_3d_blocked({}, { locale })
			: view.where === null || !rooms[view.where]
				? m.fit_3d_above({}, { locale })
				: m.fit_3d_in({ room: rooms[view.where].name }, { locale })
	);
	$effect(() => {
		void [view.where, view.heading];
		untrack(() => (blocked = 0));
	});
	/** Whether a piece can be chosen from where the member is. */
	const isHere = ({ place }: { place: Place }) =>
		view.where === null ||
		(!!home &&
			!!rooms[view.where] &&
			inRoom(place, view.where, rooms, home.extras, drawingCm, ratio));
	const isChosen = ({ piece }: { piece: Furniture }) => piece.id === selected;
	/**
	 * What is chosen is always in view: going to another room lets go of it.
	 */
	export function visit(to: number | null, via?: Spot) {
		go(to, via);
		letGo();
	}
	function letGo() {
		const chosen = pieces.find(isChosen);
		if (chosen && !isHere(chosen)) selected = null;
	}
	/** By a button on the picture, which the new view does not have. */
	function step(to: number | null, via?: Spot) {
		if (to === null) landing = `[data-name="room-${view.where}"]`;
		// At once, so that the keys go on working on the way there. The doors come after it.
		else void tick().then(() => canvas?.focus({ preventScroll: true }));
		visit(to, via);
	}
	// One chosen elsewhere on the page, as when it has just been put out, is seen from above.
	$effect(() => {
		const chosen = pieces.find(isChosen);
		if (chosen && !isHere(chosen)) untrack(() => go(null));
	});

	/** An enlarged home is seen around the chosen piece. */
	function centre() {
		const chosen = pieces.find(isChosen);
		if (chosen && view.where === null && view.zoom < 1) {
			view.at = standsAt(chosen.place, drawingCm, ratio);
		}
	}
	$effect(() => {
		if (selected) untrack(centre);
	});

	const idOf = (group?: { userData: object } | null) =>
		(group?.userData as { id?: string } | undefined)?.id;
	/** The piece whose shape is under the finger, as their buttons cover each other when close. */
	function pieceAt({ clientX, clientY }: MouseEvent): string | undefined {
		if (!canvas) return;
		const { left, top } = canvas.getBoundingClientRect();
		const [x, y] = [((clientX - left) / width) * 2 - 1, 1 - ((clientY - top) / height) * 2];
		ray.setFromCamera(new Vector2(x, y), camera);
		const here = new Set(pieces.filter(isHere).map(({ piece }) => piece.id));
		const groups = furniture.children.filter(
			(group) => group.visible && here.has(idOf(group) ?? '')
		);
		return idOf(ray.intersectObjects(groups)[0]?.object.parent);
	}
	/** The name under the finger, as furniture's buttons may lie over it. */
	function nameAt({ clientX: x, clientY: y }: MouseEvent) {
		return names.find(({ key }) => {
			const box = marks.names[key] && nameTag(key)?.getBoundingClientRect();
			return box && x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;
		});
	}
	/**
	 * A tap on the floor walks there, and anywhere else turns the head that way. From above it
	 * leads into the room that was tapped.
	 */
	function tapAt({ clientX, clientY }: MouseEvent) {
		if (!canvas || !home) return;
		const { left, top } = canvas.getBoundingClientRect();
		const [x, y] = [((clientX - left) / width) * 2 - 1, 1 - ((clientY - top) / height) * 2];
		ray.setFromCamera(new Vector2(x, y), camera);
		const hit = ray.intersectObjects([building, fitted])[0]?.point;
		if (!within) {
			const to = hit ? roomUnder(home, hit) : null;
			if (names.some((name) => name.to === to)) step(to);
			return;
		}
		if (hit && hit.y < 0.05) {
			walkTo(hit);
			return;
		}
		const { x: dx, y: dy, z: dz } = ray.ray.direction;
		halt();
		view.heading = Math.atan2(dx, -dz);
		// A little at a time, or what is above the walls fills the picture.
		const up = Math.asin(dy) - LOOK - (view.tilt ?? 0);
		view.tilt = tiltWithin((view.tilt ?? 0) + Math.min(0.2, Math.max(-0.2, up)));
		if (prefersReducedMotion.current) fade();
		else glideOn();
	}
	function choose(event: MouseEvent & { currentTarget: HTMLElement }) {
		if (event.detail > 0 && (dragged || moving === 'fly')) return;
		if (moving) {
			// The names are put away, so there is only the home itself to tap.
			if (event.detail > 0) tapAt(event);
			return;
		}
		const button = (event.target as Element).closest<HTMLElement>('button');
		// A press from the keyboard has no place, only its button.
		const name = event.detail > 0 ? nameAt(event) : null;
		const piece = event.detail > 0 && !name ? pieceAt(event) : undefined;
		const near = names.find(({ key }) => key === button?.dataset.name);
		if (name) step(name.to, name.door);
		else if (piece) selected = piece;
		else if (near) step(near.to, near.door);
		else if (button || selected !== null) selected = button?.dataset.piece ?? null;
		// The first tap beside a chosen piece only lets go of it.
		else tapAt(event);
	}
	/** Held keys, by the key's place on the keyboard, and what each does. */
	type Key = 'ahead' | 'back' | 'left' | 'right' | 'turnLeft' | 'turnRight' | 'up' | 'down';
	const KEYS: Record<string, Key> = {
		ArrowUp: 'ahead',
		ArrowDown: 'back',
		ArrowLeft: 'turnLeft',
		ArrowRight: 'turnRight',
		KeyW: 'ahead',
		KeyS: 'back',
		KeyA: 'left',
		KeyD: 'right'
	};
	let held: Record<string, Key> = {};
	/** Metres and radians a second. */
	const PACE = { walk: 1.7, turn: 1.7, look: 0.8 };
	/** So much at once for whoever wants no motion. */
	const LEAP = { walk: 0.4, turn: TURN / 2, look: 0.15 };
	/** What the held keys ask for: along, aside, around and up. */
	const wish = () => {
		const keys = Object.values(held);
		const pull = (more: Key, less: Key) =>
			Number(keys.includes(more)) - Number(keys.includes(less));
		return [
			pull('ahead', 'back'),
			pull('right', 'left'),
			pull('turnRight', 'turnLeft') * (within ? 1 : -1),
			pull('up', 'down')
		];
	};
	let speed = [0, 0, 0, 0];
	/** That a wall is in the way is said once for each press of a key. */
	let isTold = false;
	let lastStep: number | null = null;
	function move([forward, aside, around, up]: number[], by: typeof PACE) {
		if (around) view.heading += around * by.turn;
		if (up) view.tilt = tiltWithin((view.tilt ?? 0) + up * by.look);
		if ((!forward && !aside) || !home || !within) return;
		const from = standsNow();
		if (!from) return;
		const along = forward > 0 && facesWall(home, from, view.heading) ? 0 : forward;
		const [dx, dz] = [Math.sin(view.heading), -Math.cos(view.heading)];
		// Aside and ahead at once is no faster.
		const pace = by.walk / Math.max(1, Math.hypot(along, aside));
		let at = from;
		// In short steps, as a long one could pass through a thin wall.
		const steps = Math.ceil(pace / 0.05);
		for (let i = 0; i < steps; i++) {
			const far = pace / steps;
			at = slide(home, at, (dx * along - dz * aside) * far, (dz * along + dx * aside) * far);
		}
		const isPressed = wish().some((way, i) => way && i < 2);
		if (isPressed && pace && Math.hypot(at.x - from.x, at.z - from.z) < pace * 0.1) {
			if (!isTold) blocked++;
			isTold = true;
		} else if (isPressed && pace) blocked = 0;
		if (at === from) return;
		view.spot = at;
		enter(roomUnder(home, at));
	}
	/** A button that is held goes on as its key does, and a short press is one step. */
	let holding: { timer: ReturnType<typeof setTimeout>; isOn: boolean } | null = null;
	function hold(event: PointerEvent, key: Key) {
		letUp();
		if (event.button !== 0 || prefersReducedMotion.current) return;
		const now = { timer: setTimeout(start, 300), isOn: false };
		function start() {
			now.isOn = true;
			isTold = false;
			view.tilt = 0;
			held.button = key;
			again();
		}
		holding = now;
	}
	function letUp() {
		clearTimeout(holding?.timer);
		delete held.button;
	}
	/** The click that ends a hold is no step of its own. */
	function tapped(event: MouseEvent, act: () => void) {
		if (!(event.detail > 0 && holding?.isOn)) act();
		holding = null;
	}
	/** As long as a key is held, and a moment after. */
	function walkOn(now: number) {
		const to = wish();
		const isStill = to.every((way) => !way) && speed.every((way) => !way);
		if (isStill || motion?.kind === 'fly') {
			lastStep = null;
			return;
		}
		halt();
		const time = lastStep === null ? 0 : Math.min(0.05, (now - lastStep) / 1000);
		lastStep = now;
		speed = speed.map((way, i) => {
			const next = way + (to[i] - way) * Math.min(1, time * 12);
			return to[i] === 0 && Math.abs(next) < 0.02 ? 0 : next;
		});
		const { walk, turn, look } = PACE;
		move(speed, { walk: walk * time, turn: turn * time, look: look * time });
		again();
	}
	function keyDown(event: KeyboardEvent) {
		if (event.metaKey || event.ctrlKey || event.altKey) {
			// A Mac does not say that a key was let go of while Cmd is held.
			dropKeys();
			return;
		}
		let key = KEYS[event.code];
		if (event.shiftKey && key === 'ahead') key = 'up';
		if (event.shiftKey && key === 'back') key = 'down';
		// From above the home can be turned, and up and down scroll the page.
		if (!key || (!within && !key.startsWith('turn'))) return;
		event.preventDefault();
		if (!event.repeat) isTold = false;
		held[event.code] = key;
		if (!prefersReducedMotion.current) {
			again();
			return;
		}
		move(wish(), LEAP);
		dropKeys();
	}
	const keyUp = ({ code }: KeyboardEvent) => void delete held[code];
	/** A key let go of elsewhere is not heard here. */
	const dropKeys = () => void (held = {});

	function press(event: KeyboardEvent) {
		// First what is chosen, then the room.
		if (event.key === 'Escape' && selected !== null) selected = null;
		else if (event.key === 'Escape' && within) step(null);
		if (
			!onturn ||
			event.key.toLowerCase() !== 'r' ||
			event.metaKey ||
			event.ctrlKey ||
			event.altKey
		)
			return;
		const id = (event.target as HTMLElement).dataset.piece ?? selected;
		if (!id) return;
		selected = id;
		onturn(id, event.shiftKey ? 15 : 90);
	}

	/**
	 * Sideways turns the home, or the head inside a room, which also looks up and down. A finger
	 * that begins up or down scrolls the page instead.
	 */
	let dragged = false;
	let stopTurning: (() => void) | undefined;
	function turnBy(event: PointerEvent & { currentTarget: HTMLElement }) {
		dragged = false;
		if (event.button !== 0 || !event.isPrimary) return;
		const node = event.currentTarget;
		// The front of the home follows the finger; in a room the walls do.
		let [x0, y0, from, tilt] = [event.clientX, event.clientY, 0, 0];
		const pace = within ? -0.005 : 0.008;
		const isFinger = event.pointerType === 'touch';
		/** A finger that only turns is never quite level. */
		const level = isFinger ? 24 : 0;
		const onpointermove = (now: PointerEvent) => {
			if (now.pointerId !== event.pointerId) return;
			// A tap that trembles is still a tap.
			const [x, y] = [now.clientX - x0, now.clientY - y0];
			if (!dragged && Math.hypot(x, within && !isFinger ? y : 0) < 6) return;
			if (!dragged) {
				node.setPointerCapture(event.pointerId);
				halt();
				[from, tilt] = [view.heading, view.tilt ?? 0];
			}
			dragged = true;
			view.heading = from + x * pace;
			const up = Math.sign(y) * Math.max(0, Math.abs(y) - level);
			if (within && moving !== 'fly') view.tilt = tiltWithin(tilt + up * 0.004);
		};
		const end = () => {
			node.removeEventListener('pointermove', onpointermove);
			node.removeEventListener('pointerup', end);
			node.removeEventListener('pointercancel', end);
		};
		stopTurning = end;
		node.addEventListener('pointermove', onpointermove);
		node.addEventListener('pointerup', end);
		node.addEventListener('pointercancel', end);
	}
	/** As the arrows on the buttons show: the home from above, the head inside a room. */
	function turnTo(way: 1 | -1) {
		if (motion?.kind === 'walk') halt();
		view.heading += TURN * (within ? way : -way);
		// Back to level, as nothing else on the picture does that.
		view.tilt = 0;
		glideOn();
	}
	function zoomTo(to: number) {
		view.zoom = Math.min(ZOOM.max, Math.max(ZOOM.min, to));
		if (view.zoom >= 1) view.at = null;
	}

	/** Two fingers zoom and move, from above. By touch events, as only they can keep the page still. */
	function pinch(node: HTMLElement) {
		let from: { apart: number; zoom: number } | null = null;
		let last = { x: 0, y: 0 };
		const apart = ([a, b]: TouchList) =>
			Math.max(1, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY));
		const between = ([a, b]: TouchList) => ({
			x: (a.clientX + b.clientX) / 2,
			y: (a.clientY + b.clientY) / 2
		});
		const start = (event: TouchEvent) => {
			if (event.touches.length !== 2) return;
			stopTurning?.();
			dragged = byHand = true;
			from = { apart: apart(event.touches), zoom: view.zoom };
			last = between(event.touches);
			if (event.cancelable) event.preventDefault();
		};
		const move = (event: TouchEvent) => {
			if (!from || event.touches.length !== 2) return;
			if (event.cancelable) event.preventDefault();
			if (within || !home) return;
			zoomTo((from.zoom * from.apart) / apart(event.touches));
			const now = between(event.touches);
			const [x, y] = [(now.x - last.x) * perPx, ((now.y - last.y) * perPx) / Math.sin(PITCH)];
			last = now;
			if (view.zoom >= 1) return;
			const [dx, dz] = [Math.sin(view.heading), -Math.cos(view.heading)];
			const at = view.at ?? middle;
			const { x1, x2, z1, z2 } = home.bounds;
			view.at = {
				x: Math.min(x2, Math.max(x1, at.x + dz * x + dx * y)),
				z: Math.min(z2, Math.max(z1, at.z - dx * x + dz * y))
			};
		};
		const end = () => {
			from = null;
			byHand = false;
		};
		node.addEventListener('touchstart', start, { passive: false });
		node.addEventListener('touchmove', move, { passive: false });
		node.addEventListener('touchend', end);
		node.addEventListener('touchcancel', end);
		return () => {
			node.removeEventListener('touchstart', start);
			node.removeEventListener('touchmove', move);
			node.removeEventListener('touchend', end);
			node.removeEventListener('touchcancel', end);
		};
	}
</script>

<svelte:window onblur={dropKeys} onpointerup={letUp} onpointercancel={letUp} />

{#if unsupported}
	<!-- Without a drawing to go back to, the page itself says so. -->
	{#if ondrawing}<div class="failed">
			<p role="status">{m.fit_3d_unsupported({}, { locale })}</p>
			<button type="button" class="secondary" onclick={ondrawing}>
				{m.fit_3d_to_drawing({}, { locale })}
			</button>
		</div>{/if}
{:else}
	<!-- Its buttons do what the keys do. -->
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div class="picture" onkeydown={keyDown} onkeyup={keyUp} onfocusout={dropKeys}>
		<!-- The buttons on the picture do the same as a drag. -->
		<!-- svelte-ignore a11y_no_static_element_interactions -->
		<div
			class="stage"
			class:moving
			bind:clientWidth={width}
			bind:clientHeight={height}
			onpointerdown={turnBy}
			onclick={choose}
			{@attach pinch}
			onkeydown={press}
		>
			<!-- It takes the arrow keys, which a screen reader otherwise keeps for itself. -->
			<!-- svelte-ignore a11y_no_interactive_element_to_noninteractive_role -->
			<canvas
				bind:this={canvas}
				tabindex="0"
				role="application"
				aria-label={(ondrawing ? m.fit_3d_label : m.model_label)({}, { locale })}
				aria-describedby="walk-keys"
			></canvas>
			{#each pieces as { piece } (piece.id)}
				{@const at = marks.pieces[piece.id]}
				<!-- These and the names are always here, as their size decides where they have space. -->
				<button
					type="button"
					class="piece"
					class:selected={selected === piece.id}
					class:away={!at}
					data-piece={piece.id}
					style:left="{at?.left ?? 50}%"
					style:top="{at?.top ?? 50}%"
					style:z-index={selected === piece.id
						? 200
						: Math.max(1, 100 - Math.round((at?.near ?? 0) * 3))}
					aria-label={m.fit_piece_label(
						{ name: piece.name, width: piece.width_cm, depth: piece.depth_cm },
						{ locale }
					)}
					aria-pressed={selected === piece.id}
					aria-describedby={onturn && 'fit-keys'}
				>
					<span>{piece.name}</span>
				</button>
			{/each}
			{#each names as { key, to, name } (key)}
				{@const at = marks.names[key]}
				{@const mark = measured[to] && measuredText(measured[to])}
				<button
					type="button"
					class="room"
					class:away={!at || lost}
					class:unknown={isUnknown(to)}
					class:current={current === to}
					aria-current={current === to || undefined}
					data-name={key}
					style:left="{at?.left ?? 50}%"
					style:top="{at?.top ?? 50}%"
					aria-label={m.fit_3d_enter({ room: rooms[to]?.name ?? name }, { locale })}
					aria-describedby={mark && view.where === null ? `measured-${key}` : undefined}
				>
					<span>
						{#if at?.edge}
							<svg class="arrow" viewBox="0 0 8 12" aria-hidden="true">
								<path d={at.edge === 'left' ? 'M6 2L2 6l4 4' : 'M2 2l4 4-4 4'} />
							</svg>
						{/if}
						{name}
						{#if mark && view.where === null}
							<!-- No more than this: a larger name has no space on the floor. -->
							<b aria-hidden="true">✓</b>
							<span id="measured-{key}" class="visually-hidden">{mark}</span>
						{/if}
					</span>
				</button>
			{/each}
			<p class="lost" class:shown={lost} role="status">
				{lost ? (ondrawing ? m.fit_3d_lost : m.model_lost)({}, { locale }) : ''}
			</p>
		</div>
		<p
			class="rough"
			bind:this={rough}
			bind:clientWidth={roughWide}
			style:top={isUnder ? `calc(0.75rem + ${upHigh}px)` : null}
		>
			{#if view.where !== null && rooms[view.where]}<strong>{rooms[view.where].name}</strong>{/if}
			{#if busy}
				<AiMark working />{(busy === 'looks' ? m.fit_look_coming : m.fit_3d_windows_coming)(
					{},
					{ locale }
				)}
			{:else if isLarge}
				<!-- Said below the picture. -->
			{:else if isView && inside && outside}{m.fit_3d_rough_map({}, { locale })}
			{:else if isView}
				<!-- From above the view is only small pictures in the windows, and two rows would hide the home. -->
				<span class:roomy={view.where === null}>{m.fit_3d_rough_view({}, { locale })}</span>
				{#if view.where === null}<span class="tight">{m.fit_3d_rough({}, { locale })}</span>{/if}
			{:else}{m.fit_3d_rough({}, { locale })}{/if}
		</p>
		{#if sunlight}
			<svg
				class="north"
				width={NORTH_PX}
				height={NORTH_PX}
				style:bottom={isTight ? `calc(0.5rem + ${waysHigh + 8}px)` : null}
				viewBox="-20 -20 40 40"
				role="img"
				aria-label={m.sun_north_compass({}, { locale })}
			>
				<circle r="18" />
				<g style:transform="rotate({sunlight.north - (view.heading * 180) / Math.PI}deg)">
					<path d="M0 -15L5 1H-5Z" />
					<text y="12">N</text>
				</g>
			</svg>
		{/if}
		{#if view.where !== null}
			<button
				type="button"
				class="secondary up"
				bind:clientWidth={upWide}
				bind:clientHeight={upHigh}
				onclick={() => step(null)}
			>
				{m.fit_3d_above({}, { locale })}
			</button>
		{/if}
		{#if blocked > 0}
			<!-- Said to a screen reader below. -->
			<p class="stopped" aria-hidden="true" style:bottom="{isLow ? 8 : waysHigh + 16}px">
				{m.fit_3d_blocked({}, { locale })}
			</p>
		{/if}
		<div
			class="ways"
			class:low={isLow}
			role="group"
			aria-label={m.fit_3d_view({}, { locale })}
			bind:clientHeight={waysHigh}
			bind:clientWidth={waysWide}
		>
			{#each [{ way: -1, key: 'turnLeft', label: m.fit_3d_left({}, { locale }) }, { way: 1, key: 'turnRight', label: m.fit_3d_right({}, { locale }) }] as const as { way, key, label } (way)}
				<button
					type="button"
					class="secondary way"
					aria-label={label}
					onpointerdown={(event) => hold(event, key)}
					oncontextmenu={(event) => event.preventDefault()}
					onclick={(event) => tapped(event, () => turnTo(way))}
				>
					<svg viewBox="0 0 24 24" aria-hidden="true" class:mirrored={way > 0}>
						<path d="M5 5v5h5M5.5 10a7.5 7.5 0 1 1-1 5" />
					</svg>
				</button>
			{/each}
			{#if view.where !== null}
				{#each [{ by: 0.8, key: 'ahead', label: m.fit_3d_ahead({}, { locale }) }, { by: -0.8, key: 'back', label: m.fit_3d_back({}, { locale }) }] as const as { by, key, label } (by)}
					<button
						type="button"
						class="secondary way"
						aria-label={label}
						onpointerdown={(event) => hold(event, key)}
						oncontextmenu={(event) => event.preventDefault()}
						onclick={(event) => tapped(event, () => stepBy(by))}
					>
						<svg viewBox="0 0 24 24" aria-hidden="true" class:flipped={by < 0}>
							<path d="M12 20V5M5.5 11.5L12 5l6.5 6.5" />
						</svg>
					</button>
				{/each}
			{:else}
				<button
					type="button"
					class="secondary way"
					aria-label={m.fit_3d_closer({}, { locale })}
					aria-disabled={view.zoom <= ZOOM.min || undefined}
					onclick={() => {
						zoomTo(view.zoom / ZOOM.step);
						centre();
						glideOn();
					}}
				>
					<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
				</button>
				<button
					type="button"
					class="secondary way"
					aria-label={m.fit_3d_further({}, { locale })}
					aria-disabled={view.zoom >= ZOOM.max || undefined}
					onclick={() => {
						zoomTo(view.zoom * ZOOM.step);
						glideOn();
					}}
				>
					<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14" /></svg>
				</button>
			{/if}
		</div>
	</div>
	<!-- New each time, or the same words are not said again at the next wall. -->
	<p class="visually-hidden" role="status">
		{#key blocked}<span>{said}</span>{/key}
	</p>
	{#if isLarge && !busy}
		<p class="below">
			{(isView && outside ? m.fit_3d_rough_map : isView ? m.fit_3d_rough_view : m.fit_3d_rough)(
				{},
				{ locale }
			)}
		</p>
	{/if}
	<!-- Seen where there is a mouse, and so most likely a keyboard. -->
	<p class="walk-keys">
		<span id="walk-keys">
			{(view.where === null ? m.fit_3d_turn_keys : m.fit_3d_walk_keys)({}, { locale })}
		</span>
		{#if onturn && pieces.length > 0}<span id="fit-keys">{m.fit_3d_keys({}, { locale })}</span>{/if}
	</p>
{/if}

<style>
	.failed {
		display: grid;
		justify-items: start;
		gap: 0.75rem;
		padding: 0.75rem;
		border: 1px dashed var(--color-border);
		border-radius: var(--radius);
	}

	.picture {
		container-type: inline-size;
	}

	.tight {
		display: none;
	}

	@container (max-width: 17rem) {
		.roomy {
			display: none;
		}

		.tight {
			display: inline;
		}
	}

	.stage {
		position: absolute;
		inset: 0;
		overflow: hidden;
		/* Up and down is left to the page. */
		touch-action: pan-y;
		-webkit-user-select: none;
		user-select: none;
		-webkit-touch-callout: none;
		cursor: grab;
	}

	.stage:active {
		cursor: grabbing;
	}

	/* They come back where they belong once the member has arrived. */
	.stage.moving :is(.room, .piece) {
		visibility: hidden;
	}

	canvas:focus-visible {
		outline: 3px solid var(--color-drawing-room);
		outline-offset: -3px;
	}

	.walk-keys {
		margin: 0.5rem 0 0;
		color: var(--color-muted);
		font-size: 0.875rem;
	}

	@media not ((hover: hover) and (pointer: fine)) {
		.walk-keys {
			display: none;
		}
	}

	canvas {
		display: block;
		width: 100%;
		height: 100%;
	}

	.lost {
		position: absolute;
		inset: 0;
		display: grid;
		place-content: center;
		margin: 0;
		padding: 1rem;
		color: var(--color-drawing-room-text);
		text-align: center;
		pointer-events: none;
	}

	/* Over the furniture's buttons too. */
	.lost.shown {
		z-index: 300;
		background: var(--color-drawing);
		pointer-events: auto;
	}

	.room span,
	.piece span {
		padding: 1px 4px;
		font-size: 0.75rem;
		line-height: 1.2;
		white-space: nowrap;
	}

	/* The name is what is seen, and a thumb's size around it what is hit. */
	.room {
		z-index: 150;
		font-family: inherit;
		font-weight: 400;
		letter-spacing: 0;
	}

	.room span {
		border: 1px solid var(--color-drawing-room);
		border-radius: var(--radius);
		background: color-mix(in srgb, var(--color-drawing) 90%, transparent);
		color: var(--color-drawing-room-text);
		text-transform: none;
	}

	.arrow {
		width: 8px;
		height: 12px;
		margin-inline-end: 4px;
		vertical-align: -1px;
		fill: none;
		stroke: currentColor;
		stroke-width: 2;
	}

	/* Nothing is known of how it looks. */
	.room.unknown span {
		border-style: dashed;
	}

	.room.current span {
		background: var(--color-drawing-room);
		color: var(--color-drawing);
	}

	@media (hover: hover) {
		.room:hover span {
			background: var(--color-drawing-room);
			color: var(--color-drawing);
		}
	}

	.away {
		visibility: hidden;
	}

	/* As large as a thumb, on the piece itself; its name shows once it is chosen or in focus. */
	.room,
	.piece {
		position: absolute;
		display: grid;
		place-items: center;
		/* A name wider than the thumb's size would otherwise begin at its left edge. */
		place-content: center;
		width: 2.75rem;
		height: 2.75rem;
		min-height: 0;
		padding: 0;
		border: 0;
		background: none;
		transform: translate(-50%, -50%);
		touch-action: pan-y;
		cursor: pointer;
	}

	.piece span {
		border-radius: var(--radius);
		background: var(--color-shell);
		color: var(--color-shell-text);
		letter-spacing: 0.02em;
		text-transform: none;
		opacity: 0;
		pointer-events: none;
	}

	.piece:is(.selected, :hover, :focus-visible) span {
		opacity: 1;
	}

	.piece:focus-visible {
		outline: 3px solid var(--color-drawing-room);
	}

	.room:focus-visible {
		outline: none;
	}

	.room:focus-visible span {
		outline: 3px solid var(--color-drawing-room);
		outline-offset: 2px;
	}

	.north {
		position: absolute;
		z-index: 1;
		bottom: 0.5rem;
		left: 0.5rem;
		pointer-events: none;
	}

	.north circle {
		fill: color-mix(in srgb, var(--color-drawing) 85%, transparent);
		stroke: var(--color-shell);
	}

	.north path {
		fill: var(--color-drawing-line);
	}

	.north text {
		fill: var(--color-shell);
		font-size: 12px;
		font-weight: 700;
		text-anchor: middle;
	}

	.ways,
	.up,
	.rough,
	.stopped {
		position: absolute;
		z-index: 1;
	}

	/* A thumb's size around a name may reach in under the buttons, which are what is seen there. */
	.ways {
		z-index: 250;
		right: 0.5rem;
		bottom: 0.5rem;
		left: 0.5rem;
		display: flex;
		justify-content: end;
		gap: min(0.5rem, 2vw);
		pointer-events: none;
	}

	.ways.low {
		left: auto;
		display: grid;
		grid-template-columns: repeat(2, min(2.75rem, 60px));
	}

	/* On the picture, which is white in every scheme. */
	.up,
	.way {
		pointer-events: auto;
		border-color: var(--color-shell);
		background: color-mix(in srgb, var(--color-drawing) 85%, transparent);
		color: var(--color-shell);
	}

	/* Over a dark wall a see-through one would not be seen. */
	:is(.up, .way):active {
		background: color-mix(in srgb, var(--color-shell) 18%, var(--color-drawing));
	}

	@media (hover: hover) {
		:is(.up, .way):hover:not(:active) {
			background: color-mix(in srgb, var(--color-shell) 10%, var(--color-drawing));
		}
	}

	.up {
		top: 0.5rem;
		left: 0.5rem;
	}

	.rough {
		top: 0.5rem;
		right: 0.5rem;
		margin: 0;
		padding: 1px 6px;
		background: color-mix(in srgb, var(--color-drawing) 85%, transparent);
		color: var(--color-drawing-room-text);
		/* The home is what is to be seen, also with large text. */
		font-size: min(0.875rem, 21px);
		pointer-events: none;
	}

	.stopped {
		left: 50%;
		width: max-content;
		max-width: calc(100% - 1rem);
		margin: 0;
		padding: 0.25rem 0.6rem;
		transform: translateX(-50%);
		border-radius: var(--radius);
		background: var(--color-shell);
		color: var(--color-shell-text);
		pointer-events: none;
	}

	.below {
		margin: 0.5rem 0 0;
		color: var(--color-muted);
	}

	/* Where the member is. */
	.rough strong {
		display: block;
		font-size: min(1.1rem, 24px);
		text-align: right;
	}

	/* Smaller than the text asks for rather than on two rows, which would hide the home. */
	.way {
		display: grid;
		flex: 0 1 2.75rem;
		min-width: 0;
		place-items: center;
		min-height: 0;
		aspect-ratio: 1;
		padding: 0;
		touch-action: manipulation;
		/* They are held, which must not mark them. */
		-webkit-user-select: none;
		user-select: none;
		-webkit-touch-callout: none;
	}

	/* Not turned off, or the keyboard would lose its place at the last step. */
	.way[aria-disabled='true'] {
		opacity: 0.45;
		cursor: default;
	}

	.way svg {
		width: min(1.35rem, 60%);
		height: auto;
		fill: none;
		stroke: currentColor;
		stroke-width: 2;
	}

	.mirrored {
		transform: scaleX(-1);
	}

	.flipped {
		transform: scaleY(-1);
	}
</style>
