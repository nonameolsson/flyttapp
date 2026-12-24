// What the camera view needs from the phone (spec 7.8): the camera's picture,
// where the phone is and which way it points. All of it is asked for only after
// a tap and stays in this object: never sent, stored or logged.
import type { Fix } from '#lib/map/near.ts';
import {
	compassHolds,
	declination,
	eased,
	lookFrom,
	northOffset,
	turn,
	type Look
} from './look.ts';

/** What the view cannot do without. A missing picture is not one of them. */
export type SightProblem = 'motion' | 'compass' | 'position_denied' | 'position';

/** An iPhone's events also carry the compass. */
type AppleOrientation = DeviceOrientationEvent & {
	webkitCompassHeading?: number;
	webkitCompassAccuracy?: number;
};
type AsksFirst = { requestPermission?: (absolute?: boolean) => Promise<PermissionState> };

/** A phone with a compass has said so long before this. */
const COMPASS_MS = 4000;
const POSITION_MS = 20_000;
/** How much of each new reading is taken in: calm, without lagging behind the hand. */
const LOOK_PART = 0.35;
const OFFSET_PART = 0.05;
/** An iPhone's compass that may be off by more than this many degrees is said to be unsure. */
const UNSURE_DEGREES = 25;

/** Whether this browser has a camera and tells how the phone is held. */
export function canLook(): boolean {
	return (
		typeof navigator.mediaDevices?.getUserMedia === 'function' && 'DeviceOrientationEvent' in window
	);
}

export class Sight {
	stream = $state.raw<MediaStream | null>(null);
	/** The camera was refused or is missing: the signs show without a picture. */
	noPicture = $state(false);
	fix = $state.raw<Fix | null>(null);
	look = $state.raw<Look | null>(null);
	unsure = $state(false);
	problem = $state<SightProblem | null>(null);
	/** The phone's questions are being answered. */
	asking = $state(false);

	/** Counts the starts, so that an answer to an earlier one is dropped. */
	#run = 0;
	#watch: number | null = null;
	#timer: ReturnType<typeof setTimeout> | undefined;
	#offset: { degrees: number; sure: boolean } | null = null;
	#apple = false;
	#lock: WakeLockSentinel | null = null;

