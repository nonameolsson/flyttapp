// "Near me" on the map (spec 7.8, issue #194): follows the phone's position
// while the map is on screen. Asked for only after a tap. The position stays
// in this object: never sent, stored or logged.
import { worthMoving, type Fix } from './near.ts';

/** Why the position could not be used. */
export type NearProblem = 'denied' | 'unavailable';

/** Long enough for a phone to find itself outdoors after the question about permission. */
const TIMEOUT_MS = 20_000;

/**
 * Whether "Near me" was on when the map was left, so that opening a home and
 * going back keeps it, as does a reload of the tab (a phone often reloads an
 * installed app). Only that it was on: the position is never kept.
 */
let wanted = false;
const WANTED_KEY = 'flyttapp.near';

/** The tab's own storage, which some browsers refuse. */
function keep(on: boolean) {
	wanted = on;
	try {
		if (on) sessionStorage.setItem(WANTED_KEY, '1');
		else sessionStorage.removeItem(WANTED_KEY);
	} catch {
		// It is then kept only as long as the page is.
	}
}

function kept(): boolean {
	try {
		return wanted || sessionStorage.getItem(WANTED_KEY) === '1';
	} catch {
		return wanted;
	}
}

/** Turns "Near me" off for the next map, at sign-out and between tests. */
export function forgetNearMe() {
	keep(false);
}

export class NearMe {
	/** Turned on: the position is being watched. */
	on = $state(false);
	/** The map moves with the member, until the map is moved by hand. */
	following = $state(false);
	/** Zoomed by hand while following: the map keeps the member in the middle at that zoom. */
	ownZoom = $state(false);
	/** Refused again after trying again. */
	stillDenied = $state(false);
	#denied = false;
	fix = $state.raw<Fix | null>(null);
	problem = $state<NearProblem | null>(null);
	/** Asked, and no answer yet. */
	asking = $derived(this.on && this.fix === null && this.problem === null);
	#watch: number | null = null;

	/** Whether it was left on: what a new map starts with. */
	get wanted() {
		return kept();
	}

	/** The button: turns it on, brings the map back to the member, or turns it off. */
	toggle() {
		if (!this.on) {
			this.#follow();
			this.#start();
		} else if (!this.following) {
			this.#follow();
		} else {
			this.stop();
		}
	}

	/** Picks up again on a map that is opened anew, without moving it. */
	resume() {
		if (kept() && !this.on) this.#start();
	}

	/** The member looks at something else: the dot stays, the map stops moving. */
	unfollow() {
		this.following = false;
	}

	#follow() {
		this.following = true;
		this.ownZoom = false;
	}

	stop() {
		keep(false);
		this.#clear();
		this.on = false;
		this.following = false;
		this.fix = null;
		this.problem = null;
	}

	/** The map goes away: stops watching, and remembers that it was on. */
	leave() {
		this.#clear();
		this.on = false;
		this.fix = null;
	}

	#clear() {
		if (this.#watch !== null) navigator.geolocation.clearWatch(this.#watch);
		this.#watch = null;
	}

	#start() {
		this.problem = null;
		if (!('geolocation' in navigator)) {
			this.#fail('unavailable');
			return;
		}
		this.#clear();
		keep(true);
		this.on = true;
		this.#watch = navigator.geolocation.watchPosition(
			({ coords }) => {
				const fix = {
					lat: coords.latitude,
					lng: coords.longitude,
					accuracy: coords.accuracy,
					heading: Number.isFinite(coords.heading) ? coords.heading : null
				};
				this.problem = null;
				this.#denied = false;
				if (worthMoving(this.fix, fix)) this.fix = fix;
			},
			(error) => {
				if (error.code === error.PERMISSION_DENIED) this.#fail('denied');
				// A lost signal along the way keeps the last position.
				else if (this.fix === null) this.#fail('unavailable');
			},
			{ enableHighAccuracy: true, timeout: TIMEOUT_MS, maximumAge: 5000 }
		);
	}

	#fail(problem: NearProblem) {
		this.stop();
		if (problem === 'denied') {
			this.stillDenied = this.#denied;
			this.#denied = true;
		}
		this.problem = problem;
	}
}
