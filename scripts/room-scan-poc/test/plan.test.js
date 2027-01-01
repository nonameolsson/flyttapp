import assert from 'node:assert/strict';
import { test } from 'node:test';
import { example } from '../www/example.js';
import { accuracy, floorPlan, typedLength } from '../www/plan.js';

const near = (actual, expected) =>
	assert.ok(Math.abs(actual - expected) < 0.01, `${actual} is not ${expected}`);

test('a room scanned askew comes out level, in centimetres', () => {
	const plan = floorPlan(example);
	near(plan.width, 412);
	near(plan.height, 326);
	assert.deepEqual(
		plan.walls.map((wall) => wall.length),
		[412, 326, 412, 326]
	);
	for (const { from, to } of plan.walls)
		assert.ok(Math.abs(from[0] - to[0]) < 0.01 || Math.abs(from[1] - to[1]) < 0.01);
});

test('a door stands in its wall and furniture inside the room', () => {
	const plan = floorPlan(example);
	near(plan.doors[0].from[0], 0);
	near(plan.doors[0].to[0], 0);
	near(Math.abs(plan.doors[0].to[1] - plan.doors[0].from[1]), 83);
	for (const [x, y] of plan.objects.flatMap((object) => object.corners))
		assert.ok(x >= 0 && x <= 412 && y >= 0 && y <= 326);
	// The bookcase stands along the right-hand wall: 30 cm deep that way, 80 cm the other.
	const xs = plan.objects[2].corners.map(([x]) => x);
	near(Math.max(...xs) - Math.min(...xs), 30);
});

test('a scan without walls gives no plan', () => {
	assert.equal(floorPlan({ ...example, walls: [] }), null);
});

test('a length can be typed in centimetres or metres', () => {
	assert.equal(typedLength('412'), 412);
	assert.equal(typedLength('412,5 cm'), 412.5);
	near(typedLength('4,12 m'), 412);
	assert.equal(typedLength('fyra'), null);
	assert.equal(typedLength(''), null);
});

test('the difference from the tape', () => {
	assert.equal(accuracy([]), null);
	assert.deepEqual(
		accuracy([
			{ scanned: 412, tape: 410 },
			{ scanned: 326, tape: 331 }
		]),
		{ count: 2, largest: 5, median: 3.5 }
	);
});
