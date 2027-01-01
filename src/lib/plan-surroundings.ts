import {
	BufferGeometry,
	Color,
	CylinderGeometry,
	Float32BufferAttribute,
	Fog,
	Group,
	IcosahedronGeometry,
	InstancedMesh,
	LineBasicMaterial,
	LineSegments,
	Matrix4,
	Mesh,
	MeshBasicMaterial,
	PerspectiveCamera,
	Scene,
	ShapeUtils,
	Vector2,
	type Texture
} from 'three';
import { isIn, NEAR_M, type HomeView, type Spot } from '#lib/outside.ts';
import { SKY, skyAround } from '#lib/plan-outdoors.ts';

/**
 * The real surroundings outside the windows of the home in 3D (spec 7.21), as simple shapes in
 * plain colours, so that nobody takes them for a photo. A house whose height the map does not say
 * is grey and has no windows. They are a picture of their own behind the home: the home's lights
 * and walls never meet them. Only imported by `PlanModel.svelte`.
 */

type Corner = [east: number, north: number, up: number];
/** Colours as the map's are known to people, the same in every colour scheme, like the home's own. */
const LAND = '#d3d2bd';
const GREEN = '#a9c48d';
const WOOD = '#8fb07c';
const WATER = '#86b4cf';
const ROAD = '#b9b7b2';
const KNOWN = { wall: '#ead9bf', roof: '#b5745a' };
const GUESSED = { wall: '#e6e6e4', roof: '#c9cac9' };
/** Between walls of the same grey, which would otherwise be one shape. */
const EDGE = '#8f8c86';
const PANE = '#a9b3b8';
const LEAVES = ['#7fa066', '#8bab70', '#74955d'];
const TRUNK = '#8a6f55';

const STOREY_M = 3;
/** A home's floor is a little above the street also on the ground floor. */
const PLINTH_M = 0.6;
/** So that woods in the whole picture do not make a phone slow. */
const MAX_TREES = 3000;
/** Light from the south-west, half way up. */
const LIGHT = [-0.5, -0.62, 0.6];

/** Triangles with a colour each, as one mesh is drawn much faster than a thousand. */
class Triangles {
	#at: number[] = [];
	#colours: number[] = [];

