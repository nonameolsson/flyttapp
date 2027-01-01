// From what the phone scanned to a floor plan in centimetres. No browser and no
// phone in here, so that it can be tested with `npm test`.

/** The two ends on the floor of something flat: a wall, door or window. In metres. */
function ends(part) {
	const length = Math.hypot(part.along[0], part.along[1]) || 1;
	const dx = ((part.along[0] / length) * part.width) / 2;
	const dz = ((part.along[1] / length) * part.width) / 2;
	const [x, , z] = part.centre;
	return [
		[x - dx, z - dz],
		[x + dx, z + dz]
	];
}

/** The four corners on the floor of a piece of furniture. In metres. */
function corners(part) {
	const length = Math.hypot(part.along[0], part.along[1]) || 1;
	const ax = part.along[0] / length;
	const az = part.along[1] / length;
	const [x, , z] = part.centre;
	return [
		[-1, -1],
		[1, -1],
		[1, 1],
		[-1, 1]
	].map(([w, d]) => [
		x + (ax * w * part.width) / 2 - (az * d * part.depth) / 2,
		z + (az * w * part.width) / 2 + (ax * d * part.depth) / 2
	]);
}

/**
 * The room seen from above, turned so that its longest wall is level, and moved so
 * that its walls start at 0,0. All numbers are centimetres.
 */
export function floorPlan(scan) {
	if (!scan.walls.length) return null;
	const longest = scan.walls.reduce((a, b) => (b.width > a.width ? b : a));
	const turn = -Math.atan2(longest.along[1], longest.along[0]);
	const level = ([x, z]) => [
		100 * (x * Math.cos(turn) - z * Math.sin(turn)),
		100 * (x * Math.sin(turn) + z * Math.cos(turn))
	];
	const walls = scan.walls.map((wall) => ends(wall).map(level));
	const xs = walls.flat().map(([x]) => x);
	const ys = walls.flat().map(([, y]) => y);
	const left = Math.min(...xs);
	const top = Math.min(...ys);
	const place = (point) => {
		const [x, y] = level(point);
		return [x - left, y - top];
	};
	const flat = (part) => ({
		kind: part.kind,
		from: place(ends(part)[0]),
		to: place(ends(part)[1]),
		length: Math.round(part.width * 100),
		height: Math.round(part.height * 100),
		sure: part.confidence === 'high',
		curved: Boolean(part.curved)
	});
	return {
		width: Math.max(...xs) - left,
		height: Math.max(...ys) - top,
		walls: scan.walls.map(flat),
		doors: [...scan.doors, ...scan.openings].map(flat),
		windows: scan.windows.map(flat),
		objects: scan.objects.map((part) => ({
			kind: part.kind,
			corners: corners(part).map(place),
			width: Math.round(part.width * 100),
			depth: Math.round(part.depth * 100),
			height: Math.round(part.height * 100)
		}))
	};
}

/** Centimetres as typed ("412", "412,5", "4,12 m"), or null. */
export function typedLength(text) {
	const match = /^\s*(\d+(?:[.,]\d+)?)\s*(cm|m)?\s*$/i.exec(text);
	if (!match) return null;
	const number = Number(match[1].replace(',', '.'));
	return match[2]?.toLowerCase() === 'm' ? number * 100 : number;
}

/** How far the scan is from the tape: the largest and the middle difference, in cm. */
export function accuracy(pairs) {
	const off = pairs.map(({ scanned, tape }) => Math.abs(scanned - tape)).sort((a, b) => a - b);
	if (!off.length) return null;
	const middle = off.length >> 1;
	return {
		count: off.length,
		largest: off[off.length - 1],
		median: off.length % 2 ? off[middle] : (off[middle - 1] + off[middle]) / 2
	};
}
