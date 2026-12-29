<script lang="ts">
	// A listing's photos at full size: the strip on the listing page opens
	// this over the whole screen. Swipe or use the arrows to page through;
	// double tap or pinch to look closer; drag down, Escape, the phone's back
	// gesture or the close button to go back to the page. The native dialog keeps focus inside and gives Escape
	// for free; a shallow history entry makes "back" close the photos instead
	// of leaving the listing.
	//
	// The photo grows out of its small picture on the page and goes back into it
	// (`small`). Closing is over at once for everything but the eye: the dialog
	// has closed, and focus and taps are back on the page, while its last picture
	// fades (`display` and `overlay` in the transition below).
	import { tick, untrack, type Snippet } from 'svelte';
	import { on } from 'svelte/events';
	import { pushState } from '$app/navigation';
	import { page } from '$app/state';
	import { m } from '#lib/paraglide/messages.js';
	import { dev } from '$app/env';
	import { largeImage, thumbnail, viewerSide } from '#lib/listings/images.ts';
	import { AS_FULL, asSmall, seenPart } from '#lib/listings/photo-flight.ts';
	import {
		DOUBLE_TAP_SCALE,
		heldInside,
		isDoubleTap,
		WHOLE,
		zoomAt,
		type Point,
		type Tap,
		type Zoom
	} from '#lib/listings/photo-zoom.ts';
	import { isEnlarged, resetPageSize } from '#lib/zoom/page-zoom.ts';
	import {
		closesOnRelease,
		isVerticalDrag,
		releaseSpeed,
		SWIPE_HINT_KEY,
		ZOOM_HINT_KEY,
		TAP_SLOP,
		traced,
		wasTap,
		type Trace
	} from '#lib/listings/viewer.ts';

	let {
		images,
		drawings = [],
		files = [],
		ondrawing,
		ids,
		title,
		small,
		onclose,
		context
	}: {
		images: string[];
		/** The images that are floor plans, shown on white. */
		drawings?: string[];
		/** Floor plans that open outside the app, each a card after the images. */
		files?: { url: string; name: string; label: string }[];
		/** A drawing is here, also when it was not there for the page. */
		ondrawing?: (image: string, picture: HTMLImageElement) => void;
		/**
		 * One per photo, for a list that can change while the viewer is open:
		 * it then stays on the photo shown, and closes when that one is gone.
		 */
		ids?: string[];
		title: string;
		/** The small picture of a photo on the page, which it grows out of and goes back into. */
		small?: (index: number) => HTMLImageElement | null | undefined;
		/** What the household decides with, shown with the photos (address, score, Save). */
		context?: Snippet<[index: number]>;
		/** Called after the viewer closed, with the photo it was on, and its id if it is gone. */
		onclose?: (index: number, gone?: string) => void;
	} = $props();

	let dialog: HTMLDialogElement | undefined = $state();
	let track: HTMLDivElement | undefined = $state();
	let closeButton: HTMLButtonElement | undefined = $state();
	let index = $state(0);
	/** The id of the photo shown, which `index` follows. */
	let shown: string | undefined;
	/** The page has chosen another photo to show, whatever is in its place now. */
	let moved = false;
	/** Slides are rendered only once the viewer has opened, so nothing large loads before. */
	let opened = $state(false);
	/** The photos are on screen right now. */
	let photosOpen = $state(false);
	/** The longest side to ask the sources for on this screen. */
	let side = $state(2000);
	/** Photos whose larger rendition has loaded: until then the strip's own image shows. */
	let ready = $state<Record<string, boolean>>({});
	/** Photos whose small rendition failed: the saved photo shows instead. */
	let smallFailed = $state<Record<string, boolean>>({});
	/** Photos that could not be loaded at all. */
	let failed = $state<Record<string, boolean>>({});
	/** Photos whose final picture has come, or never will. */
	let settled = $state<Record<string, boolean>>({});
	/** The photo shown is taking long enough to say so. */
	let slow = $state(false);
	// eslint-disable-next-line svelte/prefer-svelte-reactivity -- bookkeeping only, never rendered
	const started = new Set<string>();

	let hint = $state(false);
	/** The first drawing on this device: says that it can be enlarged. */
	let zoomHint = $state(false);
	/** The size a drawing came in: it may be shown at up to twice that. */
	let sizes = $state<Record<string, { ratio: number; width: number }>>({});
	let drag = $state<{ x: number; y: number; dy: number; vertical: boolean } | null>(null);
	let settling = $state(false);
	let fingers = 0;
	let ignoreClick = false;
	/** The finger's last moments: a quick flick down closes too. */
	let trail: Trace[] = [];

	/** The photo shown, enlarged in its own place (never the whole page). */
	let zoom = $state.raw<Zoom>(WHOLE);
	const enlarged = $derived(zoom.scale > 1);
	/** Enlarged by a double tap or a key: it glides there. Fingers lead it themselves. */
	let gliding = $state(false);
	/** What the fingers (or the mouse) took hold of: the photo as it was, and where. */
	let grip: { zoom: Zoom; at: Point; spread: number } | null = null;
	let lastTap: Tap | null = null;
	/** Where the first finger came down. */
	let touchedAt: Point | null = null;
	/**
	 * The viewer pushed a history entry that "back" should spend on closing it.
	 * Kept here rather than read from page.state: refreshing the page's data
	 * (after Save) replaces the entry's state without going back.
	 */
	let ownsEntry = false;
	let swipedBack = false;

	/** The curve and times of the phone's sliding pages: in, and quicker out. */
	const FLIGHT_EASING = 'cubic-bezier(0.32, 0.72, 0, 1)';
	const FLIGHT_IN = 280;
	const FLIGHT_OUT = 240;
	/** The photo on its way between the two sizes, above everything else in the viewer. */
	let flier: HTMLImageElement | undefined = $state();
	/** The photo is on its way. */
	let flying = $state(false);
	/** Which photo that is. Only it is hidden: the track takes swipes all the while. */
	let flown = $state(-1);
	let flight: Animation | undefined;
	/** The small picture whose photo is up here: its place on the page is empty. */
	let lifted: HTMLImageElement | undefined;
	/**
	 * The page's small pictures, for the photos whose final picture has not
	 * loaded: each lies in the photo's place, at the size the photo will have,
	 * so nothing is blank on a slow connection and nothing jumps.
	 */
	let waiting = $state<Record<string, { ratio: number; width: number; picture: string }>>({});

	const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

	/** Opens the viewer at one photo; called from the strip on the page. */
	export async function open(at: number) {
		if (!dialog) return;
		endFlight();
		side = viewerSide(window.innerWidth, window.innerHeight, window.devicePixelRatio);
		index = at;
		shown = ids?.[at];
		// What could not be loaded last time gets another try.
		failed = {};
		opened = true;
		const from = small?.(at);
		waiting = {};
		zoom = WHOLE;
		images.forEach((image, i) => {
			const picture = small?.(i);
			if (!picture?.naturalWidth || ready[image]) return;
			waiting[image] = {
				ratio: picture.naturalWidth / picture.naturalHeight,
				width: picture.naturalWidth,
				picture: picture.currentSrc
			};
		});
		dialog.showModal();
		photosOpen = true;
		if (!ownsEntry) {
			void pushState('', { ...page.state, photoViewer: true });
			ownsEntry = true;
		}
		closeButton?.focus();
		await tick();
		// Jump, don't glide, to the photo that was tapped.
		track?.scrollTo({ left: at * track.clientWidth, behavior: 'instant' });
		if (from && (await flyIn(from, at))) return;
		if (dialog.open) showHintOnce();
	}

	/** The photo as it lies in the track. */
	function slideImage(at: number): HTMLImageElement | null | undefined {
		return track?.children[at]?.querySelector('img');
	}

	/** Takes the photo off the page: it is in one place at a time. */
	function lift(from: HTMLImageElement) {
		if (lifted === from) return;
		putBack();
		lifted = from;
		from.style.visibility = 'hidden';
		// For what the page has laid over it, such as the number of photos.
		from.dataset.lifted = '';
	}

	function putBack() {
		lifted?.style.removeProperty('visibility');
		lifted?.removeAttribute('data-lifted');
		lifted = undefined;
	}

	/** Lays the flying photo out as `picture`; false when it cannot be shown at once. */
	function board(picture: HTMLImageElement, box: DOMRect): boolean {
		if (!flier || box.width === 0 || box.height === 0) return false;
		if (flier.src !== picture.currentSrc) flier.src = picture.currentSrc;
		flier.style.left = `${box.left}px`;
		flier.style.top = `${box.top}px`;
		flier.style.width = `${box.width}px`;
		flier.style.height = `${box.height}px`;
		return flier.complete && flier.naturalWidth > 0;
	}

	/** The photo grows out of its small picture; false when it cannot, and the viewer only fades in. */
	async function flyIn(from: HTMLImageElement, at: number): Promise<boolean> {
		const slide = slideImage(at);
		const seen = seenPart(from);
		if (!flier || !slide || !seen || reduceMotion()) return false;
		const full = slide.getBoundingClientRect();
		flying = true;
		flown = at;
		if (!board(from, full)) {
			// The page shows this picture already, so it is a matter of a frame or two.
			await Promise.race([
				flier.decode().catch(() => {}),
				new Promise((resolve) => setTimeout(resolve, 100))
			]);
			// Closed, or paged on, in the meantime.
			if (!dialog?.open || !flying) return true;
			if (!flier.complete || flier.naturalWidth === 0) {
				flying = false;
				return false;
			}
		}
		lift(from);
		const start = asSmall(full, from.getBoundingClientRect(), seen);
		const going = flier.animate([start, AS_FULL], {
			duration: FLIGHT_IN,
			easing: FLIGHT_EASING,
			fill: 'both'
		});
		flight = going;
		void going.finished
			.then(async () => {
				if (flight !== going || !dialog?.open) return;
				// A picture that is here is drawn first; one that is not has its small
				// one lying in its place.
				if (slide.complete) await slide.decode().catch(() => {});
				if (flight !== going || !dialog?.open) return;
				endFlight();
				showHintOnce();
			})
			.catch(() => {});
		return true;
	}

	/** Back into the small picture, from wherever the finger let go. */
	function flyOut(to: HTMLImageElement, from: DOMRect, picture: HTMLImageElement) {
		const seen = seenPart(to);
		if (!flier || !seen || !board(picture, from)) return false;
		flying = true;
		flown = index;
		lift(to);
		const end = asSmall(from, to.getBoundingClientRect(), seen);
		land(
			flier.animate([AS_FULL, end], {
				duration: FLIGHT_OUT,
				easing: FLIGHT_EASING,
				fill: 'both'
			})
		);
		return true;
	}

	/** The small picture is back before the flying one goes, so its place is never empty. */
	function land(going: Animation) {
		flight = going;
		void going.finished
			.then(() => {
				if (flight === going) endFlight();
				if (!dialog?.open) putBack();
			})
			.catch(() => {});
	}

	/** The photo in the track takes over at once. */
	function endFlight() {
		const going = flight;
		flight = undefined;
		flying = false;
		going?.cancel();
	}

	/** Closing: the photo goes home, when its small picture is on the page and in view. */
	function flyHome(to: HTMLImageElement | null | undefined, from: DOMRect | undefined) {
		if (!to || reduceMotion()) return false;
		// Closed while it was still opening: the same way back.
		if (flight?.playState === 'running' && lifted === to) {
			flight.updatePlaybackRate(-1.2);
			land(flight);
			return true;
		}
		const slide = slideImage(index);
		if (!from || !slide) return false;
		// Its own picture may still be loading, and then the small one goes back.
		const picture = slide.complete && slide.naturalWidth > 0 ? slide : to;
		endFlight();
		return flyOut(to, from, picture);
	}

	/** Goes to another photo as the list changes: the next one before this is removed. */
	export function follow(id: string) {
		shown = id;
		moved = true;
	}

	export function close() {
		dialog?.close();
	}

	/**
	 * Focus never falls out of the open viewer: when the focused control goes
	 * away (Save becomes the Sparad stamp), close takes it.
	 */
	function onFocusOut(event: FocusEvent) {
		// Only a control taken off the page (Save becoming a stamp) strands
		// focus; Tab, Shift+Tab and clicks move it on by themselves.
		const left = event.target;
		if (!(left instanceof Node)) return;
		// The control is removed, and focus settles, after this event.
		requestAnimationFrame(() => {
			if (left.isConnected || !dialog?.open) return;
			if (!dialog.contains(document.activeElement)) closeButton?.focus();
		});
	}

	/** "Back" (the phone's gesture or the browser's button) closes the photos. */
	function onPopState(event: PopStateEvent) {
		ownsEntry = false;
		if (!dialog?.open) return;
		// Swiped back from the screen's edge: the phone has already shown the page.
		swipedBack = event.hasUAVisualTransition === true;
		dialog.close();
	}

	function onDialogClose() {
		photosOpen = false;
		const gone = shown !== undefined && !ids?.includes(shown) ? shown : undefined;
		const still = swipedBack || gone !== undefined || isEnlarged(window.visualViewport?.scale);
		swipedBack = false;
		const home = still ? null : small?.(index);
		// Where the finger let go of it, before the drag is forgotten.
		const from = slideImage(index)?.getBoundingClientRect();
		// The page behind has its own size, whatever the photo was enlarged to.
		resetPageSize();
		drag = null;
		grip = null;
		// The hint shows once; closing must not leave it to replay on the next open.
		hint = false;
		settling = false;
		if (ownsEntry) {
			ownsEntry = false;
			history.back();
		}
		// The page scrolls to the small picture and focuses it before it is measured.
		onclose?.(index, gone);
		if (!flyHome(home, from)) {
			endFlight();
			putBack();
		}
		zoom = WHOLE;
	}

	/** What a slide shows: the strip's own small photo until the larger one has loaded. */
	function shownImage(i: number): string {
		if (ready[images[i]]) return largeImage(images[i], side);
		return dev || smallFailed[images[i]] ? images[i] : thumbnail(images[i]);
	}

	function onImageError(i: number) {
		if (shownImage(i) !== images[i] && !ready[images[i]]) smallFailed[images[i]] = true;
		else {
			failed[images[i]] = true;
			// It may only have been the connection.
			started.delete(images[i]);
		}
	}

	/** The final picture is here, or never will be: from now on it has its own size. */
	function settleSize(image: string) {
		delete waiting[image];
		settled[image] = true;
	}

	function onImageLoad(i: number, picture: HTMLImageElement) {
		if (drawings.includes(images[i]) && picture.naturalHeight > 0) {
			sizes[images[i]] = {
				ratio: picture.naturalWidth / picture.naturalHeight,
				width: picture.naturalWidth
			};
			ondrawing?.(images[i], picture);
		}
		if (shownImage(i) === largeImage(images[i], side)) settleSize(images[i]);
	}

	/** Starts loading the larger rendition of one photo; it replaces the small one once loaded. */
	function preload(i: number) {
		if (i < 0 || i >= images.length || started.has(images[i])) return;
		const source = images[i];
		started.add(source);
		const url = largeImage(source, side);
		if (url === shownImage(i)) return;
		const image = new Image();
		image.referrerPolicy = 'no-referrer';
		image.onload = () => {
			ready[source] = true;
			settleSize(source);
		};
		image.onerror = () => {
			settleSize(source);
			// The next time it comes near, or the connection is back.
			started.delete(source);
		};
		image.src = url;
	}

	function preloadNear() {
		for (const i of [index, index + 1, index - 1]) preload(i);
	}

	$effect(() => {
		if (opened) preloadNear();
	});

	/** The photos, without the floor plans after them. */
	let photoCount = $derived(images.length - drawings.length);
	/** Everything there is to page through. */
	let total = $derived(images.length + files.length);
	/** What is shown, when it is not a photo. */
	let planName = $derived(
		index >= images.length
			? files[index - images.length]?.name
			: drawings.includes(images[index])
				? drawingName(images[index])
				: null
	);

	/** Small letters are why a drawing is opened, so the first one says how to come closer. */
	const drawingShown = $derived(photosOpen && sizes[images[index]] ? images[index] : null);
	$effect(() => {
		if (!drawingShown) return;
		try {
			if (localStorage.getItem(ZOOM_HINT_KEY)) return;
			localStorage.setItem(ZOOM_HINT_KEY, '1');
		} catch {
			return;
		}
		zoomHint = true;
		const timer = setTimeout(() => (zoomHint = false), 6000);
		return () => {
			clearTimeout(timer);
			zoomHint = false;
		};
	});

	function drawingName(image: string) {
		return drawings.length > 1
			? m.floor_plan_n({ n: drawings.indexOf(image) + 1, total: drawings.length })
			: m.floor_plan_title();
	}

	/** Another try at a photo that could not be loaded. */
	function retry(image: string) {
		delete failed[image];
		delete smallFailed[image];
		delete settled[image];
		preloadNear();
	}

	/** The connection is back: what failed without it is fetched again. */
	function onOnline() {
		if (!dialog?.open) return;
		for (const image of Object.keys(failed)) retry(image);
		preloadNear();
	}

	// A slow connection is said, once it is clear that it is one.
	const pending = $derived(
		photosOpen && images[index] !== undefined && !settled[images[index]] && !failed[images[index]]
			? images[index]
			: null
	);
	$effect(() => {
		slow = false;
		if (!pending) return;
		const timer = setTimeout(() => (slow = true), 3000);
		return () => clearTimeout(timer);
	});

	// The household's own photos come and go while they are shown (spec 7.15).
	$effect(() => {
		if (!ids || shown === undefined) return;
		const at = ids.indexOf(shown);
		untrack(() => {
			if (!dialog?.open || (at === index && !moved)) return;
			moved = false;
			if (at < 0) return close();
			index = at;
			zoom = WHOLE;
			track?.scrollTo({ left: at * track.clientWidth, behavior: 'instant' });
		});
	});

	function go(to: number) {
		if (!track) return;
		endFlight();
		zoom = WHOLE;
		const next = Math.max(0, Math.min(total - 1, to));
		// Glide to a neighbour; jump straight to the first or last photo
		// rather than sweeping past every one in between.
		const glide = Math.abs(next - index) === 1 && !reduceMotion();
		track.scrollTo({ left: next * track.clientWidth, behavior: glide ? 'smooth' : 'instant' });
	}

	function onScroll() {
		if (!track || track.clientWidth === 0) return;
		const at = Math.round(track.scrollLeft / track.clientWidth);
		if (at !== index) zoom = WHOLE;
		index = at;
		shown = ids?.[index];
	}

	/** A place on the screen, from the middle of the photo's own. */
	function fromMiddle(x: number, y: number): Point {
		const room = track?.getBoundingClientRect();
		if (!room) return { x: 0, y: 0 };
		return { x: x - room.left - room.width / 2, y: y - room.top - room.height / 2 };
	}

	/** Shows the photo at this size, never moved past its own edges. */
	function setZoom(next: Zoom) {
		const photo = slideImage(index);
		if (!photo || !track) return;
		zoom = heldInside(
			next,
			{ width: photo.offsetWidth, height: photo.offsetHeight },
			{ width: track.clientWidth, height: track.clientHeight }
		);
	}

	/** A double tap or a key: closer to this place, or back to the whole photo. */
	function glideTo(scale: number, at: Point) {
		if (!slideImage(index)) return;
		endFlight();
		hint = false;
		zoomHint = false;
		gliding = !reduceMotion();
		setZoom(zoomAt(zoom, scale, at));
	}

	function takeHold(touches: TouchList) {
		const [a, b] = [touches[0], touches[1] ?? touches[0]];
		gliding = false;
		grip = {
			zoom,
			at: fromMiddle((a.clientX + b.clientX) / 2, (a.clientY + b.clientY) / 2),
			spread: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)
		};
	}

	/** The photo follows what holds it: one finger or the mouse moves it, two also size it. */
	function leadTo(at: Point, spread = 0) {
		if (!grip) return;
		const scale = grip.spread > 0 && spread > 0 ? spread / grip.spread : 1;
		const sized = zoomAt(grip.zoom, grip.zoom.scale * scale, grip.at);
		setZoom({ ...sized, x: sized.x + at.x - grip.at.x, y: sized.y + at.y - grip.at.y });
	}

	/**
	 * Two fingers, and one on an enlarged photo, are the photo's own. Added by
	 * hand, as it has to be able to stop the browser from scrolling.
	 */
	function onTrackTouchMove(event: TouchEvent) {
		if (!grip || event.touches.length > 2) return;
		if (event.cancelable) event.preventDefault();
		const [a, b] = [event.touches[0], event.touches[1] ?? event.touches[0]];
		leadTo(
			fromMiddle((a.clientX + b.clientX) / 2, (a.clientY + b.clientY) / 2),
			Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)
		);
	}

	$effect(() => {
		if (track) return on(track, 'touchmove', onTrackTouchMove, { passive: false });
	});

	/** With a mouse, an enlarged photo is dragged around. */
	let mouseFrom: Point | null = null;
	function onPointerDown(event: PointerEvent) {
		if (event.pointerType !== 'mouse' || event.button !== 0 || !enlarged) return;
		if (!(event.target instanceof Node && track?.contains(event.target))) return;
		mouseFrom = { x: event.clientX, y: event.clientY };
		gliding = false;
		grip = { zoom, at: fromMiddle(event.clientX, event.clientY), spread: 0 };
		track.setPointerCapture(event.pointerId);
	}

	function onPointerMove(event: PointerEvent) {
		if (mouseFrom) leadTo(fromMiddle(event.clientX, event.clientY));
	}

	function onPointerUp(event: PointerEvent) {
		if (!mouseFrom) return;
		ignoreClick = !wasTap(event.clientX - mouseFrom.x, event.clientY - mouseFrom.y, 1);
		mouseFrom = null;
		grip = null;
	}

	function onKeydown(event: KeyboardEvent) {
		// As in any picture viewer: + and - size the photo.
		if (event.key === '+' || event.key === '-') {
			if (event.ctrlKey || event.metaKey) return;
			event.preventDefault();
			const step = event.key === '+' ? 1.5 : 1 / 1.5;
			return glideTo(zoom.scale * step, { x: 0, y: 0 });
		}
		const to = {
			ArrowRight: index + 1,
			ArrowLeft: index - 1,
			Home: 0,
			End: total - 1
		}[event.key];
		if (to === undefined) return;
		event.preventDefault();
		go(to);
	}

	/** On a touch screen, the first time on this device: show that the photos swipe. */
	function showHintOnce() {
		if (total < 2 || reduceMotion()) return;
		if (!window.matchMedia('(hover: none)').matches) return;
		try {
			if (localStorage.getItem(SWIPE_HINT_KEY)) return;
			localStorage.setItem(SWIPE_HINT_KEY, '1');
		} catch {
			return;
		}
		hint = true;
	}

	function onTouchStart(event: TouchEvent) {
		if (event.touches.length === 1) {
			touchedAt = { x: event.touches[0].clientX, y: event.touches[0].clientY };
		}
		fingers = Math.max(fingers, event.touches.length);
		const onPhoto = event.target instanceof Node && track?.contains(event.target);
		if (onPhoto && (event.touches.length === 2 || (enlarged && event.touches.length === 1))) {
			if (event.touches.length === 2) endFlight();
			takeHold(event.touches);
			drag = null;
			return;
		}
		// The whole page enlarged: moving around in it must never close the photos.
		if (event.touches.length !== 1 || isEnlarged(window.visualViewport?.scale)) {
			drag = null;
			return;
		}
		const t = event.touches[0];
		drag = { x: t.clientX, y: t.clientY, dy: 0, vertical: false };
		trail = [{ y: t.clientY, at: event.timeStamp }];
		settling = false;
	}

	function onTouchMove(event: TouchEvent) {
		fingers = Math.max(fingers, event.touches.length);
		if (!drag || event.touches.length !== 1) return;
		const t = event.touches[0];
		const dx = t.clientX - drag.x;
		const dy = t.clientY - drag.y;
		if (!drag.vertical && isVerticalDrag(dx, dy)) {
			drag.vertical = true;
			// A photo still on its way is there now, and follows the finger.
			if (flight?.playState === 'running') flight.finish();
			// The page comes into view behind: this photo's place there is empty.
			const home = small?.(index);
			if (home) {
				home.scrollIntoView({ block: 'nearest', inline: 'nearest' });
				lift(home);
			}
		} else if (!drag.vertical && Math.abs(dx) > TAP_SLOP) endFlight();
		if (drag.vertical) drag.dy = Math.max(0, dy);
		trail = traced(trail, { y: t.clientY, at: event.timeStamp });
	}

	function onTouchEnd(event: TouchEvent) {
		const t = event.changedTouches[0];
		const from = drag ?? touchedAt;
		const dx = from && t ? t.clientX - from.x : 0;
		const dy = from && t ? t.clientY - from.y : 0;
		// A drag or a pinch ends with a click on some browsers: never let it close.
		ignoreClick = !wasTap(dx, dy, fingers);
		if (event.touches.length > 0) {
			// One finger is left of two: it goes on moving the photo.
			if (grip) takeHold(event.touches);
			return;
		}
		fingers = 0;
		if (grip) {
			grip = null;
			zoomHint = false;
			// All but whole again is whole.
			if (zoom.scale < 1.05) zoom = WHOLE;
			return;
		}
		const speed = releaseSpeed(trail, event.timeStamp);
		if (drag?.vertical && closesOnRelease(drag.dy, window.innerHeight, speed)) {
			close();
			return;
		}
		if (drag?.vertical && drag.dy > 0 && !reduceMotion()) settling = true;
		drag = null;
	}

	/** A tap on the dark ground around a photo closes, like the close button. */
	function onClick(event: MouseEvent) {
		if (ignoreClick) {
			ignoreClick = false;
			return;
		}
		const target = event.target as HTMLElement;
		if (enlarged ? track?.contains(target) : target.matches('.slide img')) {
			const tap = { x: event.clientX, y: event.clientY, at: event.timeStamp };
			const twice = isDoubleTap(lastTap, tap);
			lastTap = twice ? null : tap;
			if (twice) glideTo(enlarged ? 1 : DOUBLE_TAP_SCALE, fromMiddle(tap.x, tap.y));
			return;
		}
		if (target === dialog || target.classList.contains('slide')) close();
	}

	const pulled = $derived(drag?.vertical ? drag.dy : 0);