	/** `lit` leaves the colour as it is; otherwise it is darker the more it is turned from the light. */
	add(corners: [Corner, Corner, Corner], colour: string, lit = false) {
		const [a, b, c] = corners;
		const [u, v] = [b.map((n, i) => n - a[i]), c.map((n, i) => n - a[i])];
		const way = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
		const long = Math.hypot(...way) || 1;
		const towards = way.reduce((sum, n, i) => sum + (n / long) * LIGHT[i], 0);
		const shade = new Color(colour).multiplyScalar(lit ? 1 : 0.72 + 0.28 * Math.max(0, towards));
		for (const corner of corners) {
			this.#at.push(...corner);
			this.#colours.push(shade.r, shade.g, shade.b);
		}
	}
	quad(a: Corner, b: Corner, c: Corner, d: Corner, colour: string, lit = false) {
		this.add([a, b, c], colour, lit);
		this.add([a, c, d], colour, lit);
	}
	/** A flat area at some height, seen from above. */
	flat(rings: Spot[][], up: number, colour: string) {
		const [outline, ...holes] = rings.map((ring) => ring.map(([x, y]) => new Vector2(x, y)));
		if (ShapeUtils.isClockWise(outline)) outline.reverse();
		for (const hole of holes) if (!ShapeUtils.isClockWise(hole)) hole.reverse();
		const all = [outline, ...holes].flat();
		for (const face of ShapeUtils.triangulateShape(outline, holes)) {
			const corners = face.map((i): Corner => [all[i].x, all[i].y, up]);
			this.add(corners as [Corner, Corner, Corner], colour, true);
		}
	}
	mesh(material: MeshBasicMaterial) {
		const geometry = new BufferGeometry();
		geometry.setAttribute('position', new Float32BufferAttribute(this.#at, 3));
		geometry.setAttribute('color', new Float32BufferAttribute(this.#colours, 3));
		return new Mesh(geometry, material);
	}
}

const apart = (a: Spot, b: Spot) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** Faint windows, one for each storey, which give the houses their size. */
function addPanes(shapes: Triangles, a: Spot, b: Spot, height: number) {
	const long = apart(a, b);
	const count = Math.floor(long / 3);
	const [ux, uy] = [(b[0] - a[0]) / long, (b[1] - a[1]) / long];
	for (let i = 0; i < count; i++) {
		const middle = ((i + 0.5) * long) / count;
		const at = (along: number, up: number): Corner => [
			a[0] + ux * (middle + along) + uy * 0.06,
			a[1] + uy * (middle + along) - ux * 0.06,
			up
		];
		for (let up = 1.2; up + 1.4 < height - 0.4; up += STOREY_M)
			shapes.quad(at(-0.55, up), at(0.55, up), at(0.55, up + 1.4), at(-0.55, up + 1.4), PANE, true);
	}
}

/** Lines along the roof and down the corners; a round wall has no corners. */
function edgesOf({ ring, height }: HomeView['houses'][number]): number[] {
	return ring.flatMap((b, i) => {
		const [a, c] = [ring.at(i - 1)!, ring[(i + 1) % ring.length]];
		const turn = Math.atan2(c[1] - b[1], c[0] - b[0]) - Math.atan2(b[1] - a[1], b[0] - a[0]);
		const roof = [...b, height, ...c, height];
		return Math.abs(Math.sin(turn)) > 0.4 ? [...roof, ...b, 0, ...b, height] : roof;
	});
}

/** A small house of four corners has a pitched roof here, as most do; which way it runs is a guess. */
function addGable(shapes: Triangles, ring: Spot[], height: number, colours: typeof KNOWN) {
	if (ring.length !== 4 || height < 3) return;
	const [a, b, c, d] =
		apart(ring[0], ring[1]) < apart(ring[1], ring[2]) ? ring : [...ring.slice(1), ring[0]];
	const short = apart(a, b);
	const skew = apart(a, c) / apart(b, d);
	if (short > 12 || short < 4 || skew > 1.15 || skew < 1 / 1.15) return;
	const top = (p: Spot, q: Spot): Corner => [
		(p[0] + q[0]) / 2,
		(p[1] + q[1]) / 2,
		height + short * 0.38
	];
	const [A, B, C, D] = [a, b, c, d].map(([x, y]): Corner => [x, y, height]);
	const [E, F] = [top(a, b), top(c, d)];
	shapes.quad(B, C, F, E, colours.roof);
	shapes.quad(D, A, E, F, colours.roof);
	shapes.add([A, B, E], colours.wall);
	shapes.add([C, D, F], colours.wall);
}

function addHouse(
	shapes: Triangles,
	{ ring: outline, height, isGuess }: HomeView['houses'][number]
) {
	const colours = isGuess ? GUESSED : KNOWN;
	const turn = ShapeUtils.area(outline.map(([x, y]) => new Vector2(x, y)));
	const ring = turn < 0 ? outline.toReversed() : outline;
	for (const [i, a] of ring.entries()) {
		const b = ring[(i + 1) % ring.length];
		shapes.quad([...a, 0], [...b, 0], [...b, height], [...a, height], colours.wall);
		if (!isGuess) addPanes(shapes, a, b, height);
	}
	shapes.flat([ring], height, colours.roof);
	addGable(shapes, ring, height, colours);
}

/** The map's own trees, those along its lines of trees, and some all over its woods. */
function treesIn({ trees, rows, woods }: HomeView): Spot[] {
	const spots = [...trees];
	for (const row of rows)
		for (const [i, b] of row.slice(1).entries()) {
			const a = row[i];
			const long = apart(a, b);
			for (let at = 0; at < long; at += 8)
				spots.push([a[0] + ((b[0] - a[0]) * at) / long, a[1] + ((b[1] - a[1]) * at) / long]);
		}
	const some = scatter();
	for (const ring of woods) {
		const [xs, ys] = [ring.map(([x]) => x), ring.map(([, y]) => y)];
		const from = (all: number[]) => Math.max(-NEAR_M, Math.min(...all));
		const to = (all: number[]) => Math.min(NEAR_M, Math.max(...all));
		for (let x = from(xs); x < to(xs); x += 7)
			for (let y = from(ys); y < to(ys); y += 7) {
				const spot: Spot = [x + some() * 6, y + some() * 6];
				if (isIn(spot, ring)) spots.push(spot);
			}
	}
	return spots
		.filter((spot) => Math.hypot(...spot) > 3)
		.sort((a, b) => Math.hypot(...a) - Math.hypot(...b))
		.slice(0, MAX_TREES);
}
/** Numbers between 0 and 1 that look random and are the same every time. */
function scatter() {
	let at = 11;
	return () => (at = (at * 16807) % 2147483647) / 2147483647;
}

export class Surroundings {
	#scene = new Scene();
	#camera = new PerspectiveCamera(60, 1, 0.3, 4000);
	#turn = new Group();
	#sky: Texture;
	// Shaded here, so that neither the home's lights nor its tones change the colours.
	#paint = new MeshBasicMaterial({ vertexColors: true, toneMapped: false });
	#leaf = new MeshBasicMaterial({ vertexColors: true, toneMapped: false });
	#edge = new LineBasicMaterial({
		color: EDGE,
		toneMapped: false,
		transparent: true,
		opacity: 0.6
	});
	#bark = new MeshBasicMaterial({ color: TRUNK, toneMapped: false });

	constructor(view: HomeView) {
		this.#sky = skyAround();
		this.#scene.background = this.#sky;
		this.#scene.fog = new Fog(SKY[2], 180, 1100);
		const shapes = new Triangles();
		const edge = 6000;
		shapes.flat(
			[
				[
					[-edge, -edge],
					[edge, -edge],
					[edge, edge],
					[-edge, edge]
				]
			],
			0,
			LAND
		);
		for (const ring of view.greens) shapes.flat([ring], 0.05, GREEN);
		for (const ring of view.woods) shapes.flat([ring], 0.1, WOOD);
		for (const rings of view.water) shapes.flat(rings, 0.15, WATER);
		for (const { line, wide } of view.roads)
			for (const [i, b] of line.slice(1).entries()) {
				const a = line[i];
				const long = apart(a, b) || 1;
				const [nx, ny] = [
					((b[1] - a[1]) / long) * (wide / 2),
					(-(b[0] - a[0]) / long) * (wide / 2)
				];
				shapes.quad(
					[a[0] + nx, a[1] + ny, 0.2],
					[b[0] + nx, b[1] + ny, 0.2],
					[b[0] - nx, b[1] - ny, 0.2],
					[a[0] - nx, a[1] - ny, 0.2],
					ROAD,
					true
				);
			}
		for (const house of view.houses) addHouse(shapes, house);
		// The shapes lie with north upwards, as on a map; tipped, north is into the picture.
		const map = new Group();
		map.rotation.x = -Math.PI / 2;
		const edges = new BufferGeometry();
		const lines = view.houses.flatMap(edgesOf);
		edges.setAttribute('position', new Float32BufferAttribute(lines, 3));
		map.add(shapes.mesh(this.#paint), new LineSegments(edges, this.#edge));
		this.#turn.add(map, ...this.#plant(treesIn(view)));
		this.#scene.add(this.#turn);
	}

	#plant(spots: Spot[]) {
		const crown = new IcosahedronGeometry(1, 1);
		// Darker below, as the light comes from above.
		const up = Array.from(crown.getAttribute('position').array).filter((_, i) => i % 3 === 1);
		const shades = up.flatMap((y) => Array<number>(3).fill(0.82 + 0.18 * y));
		crown.setAttribute('color', new Float32BufferAttribute(shades, 3));
		const crowns = new InstancedMesh(crown, this.#leaf, spots.length);
		const trunks = new InstancedMesh(
			new CylinderGeometry(0.18, 0.22, 1, 6),
			this.#bark,
			spots.length
		);
		const some = scatter();
		const at = new Matrix4();
		for (const [i, [east, north]] of spots.entries()) {
			const size = 0.8 + some() * 0.5;
			at.makeScale(2.6 * size, 3.2 * size, 2.6 * size).setPosition(east, 5.4 * size, -north);
			crowns.setMatrixAt(i, at);
			crowns.setColorAt(i, new Color(LEAVES[i % LEAVES.length]));
			at.makeScale(1, 3.4 * size, 1).setPosition(east, 1.7 * size, -north);
			trunks.setMatrixAt(i, at);
		}
		return [crowns, trunks];
	}

	/**
	 * Ready to be drawn from where someone stands in the home, before the home itself. `north` is
	 * in degrees clockwise from up on the drawing, and `middle` the home's own middle there.
	 */
	seenBy(
		eye: PerspectiveCamera,
		{ north, floor, middle }: { north: number; floor: number; middle: { x: number; z: number } }
	) {
		this.#turn.rotation.y = (-north * Math.PI) / 180;
		this.#turn.position.set(middle.x, -(floor * STOREY_M + PLINTH_M), middle.z);
		this.#camera.fov = eye.fov;
		this.#camera.aspect = eye.aspect;
		this.#camera.view = eye.view && { ...eye.view };
		this.#camera.position.copy(eye.position);
		this.#camera.quaternion.copy(eye.quaternion);
		this.#camera.updateProjectionMatrix();
		return { scene: this.#scene, camera: this.#camera };
	}

	dispose() {
		this.#scene.traverse((one) => {
			if (one instanceof Mesh || one instanceof LineSegments)
				(one.geometry as BufferGeometry).dispose();
			if (one instanceof InstancedMesh) one.dispose();
		});
		for (const one of [this.#sky, this.#paint, this.#leaf, this.#edge, this.#bark]) one.dispose();
	}
}
