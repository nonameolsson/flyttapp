/** Long enough for a phone to find itself outdoors after the question about permission. */
const LOCATE_TIMEOUT_MS = 20_000;

/** A position that may be off by more than this is shown as a warning: the pin and travel times would mislead. */
export const ROUGH_POSITION_METERS = 100;

/** Why the phone's position could not be used. */
export type PositionProblem = 'denied' | 'unavailable';

/**
 * Where the member stands, for a listing added on the spot (issue #195, spec
 * 5). Asked for only at a tap, read once, and kept on the page until the form
 * is saved.
 */
export class StandingPosition {
	/** The position, with how many metres it may be off (null: saved earlier, no longer known). */
	here = $state.raw<{ lat: number; lng: number; accuracy: number | null } | null>(null);
	locating = $state(false);
	problem = $state<PositionProblem | null>(null);
	/** The position is too inexact to trust without a look. */
	rough = $derived((this.here?.accuracy ?? 0) > ROUGH_POSITION_METERS);
	// Counts the questions, so an answer that comes after a reset is dropped.
	#asked = 0;

	/** Looks the position up; one the member already has stays until a better one comes. */
	locate() {
		if (this.locating) return;
		this.problem = null;
		if (!('geolocation' in navigator)) {
			this.problem = 'unavailable';
			return;
		}
		const asked = ++this.#asked;
		this.locating = true;
		navigator.geolocation.getCurrentPosition(
			({ coords }) => {
				if (asked !== this.#asked) return;
				this.locating = false;
				// A new try that came out worse does not replace what the member had.
				if (this.here?.accuracy != null && this.here.accuracy < coords.accuracy) return;
				this.here = { lat: coords.latitude, lng: coords.longitude, accuracy: coords.accuracy };
			},
			(error) => {
				if (asked !== this.#asked) return;
				this.locating = false;
				this.problem = error.code === error.PERMISSION_DENIED ? 'denied' : 'unavailable';
			},
			{ enableHighAccuracy: true, timeout: LOCATE_TIMEOUT_MS, maximumAge: 0 }
		);
	}

	/** Puts back a position from a kept draft or a saved home. */
	restore(here: StandingPosition['here']) {
		this.clear();
		this.here = here;
	}

	/** Takes the position off the listing, or drops the question still being asked. */
	clear() {
		this.#asked += 1;
		this.here = null;
		this.locating = false;
		this.problem = null;
	}
}
