import { homeModel, type Line } from '#lib/plan-model.ts';
import type { Point, Room } from '#lib/furniture.ts';
import {
	balconyWay,
	compassWay,
	disagree,
	northFromBalcony,
	sunInHome,
	towardsSun
} from '#lib/plan-sun.ts';
import { m } from '#lib/paraglide/messages.js';
import { facingLabel } from '#lib/surroundings/labels.ts';
import { SUN_DAYS, sunPosition, sunWindows, type Facing, type SunMonth } from '#lib/sun.ts';

const QUARTER_MS = 15 * 60_000;
/** The middle of Sweden, for a home whose position is not known. */
const SOMEWHERE = { lat: 59.3, lng: 15 };

type From = {
	rooms: () => Room[];
	doors: () => Point[];
	wardrobes: () => Room[];
	windows: () => Line[] | null;
	drawingCm: () => number | null;
	ratio: () => number | null;
	position: () => { lat: number; lng: number } | null;
	/** North as a member set it, and as AI read it off the drawing. */
	saved: () => number | null;
	read: () => number | null;
	/** The way the balcony faces, as the ad says or a member picked under About the area. */
	facing: () => Facing | null;
};

/** The sun in the 3D view (spec 7.21): the day and time a member looks at, and where north is. */
export class HomeSun {
	#from: From;
	on = $state(false);
	month = $state<SunMonth>('march');
	/** The arrow while a member turns it, and how it stood when they began. */
	turning = $state<number | null>(null);
	#began = $state(0);
	/** The time picked, as time after midnight UTC, so that it stays when the month changes. */
	#picked = $state<number | null>(null);

	constructor(from: From) {
		this.#from = from;
	}

	/** Turned and not saved. */
	readonly unsaved = $derived(this.turning !== null && this.turning !== this.#began);
	turn() {
		this.turning = this.#began = (Math.round((this.north?.at ?? 0) / 5) * 5) % 360;
	}

	readonly home = $derived.by(() => {
		const { rooms, doors, wardrobes, windows, drawingCm, ratio } = this.#from;
		const [cm, shape] = [drawingCm(), ratio()];
		return cm && shape
			? homeModel(rooms(), doors(), cm, shape, wardrobes(), windows() ?? [])
			: null;
	});
	readonly positionKnown = $derived.by(() => this.#from.position() !== null);
	readonly #place = $derived.by(() => this.#from.position() ?? SOMEWHERE);
	readonly #balcony = $derived(this.home && balconyWay(this.home));
	readonly north = $derived.by((): { at: number; by: 'member' | 'drawing' | 'balcony' } | null => {
		const { saved, read, facing } = this.#from;
		const [member, drawing, way] = [this.turning ?? saved(), read(), facing()];
		if (member !== null) return { at: member, by: 'member' };
		if (drawing !== null) return { at: drawing, by: 'drawing' };
		if (this.#balcony === null || !way) return null;
		return { at: northFromBalcony(this.#balcony, way), by: 'balcony' };
	});
	/** What a north says about the home: the way the balcony faces, or the top of the drawing. */
	readonly faces = $derived({
		balcony: this.#balcony !== null,
		way: compassWay(this.#balcony ?? 0, this.north?.at ?? 0)
	});
	readonly facesText = $derived.by(() => {
		const way = facingLabel[this.faces.way]().toLowerCase();
		return this.faces.balcony ? m.sun_way_balcony({ way }) : m.sun_way_up({ way });
	});
	/** The way that the balcony should face by what is said elsewhere, when that is another. */
	readonly disagrees = $derived.by(() => {
		const way = this.#from.facing();
		if (!way || !this.north || this.#balcony === null) return null;
		return disagree(this.north.at, northFromBalcony(this.#balcony, way)) ? way : null;
	});

	readonly #date = $derived(SUN_DAYS.find(({ month }) => month === this.month)!.date);
	/** From when to when the sun is up; null in the far north's winter. */
	readonly daylight = $derived.by(() => {
		const { lat, lng } = this.#place;
		const [day] = sunWindows(lat, lng, this.#date, () => true).windows;
		return day ? { from: Date.parse(day.from), to: Date.parse(day.to) } : null;
	});
	/** Without the windows only a balcony or patio can be told; a balcony door alone says too little of a room. */
	readonly #windowed = $derived.by(() => Boolean(this.#from.windows()?.length));
	readonly rooms = $derived.by(() => {
		const home = this.home;
		if (!this.on || !home || !this.north) return [];
		const all = sunInHome(home, this.north.at, this.#place, this.#date);
		return this.#windowed ? all : all.filter(({ room }) => home.floors[room].outside);
	});
	#litAt(time: number) {
		return this.rooms.filter(({ windows }) =>
			windows.some(({ from, to }) => time >= Date.parse(from) && time < Date.parse(to))
		);
	}
	/** Until a time is picked: when the sun is in the most rooms. */
	readonly time = $derived.by(() => {
		if (!this.daylight) return null;
		const { from, to } = this.daylight;
		if (this.#picked !== null)
			return Math.min(to, Math.max(from, Date.parse(this.#date) + this.#picked));
		const counts: { time: number; count: number }[] = [];
		for (let time = from; time < to; time += QUARTER_MS)
			counts.push({ time, count: this.#litAt(time).length });
		const most = Math.max(...counts.map(({ count }) => count));
		const best = counts.filter(({ count }) => count === most);
		// In the middle of it, as the sun only grazes the walls at first.
		return best[Math.floor(best.length / 2)].time;
	});
	set picked(time: number) {
		this.#picked = time - Date.parse(this.#date);
	}
	/** The rooms with sun at that time. */
	readonly lit = $derived(this.time === null ? [] : this.#litAt(this.time).map(({ room }) => room));
	/** Where the light comes from in 3D: null while the sun is not shown. */
	readonly light = $derived.by(() => {
		if (!this.on || !this.north || this.time === null) return null;
		const sun = sunPosition(this.time, this.#place.lat, this.#place.lng);
		return {
			...towardsSun(sun, this.north.at),
			elevation: sun.elevation,
			north: this.north.at,
			// Rooms whose windows are unknown would look as if they never had sun.
			plain: !this.#windowed
		};
	});
}