</script>

<svelte:window onpopstate={onPopState} ononline={onOnline} />

<dialog
	bind:this={dialog}
	class="viewer"
	class:pulling={pulled > 0}
	data-zoomable
	aria-label={m.listing_photos_title({ title })}
	onkeydown={onKeydown}
	onclick={onClick}
	onclose={onDialogClose}
	onfocusout={onFocusOut}
	onpointerdown={onPointerDown}
	onpointermove={onPointerMove}
	onpointerup={onPointerUp}
	onpointercancel={onPointerUp}
	ontouchstart={onTouchStart}
	ontouchmove={onTouchMove}
	ontouchend={onTouchEnd}
	ontouchcancel={() => {
		drag = null;
		grip = null;
		fingers = 0;
	}}
	style:--pulled={pulled || null}
>
	<div class="ground"></div>
	<div class="bar">
		{#if planName || total > 1}
			<p class="count" class:plan-name={planName} aria-live="polite">
				{#if planName}
					{planName}
				{:else}
					<span aria-hidden="true">
						{m.listing_photo_count({ n: index + 1, total: photoCount })}
					</span>
					<span class="visually-hidden">
						{m.listing_photo_position({ n: index + 1, total: photoCount })}
					</span>
				{/if}
			</p>
		{/if}
		<button
			bind:this={closeButton}
			type="button"
			class="key close"
			aria-label={m.listing_photo_close()}
			onclick={close}
		>
			<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 3l10 10M13 3L3 13" /></svg>
		</button>
	</div>

	<div
		class="track"
		class:hint
		class:settling
		class:enlarged
		bind:this={track}
		onscroll={onScroll}
		style:--lean={index === total - 1 ? '3.5rem' : '-3.5rem'}
		onanimationend={() => (hint = false)}
		ontransitionend={() => (settling = false)}
		tabindex="-1"
	>
		{#if opened}
			{#each images as image, i (ids?.[i] ?? i)}
				<div class="slide">
					{#if failed[image]}
						<div class="missing">
							<p role="status">
								{drawings.includes(image) ? m.floor_plan_failed() : m.listing_photo_failed()}
							</p>
							<button type="button" onclick={() => retry(image)}>{m.error_retry()}</button>
						</div>
					{:else}
						{@const size = waiting[image] ?? sizes[image]}
						<img
							src={shownImage(i)}
							alt={drawings.includes(image)
								? `${drawingName(image)}, ${title}`
								: m.listing_photo_alt({ n: i + 1, total: photoCount, title })}
							class:drawing={drawings.includes(image)}
							loading={Math.abs(i - index) <= 1 ? 'eager' : 'lazy'}
							decoding="async"
							referrerpolicy="no-referrer"
							class:waiting={waiting[image]}
							class:flown={flying && i === flown}
							class:gliding={gliding && i === index}
							style:transform={enlarged && i === index
								? `translate(${zoom.x}px, ${zoom.y}px) scale(${zoom.scale})`
								: null}
							draggable="false"
							class:sized={drawings.includes(image) && size}
							style:--ratio={size?.ratio}
							style:--natural={size && `${size.width}px`}
							style:background-image={waiting[image] &&
								`url(${JSON.stringify(waiting[image].picture)})`}
							onload={(event) => onImageLoad(i, event.currentTarget as HTMLImageElement)}
							onerror={() => onImageError(i)}
						/>
					{/if}
				</div>
			{/each}
			{#each files as file (file.url)}
				<div class="slide">
					<div class="missing file">
						<p>{file.name}</p>
						<a
							class="button"
							href={file.url}
							target="_blank"
							rel="external noreferrer"
							aria-label={file.label}
						>
							{m.floor_plan_file_open()}
							<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M3 9l6-6M4.5 3H9v4.5" /></svg>
						</a>
						<p class="where" aria-hidden="true">{m.rent_compare_scb_new_tab()}</p>
					</div>
				</div>
			{/each}
		{/if}
	</div>

	<p class="slow" role="status">{slow ? m.listing_photo_slow() : ''}</p>
	{#if zoomHint && !slow}
		<p class="slow zoom-hint" aria-hidden="true">
			<span class="by-touch">{m.floor_plan_zoom_touch()}</span>
			<span class="by-mouse">{m.floor_plan_zoom_mouse()}</span>
		</p>
	{/if}

	{#if context}
		<div class="context">{@render context(index)}</div>
	{/if}

	{#if total > 1}
		<button
			type="button"
			class="key step prev"
			aria-label={m.listing_photo_prev()}
			aria-disabled={index === 0}
			onclick={() => go(index - 1)}
		>
			<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10 3L5 8l5 5" /></svg>
		</button>
		<button
			type="button"
			class="key step next"
			aria-label={m.listing_photo_next()}
			aria-disabled={index === total - 1}
			onclick={() => go(index + 1)}
		>
			<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6 3l5 5-5 5" /></svg>
		</button>
	{/if}

	<img
		bind:this={flier}
		class="flier"
		class:settling
		hidden={!flying}
		alt=""
		decoding="sync"
		referrerpolicy="no-referrer"
	/>
</dialog>

<style>
	/* The dark of the shell, so the photo is the only lit thing on screen. */
	.viewer {
		position: fixed;
		inset: 0;
		width: 100%;
		max-width: none;
		height: 100%;
		max-height: none;
		margin: 0;
		padding: 0;
		border: none;
		background: none;
		color: var(--color-shell-text);
		overscroll-behavior: contain;
		grid-template-rows: auto minmax(0, 1fr) auto;
		grid-template-areas: 'bar' 'track' 'context';
		/* Closed, it is still seen for a moment, a little longer than the photo
		   needs to get home. Above the page where a browser has no `overlay`. */
		z-index: 1000;
		transition:
			display 300ms allow-discrete,
			overlay 300ms allow-discrete;
	}

	.viewer[open] {
		display: grid;
	}

	/* Closed is closed: what is fading is only a picture. */
	.viewer:not([open]) {
		pointer-events: none;
	}

	.viewer::backdrop {
		background: none;
	}

	/* The dark comes in under the photo, and the keys with it. */
	.ground {
		position: absolute;
		inset: 0;
		background: var(--color-shell);
	}

	.ground,
	.bar,
	.track,
	.context,
	.step {
		opacity: 0;
		transition: opacity 200ms ease-out;
	}

	.viewer[open] :is(.ground, .bar, .track, .context, .step) {
		opacity: 1;
	}

	/* The keys come after the dark and leave before it: their words never lie
	   on the page's own. */
	:is(.bar, .context, .step) {
		transition-duration: 70ms;
	}

	.ground {
		transition-delay: 60ms;
	}

	.viewer[open] .ground {
		transition-delay: 0s;
	}

	.viewer[open] :is(.bar, .context, .step) {
		transition: opacity 120ms ease-out 200ms;
	}

	@starting-style {
		.viewer[open] :is(.ground, .bar, .track, .context, .step) {
			opacity: 0;
		}
	}

	/* Dragged down: the page comes into view behind the photo, and the keys
	   leave first, so the page's text never shows through theirs. */
	.viewer[open].pulling .ground {
		opacity: calc(1 - max(0, var(--pulled) - 50) / 450);
		transition: none;
	}

	.viewer[open].pulling :is(.bar, .context) {
		opacity: calc(1 - var(--pulled) / 50);
		transition: none;
	}

	/* The photo between its two sizes. */
	.flier {
		position: fixed;
		max-width: none;
		margin: 0;
		object-fit: cover;
		transform-origin: 0 0;
		pointer-events: none;
	}

	.slide img.flown {
		opacity: 0;
	}

	/* The same shell as the app's header: the lamplight rule is 4px there too. */
	.bar {
		position: relative;
		grid-area: bar;
		display: flex;
		align-items: center;
		gap: 1rem;
		padding: max(0.5rem, env(safe-area-inset-top)) max(0.75rem, env(safe-area-inset-right)) 0.5rem
			max(0.75rem, env(safe-area-inset-left));
		border-bottom: 4px solid var(--color-rule);
	}

	/* The listing the photos belong to: a quiet line under the photo, so the
	   household can judge and act without going back to the page. */
	.context {
		position: relative;
		grid-area: context;
		min-width: 0;
		padding: 0 max(0.75rem, env(safe-area-inset-right)) max(0.75rem, env(safe-area-inset-bottom))
			max(0.75rem, env(safe-area-inset-left));
	}

	/* The page's ring is made for paper, and in light schemes it is the shell's own
	   colour: whatever the page puts here gets the ring of the viewer's keys. */
	.context :global(:focus-visible) {
		outline-color: var(--color-shell-text);
	}

	.count {
		position: relative;
		margin: 0;
		font-family: var(--font-carbon);
		font-weight: 700;
		font-variant-numeric: tabular-nums;
	}

	/* A name, not a figure. */
	.plan-name {
		font-family: var(--font-label);
		font-weight: 600;
		letter-spacing: 0.08em;
		text-transform: uppercase;
	}

	/* Square keys with a keyline, like every other control in the app. */
	.key {
		display: inline-grid;
		place-items: center;
		width: 2.75rem;
		height: 2.75rem;
		padding: 0;
		border: 1px solid var(--color-shell-muted);
		border-radius: var(--radius);
		background: var(--color-shell);
		color: var(--color-shell-text);
		cursor: pointer;
	}

	.close {
		margin-left: auto;
	}

	.key:hover:not([aria-disabled='true']) {
		border-color: var(--color-shell-text);
	}

	/* Still focusable at the first and last photo, so focus never drops to the page. */
	.key[aria-disabled='true'] {
		border-color: color-mix(in srgb, var(--color-shell-muted) 35%, transparent);
		cursor: default;
	}

	/* Only the arrow dims: a focus ring on a disabled key stays at full strength. */
	.key[aria-disabled='true'] svg {
		opacity: 0.35;
	}

	.key:focus-visible {
		/* The shell's own text colour: the rule colour is lamplight, and in
		   Marin it is a red too dark against the shell for a focus ring. */
		outline: 2px solid var(--color-shell-text);
		outline-offset: 2px;
	}

	.key svg {
		width: 1rem;
		height: 1rem;
		fill: none;
		stroke: currentColor;
		stroke-width: 1.75;
		stroke-linecap: round;
		stroke-linejoin: round;
	}

	/* One photo per screen; swipe snaps to the next. Vertical drags are the
	   viewer's own (drag down to close), so the browser only pans sideways. */
	.track {
		position: relative;
		grid-area: track;
		display: flex;
		min-height: 0;
		overflow-x: auto;
		overflow-y: hidden;
		scroll-snap-type: x mandatory;
		overscroll-behavior-x: contain;
		scrollbar-width: none;
		touch-action: pan-x;
		outline: none;
	}

	/* Enlarged, the photo is moved around in its place and the strip stands still. */
	.track.enlarged {
		overflow-x: hidden;
		touch-action: none;
		cursor: grab;
	}

	.track.enlarged:active {
		cursor: grabbing;
	}

	.track.enlarged .slide {
		overflow: clip;
	}

	.slide img.gliding {
		transition: transform 220ms cubic-bezier(0.32, 0.72, 0, 1);
	}

	.track::-webkit-scrollbar {
		display: none;
	}

	/* Dragged down: the photo follows the finger. */
	.pulling :is(.track, .flier) {
		translate: 0 calc(var(--pulled) * 1px);
	}

	:is(.track, .flier).settling {
		transition:
			translate 200ms cubic-bezier(0.16, 1, 0.3, 1),
			opacity 200ms cubic-bezier(0.16, 1, 0.3, 1);
	}

	/* The first time on a touch screen: the photos lean aside, so the edge of the
	   next one shows (of the one before, on the last). */
	.track.hint .slide {
		animation: swipe-hint 900ms cubic-bezier(0.16, 1, 0.3, 1) 350ms;
	}

	@keyframes swipe-hint {
		40% {
			translate: var(--lean) 0;
		}
	}

	.slide {
		container-type: size;
		/* A flex box stretched to the track's height, so the photo's
		   max-height has a definite height to resolve against (in a grid
		   row of auto height it resolved to nothing and tall photos were
		   cropped). */
		flex: 0 0 100%;
		display: flex;
		align-items: center;
		justify-content: center;
		padding: 0.75rem max(0.75rem, env(safe-area-inset-right))
			max(0.75rem, env(safe-area-inset-bottom)) max(0.75rem, env(safe-area-inset-left));
		scroll-snap-align: start;
		scroll-snap-stop: always;
	}

	.slide img {
		min-width: 0;
		min-height: 0;
		max-width: 100%;
		max-height: 100%;
		object-fit: contain;
		border-radius: var(--radius);
	}

	/* Black lines on nothing, in some of them. */
	.slide img.drawing {
		background-color: var(--color-drawing);
	}

	/* The small picture, at the size the photo itself will have. */
	.slide img.waiting {
		background-size: 100% 100%;
		width: min(100cqw, 100cqh * var(--ratio));
		height: auto;
		aspect-ratio: var(--ratio);
	}

	/* A small drawing grows to fit, up to twice its own size: its letters are small. */
	.slide img.sized {
		width: min(100cqw, 100cqh * var(--ratio), 2 * var(--natural));
		height: auto;
		aspect-ratio: var(--ratio);
	}

	/* A slow connection is said over the foot of the photo. */
	.slow {
		position: relative;
		grid-area: track;
		align-self: end;
		justify-self: center;
		margin: 0 0 1.25rem;
		padding: 0.35rem 0.75rem;
		border-radius: var(--radius);
		background: var(--color-shell);
		font-size: 0.9rem;
		pointer-events: none;
	}

	.slow:empty {
		visibility: hidden;
	}

	.viewer:not([open]) .slow,
	.pulling .slow {
		visibility: hidden;
	}

	/* A photo that could not be loaded: a dashed frame that says so. */
	.missing {
		display: grid;
		place-content: center;
		justify-items: center;
		gap: 0.75rem;
		width: min(100%, 24rem);
		aspect-ratio: 4 / 3;
		margin: 0;
		padding: 1rem;
		border: 1px dashed var(--color-shell-muted);
		border-radius: var(--radius);
		color: var(--color-shell-muted);
		font-family: var(--font-label);
		font-size: 0.9rem;
		letter-spacing: 0.08em;
		text-align: center;
		text-transform: uppercase;
	}

	.missing p {
		margin: 0;
	}

	/* A plan that is a PDF: a frame like a photo's, with the way to it. */
	.file {
		border-style: solid;
		color: var(--color-shell-text);
	}

	.file .button {
		display: inline-flex;
		align-items: center;
		gap: 0.4rem;
		min-height: 2.75rem;
		border: 1px solid var(--color-shell-muted);
		background: var(--color-shell);
		color: var(--color-shell-text);
	}

	.file .button:focus-visible {
		outline-color: var(--color-shell-text);
	}

	.file svg {
		width: 0.8rem;
		height: 0.8rem;
		fill: none;
		stroke: currentColor;
		stroke-width: 1.5;
		stroke-linecap: round;
		stroke-linejoin: round;
	}

	.file .where {
		color: var(--color-shell-muted);
		font-family: var(--font-body);
		letter-spacing: 0;
		text-transform: none;
	}

	.by-mouse {
		display: none;
	}

	@media (hover: hover) {
		.by-touch {
			display: none;
		}

		.by-mouse {
			display: inline;
		}
	}

	.missing button {
		justify-self: center;
		min-height: 2.75rem;
		background: var(--color-shell);
		border: 1px solid var(--color-shell-muted);
		color: var(--color-shell-text);
	}

	.missing button:focus-visible {
		outline: 2px solid var(--color-shell-text);
		outline-offset: 2px;
	}

	/* The arrows sit over the photo's edges; on a phone the swipe is the
	   main way, so they stay small and out of the photo's middle. */
	.step {
		position: absolute;
		top: 50%;
		translate: 0 -50%;
	}

	.prev {
		left: max(0.75rem, env(safe-area-inset-left));
	}

	.next {
		right: max(0.75rem, env(safe-area-inset-right));
	}

	/* Touch screens: no arrows (swipe), and the bar sits at the bottom where
	   the thumb reaches it. */
	@media (hover: none) {
		.step {
			display: none;
		}

		.viewer {
			grid-template-rows: minmax(0, 1fr) auto auto;
			grid-template-areas: 'track' 'context' 'bar';
		}

		.context {
			padding-bottom: 0.75rem;
		}

		.bar {
			padding: 0.5rem max(0.75rem, env(safe-area-inset-right))
				max(0.5rem, env(safe-area-inset-bottom)) max(0.75rem, env(safe-area-inset-left));
			border-top: 4px solid var(--color-rule);
			border-bottom: none;
		}

		.slide {
			padding: max(0.75rem, env(safe-area-inset-top)) max(0.75rem, env(safe-area-inset-right))
				0.75rem max(0.75rem, env(safe-area-inset-left));
		}
	}

	/* A phone on its side has little height to spare: the listing and the
	   bar share one row under the photo, the lamplight rule across both. */
	@media (hover: none) and (orientation: landscape) and (max-height: 32rem) {
		.viewer {
			grid-template-columns: minmax(0, 1fr) auto;
			grid-template-rows: minmax(0, 1fr) auto;
			grid-template-areas: 'track track' 'context bar';
		}

		.context {
			align-self: stretch;
			display: grid;
			align-items: center;
			padding: 0.5rem 0 max(0.5rem, env(safe-area-inset-bottom))
				max(0.75rem, env(safe-area-inset-left));
			border-top: 4px solid var(--color-rule);
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.track.hint .slide {
			animation: none;
		}

		.pulling :is(.track, .flier) {
			translate: none;
		}
	}
</style>