	/** Call it straight from a tap: an iPhone only then asks about the motion sensors. */
	async start() {
		this.stop();
		const run = this.#run;
		this.asking = true;
		// One question at a time, the one that needs the tap first.
		const allowed = await this.#askMotion();
		if (run !== this.#run) return;
		if (!allowed) return this.#fail('motion');
		window.addEventListener('deviceorientationabsolute', this.#turned);
		window.addEventListener('deviceorientation', this.#turned);
		await this.#openCamera(run);
		if (run !== this.#run) return;
		this.asking = false;
		this.#timer = setTimeout(() => {
			if (!this.look) this.#fail('compass');
		}, COMPASS_MS);
		this.#findPosition();
		document.addEventListener('visibilitychange', this.#seen);
		void this.#stayAwake(run);
	}

	stop() {
		this.#run += 1;
		clearTimeout(this.#timer);
		window.removeEventListener('deviceorientationabsolute', this.#turned);
		window.removeEventListener('deviceorientation', this.#turned);
		document.removeEventListener('visibilitychange', this.#seen);
		if (this.#watch !== null) navigator.geolocation.clearWatch(this.#watch);
		this.#watch = null;
		this.#closeCamera();
		void this.#lock?.release().catch(() => {});
		this.#lock = null;
		this.#offset = null;
		this.#apple = false;
		this.fix = null;
		this.look = null;
		this.problem = null;
		this.noPicture = false;
		this.unsure = false;
		this.asking = false;
	}

	#fail(problem: SightProblem) {
		this.stop();
		this.problem = problem;
	}

	async #askMotion(): Promise<boolean> {
		const { requestPermission } = DeviceOrientationEvent as unknown as AsksFirst;
		if (!requestPermission) return true;
		try {
			return (await requestPermission.call(DeviceOrientationEvent, true)) === 'granted';
		} catch {
			return false;
		}
	}

	async #openCamera(run: number) {
		try {
			const stream = await navigator.mediaDevices.getUserMedia({
				audio: false,
				video: {
					facingMode: { ideal: 'environment' },
					width: { ideal: 1920 },
					height: { ideal: 1080 }
				}
			});
			if (run !== this.#run) {
				for (const track of stream.getTracks()) track.stop();
				return;
			}
			this.stream = stream;
			this.noPicture = false;
		} catch {
			if (run === this.#run) this.noPicture = true;
		}
	}

	#closeCamera() {
		for (const track of this.stream?.getTracks() ?? []) track.stop();
		this.stream = null;
	}

	#findPosition() {
		if (!('geolocation' in navigator)) return this.#fail('position');
		this.#watch = navigator.geolocation.watchPosition(
			({ coords: { latitude, longitude, accuracy } }) => {
				this.fix = { lat: latitude, lng: longitude, accuracy };
			},
			(error) => {
				if (error.code === error.PERMISSION_DENIED) this.#fail('position_denied');
				// A signal lost along the way keeps the last position.
				else if (!this.fix) this.#fail('position');
			},
			{ enableHighAccuracy: true, timeout: POSITION_MS, maximumAge: 5000 }
		);
	}

	#turned = (event: Event) => {
		const { alpha, beta, gamma, absolute, webkitCompassHeading, webkitCompassAccuracy } =
			event as AppleOrientation;
		if (alpha === null || beta === null || gamma === null) return;
		if (typeof webkitCompassHeading === 'number') {
			this.#apple = true;
			const accuracy = webkitCompassAccuracy ?? 0;
			// Below zero the compass has nothing to say.
			const works = accuracy >= 0 && webkitCompassHeading >= 0;
			this.unsure = !works || accuracy > UNSURE_DEGREES;
			if (works) this.#tieToNorth(alpha, webkitCompassHeading, compassHolds(beta, gamma));
			if (!this.#offset) return;
		} else if (this.#apple || !absolute) return;
		// A compass points to magnetic north.
		const north = alpha + (this.#offset?.degrees ?? 0) - (this.fix ? declination(this.fix) : 0);
		const look = lookFrom(north, beta, gamma, screen.orientation?.angle ?? 0);
		this.look = eased(this.look, look, LOOK_PART);
	};

	/**
	 * An iPhone's angles are steady but count from anywhere; its compass knows
	 * north, but only while the phone is not held upright. So the compass sets
	 * where north is as the phone is raised, and the angles keep it from there.
	 */
	#tieToNorth(alpha: number, heading: number, sure: boolean) {
		const degrees = northOffset(alpha, heading);
		const was = this.#offset;
		// Opened with the phone already upright: a guess, until there is better.
		if (!was || (sure && !was.sure)) this.#offset = { degrees, sure };
		else if (sure) {
			was.degrees = turn(was.degrees + turn(degrees - was.degrees) * OFFSET_PART);
		}
	}

	/** Behind another app the camera is off; back again it may need a new start. */
	#seen = () => {
		const hidden = document.visibilityState === 'hidden';
		const tracks = this.stream?.getTracks() ?? [];
		for (const track of tracks) track.enabled = !hidden;
		if (hidden) return;
		if (tracks.some((track) => track.readyState === 'ended')) {
			this.#closeCamera();
			void this.#openCamera(this.#run);
		}
		void this.#stayAwake(this.#run);
	};

	/** Looking around touches nothing, so the screen would go dark. */
	async #stayAwake(run: number) {
		try {
			const lock = await navigator.wakeLock?.request('screen');
			if (run === this.#run) this.#lock = lock ?? null;
			else await lock?.release();
		} catch {
			// Low power, or a browser without it: the screen dims as always.
		}
	}
}
