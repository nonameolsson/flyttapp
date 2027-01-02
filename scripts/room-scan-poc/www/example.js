// A made-up room, 412 by 326 cm and standing askew as a real scan does, so that the
// page can be looked at without a phone.
const askew = 0.35;
const at = (x, z, y = 1.2) => [
	x * Math.cos(askew) - z * Math.sin(askew),
	y,
	x * Math.sin(askew) + z * Math.cos(askew)
];
const way = (angle) => [Math.cos(askew + angle), Math.sin(askew + angle)];
const part = (kind, width, height, depth, centre, angle) => ({
	kind,
	confidence: 'high',
	width,
	height,
	depth,
	centre,
	along: way(angle)
});
const q = Math.PI / 2;

export const example = {
	walls: [
		part('wall', 4.12, 2.5, 0, at(2.06, 0), 0),
		part('wall', 3.26, 2.5, 0, at(4.12, 1.63), q),
		part('wall', 4.12, 2.5, 0, at(2.06, 3.26), 2 * q),
		part('wall', 3.26, 2.5, 0, at(0, 1.63), 3 * q)
	],
	doors: [part('door(isOpen: false)', 0.83, 2.04, 0, at(0, 2.5), q)],
	windows: [part('window', 1.4, 1.2, 0, at(2.2, 0, 1.5), 0)],
	openings: [],
	objects: [
		part('sofa', 2.1, 0.82, 0.92, at(2.4, 2.78, 0.41), 0),
		part('table', 1.1, 0.45, 0.6, at(2.4, 1.7, 0.22), 0),
		part('storage', 0.8, 2.02, 0.3, at(3.94, 0.7, 1.01), q)
	]
};
