import { example } from './example.js';
import { accuracy, floorPlan, typedLength } from './plan.js';

const el = (id) => document.getElementById(id);
// Put there by the iPhone app (RoomScanPlugin.swift); missing in a browser.
const scanner = window.Capacitor?.Plugins?.RoomScan;

const KINDS = {
	bathtub: 'Badkar',
	bed: 'Säng',
	chair: 'Stol',
	dishwasher: 'Diskmaskin',
	fireplace: 'Eldstad',
	oven: 'Ugn',
	refrigerator: 'Kylskåp',
	sink: 'Handfat',
	sofa: 'Soffa',
	stairs: 'Trappa',
	storage: 'Förvaring',
	stove: 'Spis',
	table: 'Bord',
	television: 'Tv',
	toilet: 'Toalett',
	washerDryer: 'Tvättmaskin'
};
const PROBLEMS = {
	cancelled: 'Skanningen avbröts.',
	no_camera: 'Appen får inte använda kameran. Tillåt det i Inställningar > Appar > Rumsskanning.',
	unsupported: 'Den här telefonen har ingen LiDAR. Det behövs en iPhone Pro, 12 Pro eller senare.'
};

const say = (text) => (el('status').textContent = text);
const cm = (number) => `${String(Math.round(number * 10) / 10).replace('.', ',')} cm`;

function draw(tag, attributes, text) {
	const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
	for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
	if (text) node.textContent = text;
	el('plan').append(node);
}

const line = (part, name) =>
	draw('line', {
		x1: part.from[0],
		y1: part.from[1],
		x2: part.to[0],
		y2: part.to[1],
		class: name
	});

function drawPlan(plan) {
	const edge = 40;
	el('plan').replaceChildren();
	el('plan').setAttribute(
		'viewBox',
		`${-edge} ${-edge} ${plan.width + 2 * edge} ${plan.height + 2 * edge}`
	);
	for (const object of plan.objects) {
		draw('polygon', { points: object.corners.map((corner) => corner.join()).join(' ') });
		const [x, y] = [0, 1].map((i) => object.corners.reduce((sum, c) => sum + c[i], 0) / 4);
		draw('text', { x, y }, KINDS[object.kind] ?? object.kind);
	}
	for (const wall of plan.walls) line(wall, 'wall');
	for (const door of plan.doors) line(door, 'door');
	for (const window of plan.windows) line(window, 'window');
	plan.walls.forEach((wall, i) => {
		// The wall's number, outside the room.
		const x = (wall.from[0] + wall.to[0]) / 2;
		const y = (wall.from[1] + wall.to[1]) / 2;
		const [dx, dy] = [x - plan.width / 2, y - plan.height / 2];
		const away = 22 / (Math.hypot(dx, dy) || 1);
		draw('text', { x: x + dx * away, y: y + dy * away }, String(i + 1));
	});
}

function listWalls(plan) {
	const tape = new Map();
	el('accuracy').textContent = '';
	el('walls').replaceChildren(
		...plan.walls.map((wall, i) => {
			const row = document.createElement('tr');
			const difference = document.createElement('td');
			const input = document.createElement('input');
			input.inputMode = 'decimal';
			input.setAttribute('aria-label', `Vägg ${i + 1} med måttband, i centimeter`);
			input.addEventListener('input', () => {
				const typed = typedLength(input.value);
				if (typed === null) tape.delete(i);
				else tape.set(i, { scanned: wall.length, tape: typed });
				difference.textContent = typed === null ? '' : cm(Math.abs(wall.length - typed));
				const sum = accuracy([...tape.values()]);
				el('accuracy').textContent = sum
					? `Mätta väggar: ${sum.count}. Största skillnad ${cm(sum.largest)}, i mitten ${cm(sum.median)}.`
					: '';
			});
			const cells = [
				String(i + 1),
				cm(wall.length) + (wall.sure ? '' : ' (osäker)') + (wall.curved ? ' (böjd)' : '')
			].map((text) => {
				const cell = document.createElement('td');
				cell.textContent = text;
				return cell;
			});
			const field = document.createElement('td');
			field.append(input);
			row.append(...cells, field, difference);
			return row;
		})
	);
	return tape;
}

let shown = null;

function show(scan, title) {
	const plan = floorPlan(scan);
	if (!plan) {
		el('result').hidden = true;
		say('Inga väggar hittades. Gå runt i rummet och peka på väggarna uppifrån och ner.');
		return;
	}
	say('');
	el('result').hidden = false;
	el('title').textContent = title;
	drawPlan(plan);
	shown = { scan, tape: listWalls(plan) };
	const found = [
		...plan.doors.map((door) => ['Dörr eller öppning', door.length, door.height]),
		...plan.windows.map((window) => ['Fönster', window.length, window.height]),
		...plan.objects.map((o) => [KINDS[o.kind] ?? o.kind, o.width, o.depth, o.height])
	].map(([name, ...sizes]) => {
		const item = document.createElement('li');
		item.textContent = `${name}: ${sizes.join(' × ')} cm`;
		return item;
	});
	el('found').replaceChildren(...found);
	el('title').focus();
}

el('scan').addEventListener('click', async () => {
	el('scan').disabled = true;
	say('Öppnar kameran…');
	try {
		show(await scanner.scan(), 'Ditt rum');
	} catch (error) {
		say(PROBLEMS[error.code] ?? `Skanningen misslyckades: ${error.message}`);
	}
	el('scan').disabled = false;
});

el('example').addEventListener('click', () => show(example, 'Ett påhittat rum'));

el('copy').addEventListener('click', async () => {
	const tape = [...shown.tape].map(([wall, { tape }]) => ({ wall: wall + 1, cm: tape }));
	try {
		await navigator.clipboard.writeText(JSON.stringify({ scan: shown.scan, tape }));
		el('copy').textContent = 'Kopierat';
	} catch {
		el('copy').textContent = 'Det gick inte att kopiera';
	}
	setTimeout(() => (el('copy').textContent = 'Kopiera resultatet'), 2000);
});

if (!scanner) {
	el('scan').disabled = true;
	say('Skanning finns bara i iPhone-appen. Här kan du titta på ett påhittat rum.');
} else {
	const { supported } = await scanner.isSupported();
	if (!supported) {
		el('scan').disabled = true;
		say(PROBLEMS.unsupported);
	}
}
