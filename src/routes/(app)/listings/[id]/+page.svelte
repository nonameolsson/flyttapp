<script lang="ts">
	import AiWorking from '#lib/ai-work/AiWorking.svelte';
	import { papersText } from '#lib/finance/papers-text.ts';
	import { enhance } from '$app/forms';
	import type { SubmitFunction } from '$app/forms';
	import { resolve } from '$app/paths';
	import { unread } from '#lib/notifications/unread.svelte.ts';
	import { homeTab } from '#lib/nav/home-tab.svelte.ts';
	import { homeTabFor } from '#lib/nav/tabs.ts';
	import { toHomes } from '#lib/nav/top-bar.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { noRoomAnswer, roomText } from '#lib/room-text.ts';
	import { joinList } from '#lib/listings/search-chips.ts';
	import { reloadPage } from '#lib/instant/instant.ts';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { formatQueueMonth, todayIn } from '#lib/queues.ts';
	import {
		askedKey,
		interestAd,
		isAsked,
		placeRow,
		possessive,
		queueAdvice,
		queueStandings,
		throughBoplats,
		type Standing
	} from '#lib/listings/queue-apply.ts';
	import { endOfDay } from '#lib/reminders.ts';
	import QueueAsk from './QueueAsk.svelte';
	import QueuePlace from './QueuePlace.svelte';
	import {
		formatAgo,
		answerState,
		contractLabel,
		earliestAnswerDay,
		factorHint,
		factorLabel,
		formatAmount,
		formatDateTime,
		formatDay,
		formatNumber,
		formatRent,
		formatShortDate,
		formatShortDateTime,
		letPeriod,
		daysUntil,
		distanceText,
		formatUntil,
		lettingTag,
		offerDayText,
		letMonths,
		listingName,
		sourceText,
		statusText,
		typeLabel,
		unbroken
	} from '#lib/listings/labels.ts';
	import { Autosave } from '#lib/autosave/autosave.svelte.ts';
	import SaveState from '#lib/autosave/SaveState.svelte';
	import OfferRules from '#lib/listings/OfferRules.svelte';
	import { commuteText, factorDetail } from '#lib/listings/factor-detail.ts';
	import {
		costAnswer,
		descriptionAnswer,
		factsText,
		rulesInText,
		tellingFacts
	} from '#lib/listings/facts.ts';
	import { textLanguage } from '#lib/listings/language.ts';
	import { countedFrom, followUpDay, timeToFollowUp } from '#lib/follow-up.ts';
	import { keyboardPick } from '#lib/listings/keyboard-pick.ts';
	import { rowOffers } from '#lib/listings/offers.ts';
	import { pageRows } from '#lib/listings/page-rows.ts';
	import { decisionIsDue } from '#lib/listings/ongoing.ts';
	import { ownQuestions } from '#lib/listings/questions.ts';
	import type { ShownSummary } from '#lib/listings/summary.ts';
	import { isSentNote, type Question } from '#lib/messages.ts';
	import ListingPhoto from '#lib/listings/ListingPhoto.svelte';
	import PhotoViewer from '#lib/listings/PhotoViewer.svelte';
	import { glow } from '#lib/theme/glow.svelte.ts';
	import {
		instantToLocal,
		isSameStatus,
		parseNoteForm,
		parseStatusForm,
		queuePlaceUsed,
		STATUS_ENDINGS,
		STATUS_STEPS,
		stepsTaken
	} from '#lib/listings/status.ts';
	import {
		lastDayChanges,
		listingChanges,
		positionChanges,
		setHidden,
		setQueuePlace,
		setStatus,
		statusStep,
		submitWait,
		undoStatus,
		undoWait,
		waitChanges,
		type StatusStep
	} from '#lib/listings/listing-changes.ts';
	import { changeText, earlierRent, recentChange } from '#lib/home-changes.ts';
	import { ratingChanges } from '#lib/listings/rating-changes.ts';
	import MoveSlip from '#lib/move-plan/MoveSlip.svelte';
	import {
		addNote,
		isUnsaved,
		linkedNote,
		newNotesFrom,
		noteChanges,
		noteDrafts
	} from '#lib/listings/note-changes.ts';
	import { noteRemovals } from '#lib/listings/note-removal.svelte.ts';
	import { confirmed, refocus, sameTap } from '#lib/optimistic/optimistic.svelte.ts';
	import { letLength, scoreListing, secondHandRuledOut } from '#lib/scoring.ts';
	import { monthlyCost, moveInCost, type CostLine, type MoveInLine } from '#lib/costs.ts';
	import ShareListing from '#lib/listings/ShareListing.svelte';
	import AboutArea from '#lib/surroundings/AboutArea.svelte';
	import { findingsText } from '#lib/viewing/findings.ts';
	import { areaAnswer, noiseAlert } from '#lib/surroundings/labels.ts';
	import { keptOpen } from '#lib/kept-open.ts';
	import { travelBy } from '#lib/places/labels.ts';
	import TravelTimes from '#lib/places/TravelTimes.svelte';
	import { commuteStops, type TravelRow } from '#lib/places.ts';
	import type { ListingStatusName, TravelMode } from '#lib/supabase/database.types.ts';
	import type { PageProps } from './$types';
	import { autoHidden, verdict } from '#lib/listings/feed.ts';
	import OutsideMaps from '#lib/map/OutsideMaps.svelte';
	import { externalMapUrl, listingPin, NEAR_HOME_KM, placeFeatures } from '#lib/map/pins.ts';
	import MessageComposer from './MessageComposer.svelte';
	import RatingCard from './RatingCard.svelte';
	import Opinions from './Opinions.svelte';
	import { opinionStage, standingAt, standingText } from '#lib/listings/opinions.ts';
	import { askOther, opinionChanges } from '#lib/listings/opinion-changes.ts';
	import { itemLabel } from '#lib/viewing.ts';
	import ViewingFindings from './ViewingFindings.svelte';
	import ReplyReader from './ReplyReader.svelte';
	import Questions from './Questions.svelte';
	import SummaryNote from './SummaryNote.svelte';
	import Fold from './Fold.svelte';
	import SigningCheck from './SigningCheck.svelte';
	import { signingChanges } from '#lib/listings/signing-changes.ts';
	import {
		countedSteps,
		signingDone,
		signingShown,
		signingSteps,
		signsLooked
	} from '#lib/listings/signing.ts';
	import BeforeApplying from './BeforeApplying.svelte';
	import CostAdjust from './CostAdjust.svelte';
	import RentComparison from './RentComparison.svelte';
	import Warnings from './Warnings.svelte';
	import { warningChanges } from '#lib/listings/warning-changes.ts';
	import { signLabel } from '#lib/listings/warning-labels.ts';
	import {
		isWarned,
		listedSigns,
		openSigns,
		withAiSigns,
		type SignKind
	} from '#lib/listings/warning-signs.ts';
	import { flagsBesideSigns, withoutLoneSigns, type AiSign } from '#lib/listings/ai-signs.ts';
	import { lettingOf, queueLandlordOf, type Letting } from '#lib/letting.ts';
	import { OPEN_FORMS } from '#lib/autofill/form.ts';
	import LandlordAsks from './LandlordAsks.svelte';
	import RentRules from './RentRules.svelte';
	import { agreement, anythingSaid, haveISaid, ratingOffer, ratingValues } from '#lib/ratings.ts';
	import { markNotificationsOpened } from '#lib/notifications/read.ts';
	import { afterNavigate } from '$app/navigation';
	import { atRest } from '#lib/motion/at-rest.ts';
	import { PLAN_LETTERS } from '#lib/listings/floor-plans.ts';
	import { thumbnail } from '#lib/listings/images.ts';
	import { browser, dev } from '$app/env';
	import { onMount, tick, untrack } from 'svelte';

	let { data, form }: PageProps = $props();

	// Opened from the notification list, the way back leads there. Kept with this
	// step in the history, so it holds on the way back here and after a reload.
	let fromNotifications = $state(false);
	afterNavigate(({ from, type }) => {
		if (type === 'link') fromNotifications = from?.route.id === '/(app)/notifications';
	});

	// Each subject below the tag shows its answer and folds its detail away
	// (spec 7.2). What the member unfolded stays so on the way back here, and
	// from one home to the next.
	const FOLDED = {
		// The page's own rows.
		visit: false,
		application: false,
		home: false,
		place: false,
		money: false,
		trust: false,
		// What is in them. The first part of each is open once its row is.
		questions: false,
		plan: false,
		facts: true,
		text: false,
		map: true,
		travel: false,
		area: false,
		cost: true,
		landlord: false,
		moveIn: false,
		compare: false,
		warnings: false,
		letting: true,
		rules: false,
		notes: false,
		before: false
	};
	let folds = $state({ ...FOLDED });
	// The map is fetched when it is first unfolded.
	let mapWanted = $state(false);
	$effect(() => {
		if (folds.place && folds.map) mapWanted = true;
	});

	// A wide screen has room for the stage's first row unfolded. Once per visit to the app's
	// pages about homes: a member who folds it away keeps it so.
	let openedWide = $state(false);
	onMount(() => {
		if (openedWide || !window.matchMedia('(min-width: 64rem)').matches) return;
		openedWide = true;
		const first = rowOrder.find((row) => row !== 'visit' || visitShown);
		if (first && !rowOrder.some((row) => folds[row])) folds[first] = true;
	});

	/**
	 * The page is put back where it was before its rows have unfolded, when it is
	 * shorter than it was: go there again once they have, all at once.
	 */
	async function backTo(y: number) {
		const root = document.documentElement;
		root.dataset.unfolding = '';
		await tick();
		scrollTo({ top: y, behavior: 'instant' });
		requestAnimationFrame(() => requestAnimationFrame(() => delete root.dataset.unfolding));
	}

	export const snapshot = {
		capture: () => ({
			fromNotifications,
			folds: $state.snapshot(folds),
			signingOpen,
			openedWide,
			y: scrollY
		}),
		restore: (kept: {
			fromNotifications: boolean;
			folds: typeof folds;
			signingOpen?: boolean;
			openedWide?: boolean;
			y?: number;
		}) => {
			// One kept by an earlier version of the app has another shape.
			if (!kept?.folds) return;
			fromNotifications = kept.fromNotifications;
			// Only what was changed: a row opened before the page had woken up stays open too.
			for (const [name, open] of Object.entries(kept.folds))
				if (name in FOLDED && (kept.openedWide || open !== FOLDED[name as keyof typeof folds]))
					folds[name as keyof typeof folds] = open;
			if (kept.signingOpen) signingOpen = true;
			if (kept.openedWide) openedWide = true;
			if (kept.y) void backTo(kept.y);
		}
	};

	// Opening a listing reads its notifications (an alert or a reminder
	// about it), so neither the header's count nor the list calls it new.
	$effect(() => {
		const id = data.listing.id;
		void markNotificationsOpened({ listingId: id });
	});

	// The last day, status, history, hidden, notes and rating as the member has
	// left them: a change shows at the tap, before the server has answered.
	let listing = $derived({
		...data.listing,
		closes_at: lastDayChanges.over(data.listing.id, data.listing.closes_at),
		...positionChanges.over(data.listing.id, {
			lat: data.listing.lat,
			lng: data.listing.lng,
			position_looked_up: data.listing.position_looked_up,
			position_rejected_at: data.listing.position_rejected_at
		})
	});
	let ratings = $derived(ratingChanges.over(data.listing.id, data.ratings));
	let current = $derived(
		listingChanges.over(data.listing.id, {
			status: data.status,
			history: data.history,
			hidden: data.hidden
		})
	);
	let notes = $derived(
		noteChanges
			.over(data.listing.id, data.notes)
			.filter((note) => !noteRemovals.hidden.has(note.id))
	);
	/** The language the listing is written in, which is not always the app's. */
	let listingLang = $derived(textLanguage(listing.description ?? ''));
	// The message fold starts closed (spec 7.6): the tag's write button opens
	// it, as do a failed save and coming back to text written before the app
	// reloaded.
	let messageOpen = $state(false);
	type FoldHandle = {
		unfold: () => Promise<void>;
		show: (field?: string, at?: 'fold' | 'field') => Promise<void>;
	};
	let messageFold = $state<FoldHandle>();
	let composer = $state<{
		ask: (questions: Question[]) => void;
		write: (kind: 'goOn' | 'followUp') => void;
		saveSent: () => boolean;
		notSent: () => void;
		holds: (question: Question) => boolean;
	}>();
	let replyFold = $state<FoldHandle>();
	let costFold = $state<FoldHandle>();
	let landlordFold = $state<FoldHandle>();
	let beforeFold = $state<Pick<FoldHandle, 'show'>>();
	let travelFold = $state<FoldHandle>();
	let compareFold = $state<FoldHandle>();
	let warningsFold = $state<FoldHandle>();
	let rulesFold = $state<FoldHandle>();
	let checkFold = $state<FoldHandle>();
	let factsFold = $state<FoldHandle>();
	let changesTitle = $state<HTMLElement>();
	let visitRow = $state<FoldHandle>();
	let notesFold = $state<FoldHandle>();
	let replyOpen = $state(untrack(() => current.status?.status === 'applied'));
	let statusSteps = $state<HTMLFieldSetElement>();
	/** What is seldom needed, behind one button on the tag: the ad, Share, the status, Hide. */
	let moreOpen = $state(false);
	let share = $state<{ show: () => Promise<void> }>();
	function toggleMore() {
		// Save turned into this button under the finger.
		if (sameTap()) return;
		moreOpen = !moreOpen;
	}
	let applicationRow = $state<FoldHandle>();
	/** To the steps, which are in the application's row until the home is applied for. */
	async function changeStatus() {
		if (!applicationFirst) await applicationRow?.unfold();
		statusSteps?.scrollIntoView({ block: 'center' });
		focusStatus();
	}
	function focusStatus() {
		const step =
			statusSteps?.querySelector<HTMLElement>('input:checked') ??
			statusSteps?.querySelector<HTMLElement>('input');
		step?.focus({ preventScroll: true });
	}
	/** A link on the tag goes to its answer further down, unfolded. */
	function toFold(fold: Pick<FoldHandle, 'show'> | undefined) {
		return (event: MouseEvent) => {
			if (!fold) return;
			event.preventDefault();
			void fold.show();
		};
	}
	/** What a second-hand letting has rules for: who has to agree, and what the rent may be. */
	type Rule = 'consent' | 'rent';
	/** To one of the second-hand rules, past the other. */
	function toRule(rule: Rule, check = false) {
		return (event: MouseEvent) => {
			if (!rulesFold) return;
			event.preventDefault();
			if (check) {
				cameFrom = { button: event.currentTarget as Element, to: 'rules', check, rule };
			}
			void rulesFold.show(`[data-rule='${rule}']`, 'field');
		};
	}
	type Destination = 'letter' | 'reply' | 'warnings' | 'compare' | 'rules';
	/** The button that took the member down the page, and to where, for the way back. */
	let cameFrom = $state.raw<{
		button: Element | null;
		to: Destination;
		/** It was a button in the check before signing, which the way back names. */
		check?: boolean;
		/** Which of the second-hand rules it went to. */
		rule?: Rule;
	} | null>(null);
	function goBack() {
		// The check's button may have gone with what it pointed out.
		if (cameFrom?.check && !cameFrom.button?.isConnected) {
			cameFrom = null;
			return void checkFold?.show();
		}
		// The bar at the bottom goes away once its place is reached: then the tag's own button.
		const from = cameFrom?.button?.isConnected
			? (cameFrom.button as HTMLElement)
			: tagActions?.querySelector<HTMLElement>('.write-button');
		cameFrom = null;
		from?.scrollIntoView({ block: 'center' });
		from?.focus({ preventScroll: true });
	}
	/** From the letter to the warnings above or below it, with a way back. */
	function toWarnings(event: MouseEvent) {
		cameFrom = { button: event.currentTarget as Element, to: 'warnings' };
		toFold(warningsFold)(event);
	}
	/** From the check before signing to a fold further down, with a way back to it. */
	function fromCheck(to: Destination, fold: FoldHandle | undefined) {
		return (event: MouseEvent) => {
			if (!fold) return;
			event.preventDefault();
			cameFrom = { button: event.currentTarget as Element, to, check: true };
			void fold.show();
		};
	}
	/** Puts questions in the letter and goes there, to the line that can take them back. */
	function askLandlord(questions: Question[], check = false) {
		cameFrom = { button: document.activeElement, to: 'letter', check };
		composer?.ask(questions);
		void messageFold?.show('.text-undo');
	}
	/** Opens Facts at the list of what the source changed. */
	async function toChanges(event: MouseEvent) {
		if (!factsFold) return;
		event.preventDefault();
		await factsFold.unfold();
		changesTitle?.scrollIntoView({ block: 'center' });
		changesTitle?.focus({ preventScroll: true });
	}
	// Times found while the page is open count at once, in the score and on the tag.
	let found = $state.raw<{ id: string; rows: TravelRow[] }>();
	$effect(() => {
		const id = data.listing.id;
		let left = false;
		data.travel.then(
			({ rows }) => {
				if (!left) found = { id, rows };
			},
			() => {}
		);
		return () => (left = true);
	});
	// A home without a position has no trip, also before the server has said so.
	let travelRows = $derived.by(() => {
		const rows = found?.id === listing.id ? found.rows : data.travelNow;
		return listing.lat === null ? rows.map((row): TravelRow => ({ ...row, minutes: {} })) : rows;
	});
	let commute = $derived(commuteStops(travelRows, data.preferences));
	/** Under Travel times: the two longest of the trips that the row Location counts, else of them all. */
	let travelAnswer = $derived.by(() => {
		const rows = travelRows;
		if (rows.length === 0) return m.us_places_none();
		const counted = commuteText(commute, data.preferences.commute_mode, 2);
		if (counted) return counted;
		// The commute's own mode first: bus and train times are only for own places.
		const modes: TravelMode[] = [data.preferences.commute_mode, 'walking', 'cycling', 'driving'];
		const mode = modes.find((by) => rows.some((row) => typeof row.minutes[by] === 'number'));
		const trips =
			mode &&
			commuteText(
				rows
					.filter((row) => row.minutes[mode] !== undefined)
					.map((row) => ({ name: row.place.name, minutes: row.minutes[mode] })),
				mode,
				2
			);
		return trips || m.travel_to({ places: rows.map((row) => row.place.name).join(', ') });
	});
	let result = $derived(
		scoreListing(
			{ ...listing, commute: commute.map((stop) => stop.minutes) },
			data.preferences,
			data.areas
		)
	);
	/** Commute places still being looked up, while others have a time. */
	let commuteWaiting = $derived(
		result.factors.find((factor) => factor.factor === 'commute')?.waiting ?? 0
	);
	let stamp = $derived(verdict(result, data.preferences.alert_threshold));
	// Where the home is (spec 7.8): its own pin, as on the feed's map.
	let pin = $derived.by(() => {
		const status = current.status?.status ?? 'new';
		return listingPin({
			listing: { ...listing, notInterested: current.hidden !== null },
			status,
			score: result.score,
			hidden: autoHidden(status, result, listing.position_looked_up),
			verdict: stamp
		});
	});
	let placePoints = $derived(placeFeatures(data.travelNow.map((row) => row.place)));
	/** The own places the map shows as it is now, named in its label. */
	let placesInView = $state<string[]>([]);
	let mapSeen = $state(false);
	/** Own places the small map leaves out; a button shows them. */
	let placesOutside = $derived(
		mapSeen
			? placePoints.filter(({ properties: { id, own } }) => own && !placesInView.includes(id))
			: []
	);
	let placeMap: { showPlaces: (ids: string[]) => void } | undefined = $state();
	/** The way there, said with a tapped place's name. */
	let placeNotes = $derived(
		Object.fromEntries(
			(found?.id === listing.id ? found.rows : data.travelNow).map(({ place, minutes }) => [
				place.id,
				travelBy(minutes[data.preferences.commute_mode], data.preferences.commute_mode)
			])
		)
	);
	let mapLabel = $derived.by(() => {
		const name = listingName(listing);
		const names = placePoints
			.filter((place) => placesInView.includes(place.properties.id))
			.map((place) => place.properties.name);
		return names.length === 0
			? m.listing_map_label({ name })
			: m.listing_map_label_places({ name, places: names.join(', ') });
	});
	// The breakdown unfolds from the tag's stub, as on the feed.
	let scoreOpen = $state(false);
	let photoViewer: { open: (at: number) => void } | undefined = $state();
	/** The strip stands in the home's row, and on a wide screen above the rows: the one that shows. */
	let strips: HTMLElement[] = [];
	const gallery = () => strips.find((strip) => strip.offsetParent !== null);
	function inStrips(strip: HTMLElement) {
		strips.push(strip);
		return () => void (strips = strips.filter((other) => other !== strip));
	}

	/** Saving from the photo viewer: failed when it was shown and then taken back. */
	let photoSave = $state<'idle' | 'failed' | 'saved' | 'hidden'>('idle');

	/** Reached with the keyboard, a photo at the edge comes in whole. */
	function wholePhoto({ currentTarget: photo }: { currentTarget: HTMLElement }) {
		if (photo.matches(':focus-visible'))
			photo.scrollIntoView({ block: 'nearest', inline: 'start' });
	}

	// The drawings come after the photos, in the strip and at full size.
	let drawings = $derived(listing.floorPlans.map((plan) => plan.picture));
	let pictures = $derived([...listing.images, ...drawings]);

	/** What is known of each drawing: its size once it is there, or that it did not come. */
	let drawn = $state<
		Record<string, { ratio?: number; width?: number; missing?: 'failed' | 'trying' }>
	>({});

	function drawingShown(url: string, { naturalWidth, naturalHeight }: HTMLImageElement) {
		drawn[url] =
			naturalHeight > 0 ? { ratio: naturalWidth / naturalHeight, width: naturalWidth } : {};
	}

	/** Another try at a drawing, which takes the message's place only once it is there. */
	function retryDrawing(url: string, button: HTMLButtonElement) {
		if (drawn[url]?.missing === 'trying') return;
		const box = button.closest('.plan-box');
		drawn[url] = { missing: 'trying' };
		const image = new Image();
		image.referrerPolicy = 'no-referrer';
		image.onload = async () => {
			const focused = document.activeElement === button;
			drawingShown(url, image);
			await tick();
			if (focused) box?.querySelector<HTMLButtonElement>('.plan')?.focus({ preventScroll: true });
		};
		image.onerror = () => (drawn[url] = { missing: 'failed' });
		image.src = url;
	}

	function drawingTitle(i: number) {
		return drawings.length > 1 ? m.floor_plan_title_n({ n: i + 1 }) : m.floor_plan_title();
	}

	/** What the paper tag on the first photo says after the number, also in the photo's name. */
	let photosWord = $derived(
		[
			listing.images.length === 1 ? m.listing_photos_one() : m.listing_photos_many(),
			listing.floorPlans.length > 0 && m.floor_plan_and()
		]
			.filter(Boolean)
			.join(' ')
	);

	// A drawing's shape is fetched once the page is at rest, so its row opens at
	// the right height: with many photos the strip has not come to it by then.
	$effect(() => {
		const unseen = drawings.filter((url) => !untrack(() => drawn[url]));
		if (unseen.length === 0) return;
		let left = false;
		void atRest().then(() => {
			if (left) return;
			for (const url of unseen) {
				const image = new Image();
				image.referrerPolicy = 'no-referrer';
				image.onload = () => {
					if (!left && !drawn[url]) drawingShown(url, image);
				};
				image.src = dev ? url : thumbnail(url);
			}
		});
		return () => (left = true);
	});

	function openDrawingLabel(i: number) {
		if (drawn[drawings[i]]?.missing) return m.floor_plan_open_failed({ name: drawingTitle(i) });
		return drawings.length > 1 ? m.floor_plan_open_n({ n: i + 1 }) : m.floor_plan_open();
	}

	function openFileLabel(i: number) {
		return drawings.length > 1 ? m.floor_plan_pdf_n({ n: i + 1 }) : m.floor_plan_pdf();
	}

	function openPhotos(at: number) {
		photosOpen = true;
		photoViewer?.open(at);
	}

	/** The photo number under the score that opened the viewer, when one did. */
	let openedFrom: HTMLElement | null = null;
	function openPhotoFrom(event: MouseEvent & { currentTarget: HTMLElement }, at: number) {
		openedFrom = event.currentTarget;
		openPhotos(at);
	}

	/** A photo in the strip, unless a number under the score opened the viewer. */
	function photoInStrip(at: number) {
		if (openedFrom) return null;
		return gallery()?.children[at]?.querySelector('img');
	}

	/**
	 * Back from the photos: to the number that opened them, else the strip
	 * shows, and focuses, the photo the viewer was on.
	 */
	function returnToPhoto(at: number) {
		photosOpen = false;
		const from = openedFrom;
		openedFrom = null;
		if (from?.isConnected) return from.focus({ preventScroll: true });
		const photo = gallery()?.children[at] as HTMLElement | undefined;
		photo?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
		photo?.focus({ preventScroll: true });
	}
	// When the home was first posted anywhere, else when the app first saw it.
	let firstPosted = $derived(
		listing.sources
			.map((s) => s.posted_at)
			.filter((d): d is string => Boolean(d))
			.sort()[0] ?? null
	);
	let postedAt = $derived(firstPosted ?? listing.first_seen_at);
	// How it is let (spec 7.2) decides what gets a home, so it is said, also when not known.
	let letting = $derived(
		lettingOf(
			listing.contract_type,
			listing.sources.map((s) => s.source)
		)
	);
	let queueLandlord = $derived(queueLandlordOf(listing.sources.map((s) => s.source)));
	const lettingText: Record<Letting, () => string> = {
		queue: () => m.letting_queue(),
		// A warned home is never hurried: hurry is what a scam counts on.
		second_hand: () => (warned ? m.letting_second_hand_warned() : m.letting_second_hand()),
		unknown: () => m.letting_unknown()
	};
	let timeZone = $derived(data.preferences.time_zone);
	/** A let that ends, which can rule a home out. A second-hand one says its end by itself. */
	let limited = $derived.by(() => {
		const { available_from: from, available_to: to, contract_type: contract } = listing;
		if (!to || contract === 'second_hand') return null;
		const months = letMonths(from, to);
		const date = shortDate(to);
		return months === 1 ? m.listing_let_month({ date }) : m.listing_let_months({ months, date });
	});
	/** Type, how it is let and from when. */
	let kind = $derived(
		[
			typeLabel[listing.type](),
			lettingTag(letting, listing.contract_type),
			// A let with an end says its whole period; the start is in it.
			listing.contract_type === 'second_hand' && listing.available_to
				? letPeriod(listing.available_from, listing.available_to, timeZone)
				: listing.available_from
					? m.listing_available_from({ date: shortDate(listing.available_from) })
					: null
		].filter((part) => part !== null)
	);
	/**
	 * Why the member's answer about second-hand homes rules this one out, and
	 * whether it is off their feed or stays because the household tracks it.
	 */
	let outside = $derived.by(() => {
		// Asked of the rule itself: a home that is also too dear says both.
		const ruledOut = secondHandRuledOut(listing, data.preferences);
		if (!ruledOut) return null;
		const kept = !autoHidden(current.status?.status ?? 'new', result, listing.position_looked_up);
		if (ruledOut === 'second_hand') {
			return { kept, why: m.listing_hidden_second_hand_long() };
		}
		// A let without an end date is never too short.
		const { months: length, left } = letLength(listing.available_from, listing.available_to!);
		const about = {
			length: length === 0 ? m.listing_under_one() : String(length),
			months: data.preferences.second_hand_min_months
		};
		const why = left
			? m.listing_hidden_short_let_left(about)
			: m.listing_hidden_short_let_long(about);
		return { kept, why };
	});
	/** A length was asked for, and this ad cannot answer: the home is kept. */
	let noEndDate = $derived(
		data.preferences.second_hand === 'min_months' &&
			listing.contract_type === 'second_hand' &&
			!listing.available_to
	);
	/** A text this short is shown as it is: a fold would hide nothing. */
	let shortText = $derived((listing.description?.length ?? 0) < 200);

	// What the home costs each month (spec 7.2), and what its landlord asks for
	// beside how the income compares with the rent (spec 7.5).
	let cost = $derived(monthlyCost(listing, data.costs));
	let incomeText = $derived(
		data.incomeRatio === null ? null : m.income_ratio({ times: formatNumber(data.incomeRatio) })
	);

	/** On the tag: short, and honest about an income that is missing. */
	let incomeOnTag = $derived.by(() => {
		if (data.incomeRatio === null) return null;
		const times = formatNumber(data.incomeRatio);
		return data.incomeStanding.state === 'partial'
			? m.income_ratio_tag_partial({ times })
			: m.income_ratio_tag({ times });
	});
	/** The row about income: the landlord's rule when it is known, else how yours stands. */
	let landlordAnswer = $derived(
		data.landlordNote?.answer ??
			incomeOnTag ??
			(data.incomeStanding.state === 'missing'
				? `${m.income_ratio_fill_in()}. ${m.income_ratio_missing()}`
				: m.landlord_asks_unknown())
	);
	const incomeQuestion: Question = {
		sv: m.landlord_income_question({}, { locale: 'sv' }),
		en: m.landlord_income_question({}, { locale: 'en' })
	};
	let moveInAnswer = $derived.by(() => {
		if (!moveIn) return m.move_in_no_rent();
		const total = formatAmount(moveIn.total);
		if (moveIn.incomplete) return m.move_in_answer_at_least({ total });
		return moveIn.refundable > 0
			? m.move_in_answer_deposit({ total, deposit: formatAmount(moveIn.refundable) })
			: m.move_in_answer({ total });
	});
	// The rent beside that of similar homes (spec 7.2), for a home that can be compared.
	let compared = $derived(data.rentComparison);
	let comparisonAnswer = $derived.by(() => {
		if (!compared) return '';
		if (compared.state === 'few') {
			if (!compared.scb) return m.rent_compare_few();
			return m.rent_compare_scb({
				rent: formatNumber(compared.scb.perM2),
				median: formatNumber(compared.scb.median)
			});
		}
		if (compared.state === 'error') return m.rent_compare_error();
		const figures = { rent: formatNumber(compared.perM2), median: formatNumber(compared.median) };
		if (compared.verdict === 'same') return m.rent_compare_same(figures);
		const percent = formatNumber(Math.abs(compared.difference));
		return compared.verdict === 'above'
			? m.rent_compare_above({ percent, ...figures })
			: m.rent_compare_below({ percent, ...figures });
	});
	/** What the tag says when the rent is far from similar homes'. */
	let rentApart = $derived.by(() => {
		if (compared?.state !== 'compared' || !compared.farApart) return null;
		const percent = formatNumber(Math.abs(compared.difference));
		return compared.difference > 0
			? m.rent_compare_tag_above({ percent })
			: m.rent_compare_tag_below({ percent });
	});

	// A summary made while the page is open (a home just pasted) brings its own
	// warning signs, which count at once.
	let foundSigns = $state.raw<{ id: string; signs: AiSign[]; flags: ShownSummary['flags'] }>();
	/** The ad is being read for signs now: the row says so, and what it finds is said. */
	let readingSigns = $state(false);
	let signsSaid = $state('');
	$effect(() => {
		const id = data.listing.id;
		const made = data.summary;
		const waiting = data.warnings.checked && made instanceof Promise;
		let left = false;
		readingSigns = waiting;
		signsSaid = '';
		void Promise.resolve(made).then(
			async (summary) => {
				if (left) return;
				readingSigns = false;
				if (!summary) return;
				const before = untrack(() => openWarnings.length);
				foundSigns = { id, signs: summary.signs, flags: summary.flags };
				await tick();
				if (!left && waiting && openWarnings.length > before)
					signsSaid = m.warning_found_said({ signs: signNames(openWarnings) });
			},
			() => {
				if (!left) readingSigns = false;
			}
		);
		return () => (left = true);
	});
	let signs = $derived(
		data.warnings.checked && foundSigns?.id === data.listing.id
			? withAiSigns(
					data.warnings.signs,
					foundSigns.signs,
					data.listing.title,
					data.listing.description
				)
			: data.warnings.signs
	);
	// Warning signs (spec 7.9): the household's own decisions at the tap.
	let scamRows = $derived(warningChanges.over(data.listing.id, data.warnings.rows));
	let openWarnings = $derived(openSigns(signs, scamRows));
	let flag = $derived(scamRows.find((row) => row.sign === null));
	let warned = $derived(isWarned(signs, scamRows));
	/** Signs still to look at: the open ones, and what stands alone once others are checked. */
	let unchecked = $derived(listedSigns(signs, scamRows).filter((sign) => sign.state !== 'checked'));
	// Finding no sign counts only where the app has read the ad for one.
	let looked = $derived(signsLooked(data.warnings.checked, listing.description));
	/** "Nycklar med post, betalning före visning". */
	function signNames(found: readonly { kind: SignKind }[], first?: string): string {
		const names = [...new Set(found.map((sign) => signLabel[sign.kind]()))];
		if (first) names.unshift(first);
		return names.map((name, i) => (i > 0 ? name.toLocaleLowerCase() : name)).join(', ');
	}
	let warningsAnswer = $derived.by(() => {
		// What a member saw for themselves comes before what a rule matched.
		if (warned)
			return m.warning_answer_advice({
				signs: signNames(
					openWarnings,
					flag ? m.warning_flagged_by({ who: memberName(flag.created_by) }) : undefined
				)
			});
		if (unchecked.length > 0) return m.warning_answer_alone({ signs: signNames(unchecked) });
		if (withoutLoneSigns(signs).length > 0) return m.warning_answer_checked();
		// Nothing found counts only where the ad was read for it.
		if (!looked) return m.warning_answer_unread();
		return readingSigns ? m.warning_reading() : m.warning_answer_none();
	});
	// What moving in costs once (spec 7.5).
	let moveIn = $derived(moveInCost(listing, data.costs));
	/** The ad says the deposit, or that there is none: the household's estimate is not used. */
	let depositStated = $derived(
		moveIn?.lines.some((line) => line.item === 'deposit' && ['stated', 'none'].includes(line.basis))
	);

	const moveInLabel: Record<MoveInLine['item'], () => string> = {
		first_rent: () => m.move_in_item_first_rent(),
		deposit: () => m.move_in_item_deposit()
	};

	function moveInBasis(line: MoveInLine): string {
		const months = line.months === undefined ? '' : formatNumber(line.months);
		switch (line.basis) {
			case 'first_rent':
				return listing.utilities_sek
					? m.move_in_basis_first_rent_fees()
					: m.move_in_basis_first_rent();
			case 'stated':
				return months ? m.move_in_basis_stated_months({ months }) : m.move_in_basis_stated();
			case 'none':
				return m.move_in_basis_none();
			case 'not_stated':
				return m.move_in_basis_not_stated();
			default:
				return months ? m.move_in_basis_estimate_months({ months }) : m.move_in_basis_estimate();
		}
	}

	const costLabel: Record<CostLine['item'], () => string> = {
		fees: () => m.cost_item_fees(),
		electricity: () => m.cost_item_electricity(),
		heating: () => m.cost_item_heating(),
		water: () => m.cost_item_water(),
		internet: () => m.cost_item_internet(),
		other: () => m.cost_item_other()
	};

	function costBasis(line: CostLine): string {
		switch (line.basis) {
			case 'included':
				return m.cost_basis_included();
			case 'assumed_included':
				return m.cost_basis_assumed();
			case 'stated':
				return m.cost_basis_stated();
			case 'unknown':
				return m.cost_basis_unknown();
			default: {
				const rate =
					line.item === 'electricity'
						? data.costs.electricityPerM2
						: line.item === 'heating'
							? data.costs.heatingPerM2
							: null;
				return rate !== null && listing.size_m2 !== null
					? m.cost_basis_per_m2({
							size: formatNumber(listing.size_m2),
							rate: formatNumber(rate)
						})
					: m.cost_basis_estimate();
			}
		}
	}

	function costAmount(line: CostLine): string {
		if (line.amount === null) return '–';
		if (line.amount === 0) return m.cost_amount_included();
		return formatRent(line.amount);
	}

	function yesNo(value: boolean | null): string | null {
		return value === null ? null : value ? m.listing_yes() : m.listing_no();
	}

	/** The home as the listing tells it, with pets and smoking read from its text. */
	let told = $derived({ ...listing, ...rulesInText(listing.description) });
	/** Every fact with its value; null is what the listing should say and does not. */
	let facts = $derived.by(() => {
		const rows: { label: string; value: string | number | null }[] = [
			{ label: m.listing_field_type(), value: typeLabel[listing.type]() },
			{
				label: m.listing_field_contract(),
				value: listing.contract_type === 'unknown' ? null : contractLabel[listing.contract_type]()
			},
			{
				label: m.listing_field_available_from(),
				value: listing.available_from
					? [listing.available_from, listing.available_to]
							.filter((date) => date !== null)
							.map(shortDate)
							.join(' – ')
					: null
			},
			{ label: m.listing_field_furnished(), value: yesNo(listing.furnished) },
			{ label: m.listing_field_balcony(), value: yesNo(listing.balcony) },
			{ label: m.listing_field_garden(), value: yesNo(listing.garden) },
			{
				label: m.finances_pets(),
				value: told.pets === 'agreed' ? m.pets_agreed() : yesNo(told.pets)
			},
			{ label: m.listing_field_build_year(), value: listing.build_year }
		];
		// Not missed when they are not there.
		if (listing.renovation_year)
			rows.push({ label: m.listing_field_renovation_year(), value: listing.renovation_year });
		if (told.smoking !== null)
			rows.push({ label: m.finances_smoking(), value: yesNo(told.smoking) });
		if (listing.closes_at)
			rows.push({ label: m.listing_field_closes_at(), value: shortDate(listing.closes_at) });
		if (result.distanceKm !== null)
			rows.push({
				label: m.listing_field_distance(),
				value: distanceText(result.distanceKm)
			});
		rows.push({
			label: firstPosted ? m.listing_field_posted() : m.listing_field_first_seen(),
			value: shortDate(postedAt)
		});
		return rows;
	});
	/** The rent before the one the home has now. */
	let rentBefore = $derived(earlierRent(data.changes, listing.rent_sek));
	// Said beside the dates themselves, since a notification about them opens the page here.
	let returned = $derived(recentChange(data.changes, 'returned', null));
	let closesMoved = $derived(recentChange(data.changes, 'closes_at', listing.closes_at));
	let moveInMoved = $derived(recentChange(data.changes, 'available_from', listing.available_from));
	let notSaid = $derived(facts.filter((fact) => fact.value === null).map((fact) => fact.label));

	/** "1 feb.", never broken across lines. */
	function shortDate(value: string): string {
		return unbroken(formatShortDate(value, timeZone));
	}
	/** "i dag" or "1 feb.", for something already done. */
	function day(value: string): string {
		return formatDay(value, timeZone);
	}
	let closesIn = $derived(listing.closes_at ? formatUntil(listing.closes_at, timeZone) : null);
	/** Three days or less to apply. */
	let closesSoon = $derived(
		listing.closes_at !== null && daysUntil(listing.closes_at, timeZone) <= 3
	);
	let ended = $derived(
		current.status?.status === 'rejected' || current.status?.status === 'declined'
	);
	let status = $derived<ListingStatusName>(current.status?.status ?? 'new');
	let applying = $derived(status === 'new' || status === 'saved');
	/** Worth asking until they have applied, when the landlord's rules are not known. */
	let askIncome = $derived(!data.landlordNote);
	/** What the ad leaves out, to ask before applying; not what the AI already asks. */
	const ownAsks = (flags: ShownSummary['flags'] = []) =>
		applying
			? ownQuestions(
					{ ...listing, pets: told.pets },
					{ hasPets: data.hasPets, askIncome },
					flags.map((flag) => flag.ask)
				)
			: [];
	/** What to ask the landlord: the AI's questions, then the app's own. */
	function askList(flags?: ShownSummary['flags']) {
		// What a warning sign already says is not asked a second time (spec 7.9), and
		// no deposit is offered to someone who wants money before a viewing.
		const paying = openWarnings.some((sign) => sign.kind === 'pay_before_viewing');
		const fine = (question: { ask: Question }) => !paying || !/deposit/i.test(question.ask.sv);
		return {
			flags: flags && flagsBesideSigns(flags, withoutLoneSigns(signs)).filter(fine),
			own: ownAsks(flags).filter(fine)
		};
	}
	/** How many there are, for the closed row while the home is judged. */
	let askCount = $derived.by(() => {
		if (!applying) return 0;
		const made = data.summary;
		const flags =
			made instanceof Promise
				? foundSigns?.id === data.listing.id
					? foundSigns.flags
					: undefined
				: made?.flags;
		const { flags: fromAi = [], own } = askList(flags);
		return fromAi.length + own.length;
	});
	/** How well it fits is settled once they have applied. No praise beside a warning. */
	let tagStamp = $derived(applying && !(warned && stamp === 'strong_match') ? stamp : null);
	/** You saved it: the stamp stands where the button was, so the tag keeps its height. */
	let savedByYou = $derived(status === 'saved' && current.status?.changed_by === data.userId);
	/** "Sista dag att anmäla: 28 dec." with one full stop, whether or not the month ends in one. */
	function lastDayToRegister(day: string): string {
		return m.queue_left_out_last_day({ date: shortDate(day).replace(/\.$/, '') });
	}
	/** Let by queue time: interest is registered at the landlord's, not written about. */
	let byQueue = $derived(letting === 'queue');
	let interest = $derived(byQueue ? interestAd(listing.sources) : null);
	/** The last day has passed, or the landlord has taken the ad down. */
	let registerClosed = $derived(
		listing.removed_at !== null ||
			(listing.closes_at !== null && daysUntil(listing.closes_at, timeZone) < 0)
	);
	/** What to get before applying, while that can still be done (spec 7.2). */
	let beforeShown = $derived(applying && !registerClosed);
	let papersCount = $derived(
		!beforeShown || !data.papers?.length
			? null
			: data.papers.length === 1
				? m.row_application_papers_one()
				: m.row_application_papers({ count: data.papers.length })
	);
	/** The same above the letter, where there is room to name one or two. */
	let beforeLine = $derived.by(() => {
		if (!beforeShown) return null;
		if (!data.papers) return { title: m.before_title(), text: m.before_unread() };
		if (!papersCount) return null;
		return data.papers.length > 2
			? { title: m.before_title(), text: papersCount }
			: { title: m.before_to_fix(), text: papersText(data.papers, data.members, getLocale()) };
	});
	/** The tag's main step: the letter (for a queue home, registering while it can be done),
	    then the landlord's reply (or, without AI to read it, that there is one), then nothing. */
	let mainStep = $derived(
		applying
			? interest
				? registerClosed
					? 'closed'
					: 'register'
				: 'write'
			: status === 'offered'
				? 'answer'
				: ['applied', 'viewing_booked'].includes(status)
					? data.replyAvailable
						? 'reply'
						: 'heard'
					: null
	);

	// Sent off to register: the question waits here for when they come back, also
	// if the phone has let the page go in between.
	let asked = $state(false);
	let askBox = $state<HTMLDivElement>();
	let askShown = $derived(asked && (mainStep === 'register' || mainStep === 'closed'));
	/** A question asked while the page is away is read out when the member is back. */
	let pageShown = $state(true);
	$effect(() => {
		const key = askedKey(data.userId, listing.id);
		try {
			asked = isAsked(localStorage, key);
		} catch {
			asked = false;
		}
	});
	function setAsked(value: boolean, id = listing.id) {
		if (id === listing.id) asked = value;
		try {
			if (value) localStorage.setItem(askedKey(data.userId, id), '1');
			else localStorage.removeItem(askedKey(data.userId, id));
		} catch {
			// Without storage the question lasts as long as the page.
		}
	}
	function registering() {
		setAsked(true);
		// With large text the question can be taller than the screen: then its first line leads.
		void tick().then(() =>
			askBox?.scrollIntoView({
				block: askBox.offsetHeight > window.innerHeight / 2 ? 'start' : 'nearest'
			})
		);
	}
	const focusRegister = () => refocus(() => tagActions?.querySelector<HTMLElement>('a.register'));
	/** An answer takes the question away at once; a save that fails brings it back. */
	function answering(hooks: { onstart?: () => void } = {}) {
		const id = listing.id;
		return statusSubmit('ask', {
			onstart: () => {
				setAsked(false, id);
				hooks.onstart?.();
			},
			onfailed: () => setAsked(true, id),
			tell: true
		});
	}
	const answerAsked: SubmitFunction = (input) => {
		if (sameTap()) return input.cancel();
		const answer = answering()(input);
		// The question is gone at once: the keyboard moves on to the status.
		void focusTag('save');
		return answer;
	};
	/** The home "Not yet" was said about, to tell them they will be reminded. */
	let putAsideId = $state<string | null>(null);
	/** "Not yet" takes the question away: the keyboard goes back to "Register interest". */
	function skipAsk() {
		putAsideId = listing.id;
		setAsked(false);
		void focusRegister();
	}
	/** "Not yet" saves the home, so that its last day is reminded about (spec 7.7). */
	const saveNotYet: SubmitFunction = (input) => {
		if (sameTap()) return input.cancel();
		const id = listing.id;
		const answer = answering({ onstart: () => (putAsideId = id) })(input);
		void focusRegister();
		return answer;
	};
	/** Whether a reminder about the last day is still to come. */
	let reminderAhead = $derived.by(() => {
		const end = listing.closes_at ? endOfDay(listing.closes_at, timeZone) : null;
		if (!end) return false;
		return data.preferences.reminder_hours_before.some(
			(hours) => Date.parse(end) - hours * 3_600_000 > Date.now()
		);
	});
	let remindedLine = $derived(
		putAsideId === listing.id &&
			status === 'saved' &&
			!current.hidden &&
			reminderAhead &&
			!askShown &&
			listing.closes_at
			? m.queue_apply_saved_reminder({ date: shortDate(listing.closes_at).replace(/\.$/, '') })
			: ''
	);

	/** How many live in the household: alone there is no one's place to choose. */
	let memberCount = $derived(Object.keys(data.members).length);
	/** The household's queues with this landlord, longest wait first (spec 7.14). */
	let standings = $derived(queueStandings(data.queues, todayIn(timeZone)));
	let advice = $derived(queueAdvice(standings));
	let queued = $derived(standings.map((standing) => standing.member));
	/** MKB's queue is Boplats Syd's, not its own. */
	let queueKeeper = $derived(
		throughBoplats(listing.sources) ? 'Boplats Syd' : queueLandlord && sourceText(queueLandlord.id)
	);
	let queueMonth = $derived((joined: string) => formatQueueMonth(joined, getLocale()));
	/** Whose login to register with: said before they leave for the landlord's site. */
	let logIn = $derived.by(() => {
		if (advice.kind === 'overdue') {
			return memberCount > 1 ? m.queue_apply_overdue() : m.queue_apply_overdue_alone();
		}
		if (advice.kind === 'nobody' || memberCount < 2) return null;
		const month = queueMonth(advice.since);
		if (advice.kind === 'tie') return m.queue_apply_tie({ month });
		const name = data.members[advice.member] ?? '';
		if (advice.member === data.userId) {
			return advice.kind === 'only'
				? m.queue_apply_only_you({ month })
				: m.queue_apply_log_in_you({ month });
		}
		return advice.kind === 'only'
			? m.queue_apply_only({ name, month })
			: m.queue_apply_log_in({ name, month });
	});
	/** The same in two words, for the button in the phone's bar. */
	let logInShort = $derived.by(() => {
		if ((advice.kind !== 'longest' && advice.kind !== 'only') || memberCount < 2) return null;
		return advice.member === data.userId
			? m.queue_apply_dock_you()
			: m.queue_apply_dock_member({ name: data.members[advice.member] ?? '' });
	});
	/** Who is in the queue since when, in one line; who is first only while it matters. */
	let queueLine = $derived.by(() => {
		if (standings.length === 0) return null;
		const first = advice.kind === 'longest' && byQueue && applying ? advice.member : null;
		const part = ({ member, since, overdue }: Standing) => {
			const params = { month: queueMonth(since), name: data.members[member] ?? '' };
			let text = member === data.userId ? m.queue_in_you(params) : m.queue_in_member(params);
			if (overdue) text = m.queue_in_overdue({ part: text });
			else if (member === first) text = m.queue_in_longest({ part: text });
			return text;
		};
		return m.queue_in_line({ list: standings.map(part).join(', ') });
	});

	/** Whose queue place was used (spec 7.14), for a home past applying. */
	let placed = $derived.by(() => {
		if (applying || memberCount < 2) return null;
		const row = placeRow(current.history);
		if (!row) return null;
		if (row.queue_place_of || row.queue_place_both) return row;
		const sent = ['applied', 'viewing_booked', 'offered', 'signed'].includes(status);
		return byQueue && sent ? row : null;
	});
	const queuePlaceSubmit =
		(id: string, value: string): SubmitFunction =>
		(input) => {
			return listingChanges.submit({
				key: [listing.id, `queue-place:${listing.id}`],
				change: () => setQueuePlace(id, queuePlaceUsed(value)),
				failed: failedText()
			})(input);
		};
	/** Said after the status in the slip, so the place is seen as saved. */
	let placeSaid = $derived.by(() => {
		if (!byQueue || !placed) return '';
		if (placed.queue_place_both) return m.queue_apply_used_both();
		const member = placed.queue_place_of;
		if (!member || !(member in data.members)) return '';
		return member === data.userId
			? m.queue_apply_used_mine()
			: m.queue_apply_used_theirs({ owner: possessive(data.members[member], getLocale()) });
	});
	function toLetter() {
		cameFrom = { button: document.activeElement, to: 'letter' };
		void messageFold?.show();
	}
	/** After the viewing: a short letter that says yes, unless one of their own is under way. */
	function sayYes() {
		composer?.write('goOn');
		toLetter();
	}
	/** Some time after the application: a short letter that asks how it goes. */
	function writeAgain() {
		// The other member may have written since this page was opened.
		void reloadPage();
		composer?.write('followUp');
		toLetter();
	}
	// Asked from the same day as the reminder and På gång do (spec 7.7).
	let application = $derived({
		appliedAt: current.status?.changed_at ?? '',
		letterAt: notes.filter((note) => isSentNote(note.body)).at(-1)?.created_at ?? null,
		closesAt: listing.closes_at,
		keptWaitingAt: waitChanges.over(listing.id, listing.kept_waiting_at)
	});
	let followUpDays = $derived(data.preferences.reminder_follow_up_days);
	let followsUp = $derived(
		status === 'applied' &&
			!byQueue &&
			!current.hidden &&
			timeToFollowUp(application, followUpDays, timeZone, new Date())
	);
	/** While nothing is asked: the day it will be. */
	let waiting = $derived(countedFrom(application, timeZone).waited);
	let asksAgain = $derived(
		status === 'applied' && !byQueue && !followsUp
			? followUpDay(application, followUpDays, timeZone)
			: null
	);
	/** Who chose to wait: this member, until the server's answer is loaded. */
	let waitingBy = $derived(
		application.keptWaitingAt === listing.kept_waiting_at ? listing.kept_waiting_by : data.userId
	);
	/** The day the question comes back when they choose to wait now. */
	let waitUntil = $derived(
		followUpDay({ ...application, keptWaitingAt: new Date().toISOString() }, followUpDays, timeZone)
	);
	const agoOf = (value: string) => formatAgo(value, timeZone).replace(/(\d) /, '$1\u00a0');
	/** A date that ends a sentence, where "jan." must not give two full stops. */
	const lastDate = (value: string) => shortDate(value).replace(/\.$/, '');
	const asksAgainText = (day: string) =>
		(waiting || wroteAgain ? m.follow_up_next : m.follow_up_first)({ date: lastDate(day) });
	/** The letter sent since the application, to ask how it goes. */
	let wroteAgain = $derived.by(() => {
		const from = Date.parse(application.appliedAt) + 60_000;
		return notes.findLast((note) => isSentNote(note.body) && Date.parse(note.created_at) > from);
	});
	/** The other member wrote, and the landlord has not had time to answer: said before a second letter. */
	let otherWrote = $derived(
		asksAgain && wroteAgain?.author_id && wroteAgain.author_id !== data.userId
			? m.going_on_written({
					date: formatShortDateTime(wroteAgain.created_at, timeZone),
					who: memberName(wroteAgain.author_id)
				})
			: null
	);
	/** Since when a letter has waited for the answer to whether it was sent (bound to the composer). */
	let letterOut = $state<number | null>(null);
	/** Asked on the card too, which is what shows when they come back from the landlord's page. */
	let asksSent = $derived(
		status === 'applied' &&
			!byQueue &&
			!current.hidden &&
			letterOut !== null &&
			letterOut > Date.parse(application.appliedAt)
	);
	const toNowHeading = () => refocus(() => nowCard?.querySelector('h2'));
	function saveSent() {
		if (composer?.saveSent()) void toNowHeading();
		else toLetter();
	}
	/** "We have an answer": the card asks which. */
	let whichFor = $state<string | null>(null);
	let asksAnswer = $derived(whichFor === listing.id && status === 'applied');
	function askAnswer() {
		whichFor = listing.id;
		void toNowHeading();
	}
	async function heard(picked: ListingStatusName) {
		await answerWith(picked);
		whichFor = null;
	}
	/** The letter sent since the viewing: they have said that they want the home. */
	let saidYes = $derived.by(() => {
		const seen = current.status?.viewing_at;
		if (!seen) return null;
		return notes.find((note) => isSentNote(note.body) && note.created_at > seen) ?? null;
	});
	function toMainStep() {
		// The day, the rules and the two answers are all with the status.
		if (mainStep === 'heard' && status === 'applied') return askAnswer();
		if (mainStep === 'answer' || mainStep === 'heard') return void changeStatus();
		if (mainStep !== 'reply') return toLetter();
		cameFrom = { button: document.activeElement, to: 'reply' };
		void replyFold?.show('#reply-text');
	}
	/** Applied for when the page opened: what comes next stands above the home. It stays put
	    while the page is open, so a status picked further down does not move from under the finger. */
	let applicationFirst = $derived.by(() => {
		void listingId;
		return untrack(() => !applying);
	});
	/** Warned when the page opened: the contract's row comes first, and stays there while it is open. */
	let warningsFirst = $derived.by(() => {
		void listingId;
		return untrack(() => warned);
	});
	/** Signed when the page opened: no reply is waited for. */
	let signedFirst = $derived.by(() => {
		void listingId;
		return untrack(() => status === 'signed');
	});

	// The check before the household pays or signs (spec 7.3): first in its row
	// with an offer, where it stays while the page is open.
	let offeredFirst = $derived.by(() => {
		void listingId;
		return untrack(() => status === 'offered');
	});
	let signingOpen = $derived.by(() => offeredFirst);
	let signingTicks = $derived(data.signing && signingChanges.over(data.listing.id, data.signing));
	let steps = $derived(signingSteps(listing.contract_type));
	// The warning signs nobody has looked into, and the household's own flag (spec 7.9).
	let signCount = $derived(unchecked.length + (flag ? 1 : 0));
	let signsDismissed = $derived(
		signs.some((sign) => scamRows.some((row) => row.sign === sign.key))
	);
	let counted = $derived(countedSteps(steps, looked, signCount));
	let signed = $derived(signingDone(counted, signingTicks ?? [], signCount));
	let signingCount = $derived(
		signed.size === counted.length && counted.includes('signs')
			? m.signing_answer_all()
			: m.signing_answer({ done: signed.size, total: counted.length })
	);
	// Said even with the row closed, and never as if all of it had been checked.
	let signingAnswer = $derived(
		signingTicks
			? [
					signingCount,
					unchecked.length > 0 && m.signing_answer_signs({ count: unchecked.length }),
					flag && m.signing_answer_flagged(),
					!looked && m.signing_answer_unread()
				]
					.filter(Boolean)
					.join(' · ')
			: m.signing_failed()
	);
	let checkShown = $derived(signingShown(status, letting));
	let rentLine = $derived.by(() => {
		if (compared?.state !== 'compared') return null;
		if (compared.verdict === 'same') return m.signing_rent_same();
		const percent = formatNumber(Math.abs(compared.difference));
		return compared.verdict === 'above'
			? m.signing_rent_above({ percent })
			: m.signing_rent_below({ percent });
	});
	/** What is not ticked yet, by name: said before a contract is saved, and after. */
	let openChecks = $derived.by(() => {
		if (!checkShown || !signingTicks) return '';
		const names = {
			signs: m.warning_title,
			seen: m.signing_seen,
			landlord: m.signing_landlord,
			sublet: m.signing_sublet,
			contract: m.signing_contract
		};
		return counted
			.filter((step) => !signed.has(step))
			.map((step) => names[step]().toLocaleLowerCase(getLocale()))
			.join(', ');
	});

	// The status saves as soon as it is picked, and follows the stored status when
	// it changes elsewhere (such as "Did you send it?" in the message composer).
	let selectedStatus = $derived<ListingStatusName>(current.status?.status ?? 'new');
	// From what is saved: an answer that waits for a yes has changed nothing.
	let taken = $derived(stepsTaken(status, current.history, selectedStatus !== status));
	const statusSave = new Autosave({ refresh: false });
	/** Reached with the arrow keys, and not saved until Enter or the next field. */
	let pickWaits = $state(false);

	// What was just done to the listing, in a slip at the bottom of the screen
	// with its undo, as on the feed (spec 7.3).
	type Notice =
		| { kind: 'status'; status: ListingStatusName; from: 'tag' | 'steps' | 'ask' }
		| { kind: 'hidden' }
		/** They keep waiting; `before` is what an undo puts back. */
		| { kind: 'wait'; before: string | null };
	let notice = $state<Notice | null>(null);
	/** The change the slip can undo, and the status it replaced. */
	let undoable: { step: StatusStep; before: typeof current.status } | null = null;
	// The slip waits while a pointer or keyboard focus is on it, and under the open photos.
	let noticeHeld = $state(false);
	let photosOpen = $state(false);
	$effect(() => {
		if (!notice) noticeHeld = false;
	});
	$effect(() => {
		if (!notice || noticeHeld || photosOpen) return;
		const shown = notice;
		const timer = setTimeout(() => {
			if (notice === shown) notice = null;
		}, 10_000);
		return () => clearTimeout(timer);
	});
	// The slip is about one listing: it does not follow to the next.
	let listingId = $derived(data.listing.id);
	$effect(() => {
		void listingId;
		notice = null;
		cameFrom = null;
		moreOpen = false;
		putAsideId = null;
	});

	let tagActions = $state<HTMLDivElement>();

	// On a phone the tag's two main actions stay in reach while the household has
	// not applied, when it is a matter of being quick: a bar on the tabs
	// holds them while the tag's own are off the screen, until the household's own
	// application, which has them itself, comes into view. It never lies over the
	// rent, the rooms and the size: on a very low screen it waits for a scroll.
	let factBoxes = $state<HTMLElement>();
	let actionsAway = $state(false);
	let factsClear = $state(false);
	let applicationShown = $state(false);
	let dock = $state<HTMLDivElement>();
	$effect(() => {
		const application = document.getElementById('application');
		if (!tagActions || !application || !factBoxes) return;
		// What the bars cover at the top and the bottom; a phone's own bar makes the tabs taller.
		const tabs = document.querySelector<HTMLElement>('.tab-bar')?.offsetHeight ?? 0;
		const actions = new IntersectionObserver(
			([{ intersectionRatio }]) => (actionsAway = intersectionRatio < 0.9),
			{ rootMargin: `-52px 0px -${tabs}px`, threshold: [0, 0.9] }
		);
		// Everything above the bar counts as clear, also when it is scrolled past in one jump.
		const facts = new IntersectionObserver(
			([{ intersectionRatio }]) => (factsClear = intersectionRatio >= 0.99),
			{ rootMargin: `100000px 0px -${tabs + 57}px`, threshold: [0, 0.99] }
		);
		const own = new IntersectionObserver(
			([{ isIntersecting }]) => (applicationShown = isIntersecting),
			{ rootMargin: `-52px 0px -${tabs + 56}px` }
		);
		actions.observe(tagActions);
		facts.observe(factBoxes);
		own.observe(application);
		return () => {
			actions.disconnect();
			facts.disconnect();
			own.disconnect();
		};
	});

	/** Saved from the bar: the keyboard stays in it. */
	const saveOnDock: SubmitFunction = (input) => {
		const answer = statusSubmit('tag', { onstart: () => glow.lightUp() })(input);
		void refocus(() => dock?.querySelector<HTMLElement>('button'));
		return answer;
	};

	/** A pressed button was replaced by the next one: keyboard focus moves on to that. */
	const focusTag = (act: 'save' | 'hide') =>
		refocus(() => tagActions?.querySelector<HTMLElement>(`[data-act='${act}']`));

	/**
	 * A status change, shown at once and saved in the background. `follow` is
	 * the steps' own save, which says how it goes beside them.
	 */
	function statusSubmit(
		from: 'tag' | 'steps' | 'ask',
		hooks: {
			onstart?: () => void;
			onsaved?: () => void;
			onfailed?: (picked: ListingStatusName) => void;
			/** The failure is also said in the slip, though the caller does something about it. */
			tell?: boolean;
		} = {},
		follow?: SubmitFunction
	): SubmitFunction {
		return (input) => {
			const { formData } = input;
			if (
				from === 'steps' &&
				lastAnswerBy &&
				formData.get('status') === 'offered' &&
				!formData.has('answer_by') &&
				current.status?.status !== 'offered'
			)
				formData.set('answer_by', lastAnswerBy);
			const change = parseStatusForm(input.formData, timeZone);
			const same = !change || isSameStatus(current.status, change);
			const step = change && statusStep(change, data.userId);
			const before = current.status;
			return listingChanges.submit({
				key: listing.id,
				change: () => (same || !step ? null : setStatus(step)),
				onstart: () => {
					if (!same && step) {
						undoable = { step, before };
						notice = { kind: 'status', status: step.row.status, from };
					}
					hooks.onstart?.();
				},
				onsaved: (saved) => {
					const undo = saved?.undo as { id: string } | undefined;
					if (step) step.savedId = undo?.id ?? null;
					hooks.onsaved?.();
				},
				onfailed: () => {
					if (undoable?.step === step) notice = null;
					if (change) hooks.onfailed?.(change.status);
				},
				failed: hooks.onfailed && !hooks.tell ? null : failedText(),
				with: follow
			})(input);
		};
	}

	/** What the slip says if this does not save; by then another listing may be open. */
	function failedText(): () => string {
		const text = m.save_failed_for({ name: listingName(listing) });
		return () => text;
	}

	/** Save on the tag: the button is gone at once, so the keyboard moves on to the status. */
	const saveOnTag: SubmitFunction = (input) => {
		const answer = statusSubmit('tag', { onstart: () => glow.lightUp() })(input);
		void focusTag('save');
		return answer;
	};

	/** Hide and Show again. */
	function hideSubmit(
		hide: boolean,
		hooks: { onstart?: () => void; onfailed?: () => void } = {}
	): SubmitFunction {
		return (input) => {
			if (sameTap()) return input.cancel();
			const answer = listingChanges.submit({
				key: listing.id,
				change: () => setHidden(hide, data.userId),
				onstart: () => {
					notice = hide ? { kind: 'hidden' } : null;
					hooks.onstart?.();
				},
				onfailed: () => {
					if (notice?.kind === 'hidden') notice = null;
					hooks.onfailed?.();
				},
				failed: hooks.onfailed ? null : failedText()
			})(input);
			void focusTag('hide');
			return answer;
		};
	}

	/** Hide and Show again on the open photos, which say themselves how it went. */
	function hideOnPhotos(hide: boolean): SubmitFunction {
		return (input) => {
			const answer = hideSubmit(hide, {
				onstart: () => (photoSave = hide ? 'hidden' : 'idle'),
				onfailed: () => (photoSave = 'failed')
			})(input);
			void refocus(() => document.querySelector<HTMLElement>('.photo-hide button'));
			return answer;
		};
	}

	/** Where the home was before its position was removed, so it is back at the tap. */
	let removedPosition: { id: string; lat: number; lng: number } | undefined;
	/** The home whose position is asked back without the browser knowing where it was. */
	let restoring = $state('');
	/** What a screen reader hears about the position, and of which home. */
	let positionSaid = $state.raw({ id: '', text: '' });
	/** The button that takes the keyboard when it is next shown; the pressed one is gone. */
	let positionFocus: 'remove' | 'restore' | undefined;

	function takesFocus(button: 'remove' | 'restore') {
		return (node: HTMLButtonElement) => {
			if (positionFocus !== button) return;
			if (document.activeElement && document.activeElement !== document.body) return;
			positionFocus = undefined;
			node.focus({ preventScroll: true });
			node.scrollIntoView({ block: 'nearest' });
		};
	}

	/** "Wrong position" and its undo (spec 7.8). */
	function positionSubmit(remove: boolean): SubmitFunction {
		return (input) => {
			const id = data.listing.id;
			if (sameTap() || (!remove && restoring === id)) return input.cancel();
			const { lat, lng } = listing;
			if (remove && lat !== null && lng !== null) removedPosition = { id, lat, lng };
			const before = removedPosition?.id === id ? removedPosition : undefined;
			const say = (text: string) => (positionSaid = { id, text });
			return positionChanges.submit({
				key: id,
				change: () => (position) => {
					if (remove) {
						return {
							lat: null,
							lng: null,
							position_looked_up: false,
							position_rejected_at: new Date().toISOString()
						};
					}
					// Where it was is not known here: the page keeps saying it is removed
					// until the server answers.
					if (!before) return position;
					return {
						lat: before.lat,
						lng: before.lng,
						position_looked_up: true,
						position_rejected_at: null
					};
				},
				onstart: () => {
					restoring = !remove && !before ? id : '';
					positionFocus = remove ? 'restore' : 'remove';
					say(
						remove
							? m.listing_position_removed_short()
							: before
								? m.listing_position_restored()
								: m.listing_position_restoring()
					);
				},
				onsaved: () => {
					if (!remove) say(m.listing_position_restored());
				},
				onfailed: () => {
					restoring = '';
					positionFocus = remove ? 'remove' : 'restore';
					say('');
				},
				failed: failedText()
			})(input);
		};
	}

	const undoSubmit: SubmitFunction = (input) => {
		if (notice?.kind === 'wait') {
			const answer = undoWait(
				{ id: listing.id, before: notice.before },
				() => (notice = null)
			)(input);
			void refocus(() => nowCard?.querySelector('h2'));
			return answer;
		}
		if (notice?.kind !== 'status' || !undoable) return hideSubmit(false)(input);
		const { step, before } = undoable;
		const fromSteps = notice.from === 'steps';
		const fromAsk = notice.from === 'ask';
		const answer = listingChanges.submit({
			key: listing.id,
			change: () => undoStatus(step, before),
			onstart: () => {
				notice = null;
				// What answered the question is taken back: the question is open again.
				if (!fromAsk) return;
				putAsideId = null;
				setAsked(true);
			},
			before: (formData) => {
				// Its save has been answered by now; when it failed there is nothing to undo.
				if (!step.savedId) return false;
				formData.set('id', step.savedId);
			},
			failed: () => m.listing_undo_failed()
		})(input);
		if (fromSteps) void tick().then(focusStatus);
		else void focusTag('save');
		return answer;
	};
	let storedViewing = $derived(
		current.status?.viewing_at ? instantToLocal(current.status.viewing_at, timeZone) : ''
	);
	/** The last day to answer the offer, as saved (spec 7.3). */
	let storedAnswer = $derived(current.status?.answer_by ?? '');
	/** A day that has already passed, as typed before it was put back. */
	let answerRefused = $state('');
	let answerField = $state<HTMLInputElement>();
	let viewingField = $state<HTMLInputElement>();
	/** The day of an earlier offer, when still to come: Offered fills it in again. */
	let lastAnswerBy = $derived.by(() => {
		const day = current.history.find((change) => change.answer_by)?.answer_by ?? null;
		return day && day >= earliestAnswerDay(null, timeZone) ? day : null;
	});
	/** Saying no to an offer, or a contract that costs something or has checks left: said first. */
	const asksFirst = (picked: string) =>
		(picked === 'declined' && status === 'offered') ||
		(picked === 'signed' &&
			status !== 'signed' &&
			(openChecks !== '' || (status === 'offered' && !!data.offerRules.signing)));
	let confirming = $derived(asksFirst(selectedStatus));
	/** From the tag's day line: to the field, which is further down. */
	async function toAnswerField() {
		if (!applicationFirst) await applicationRow?.unfold();
		const days = answerField?.closest('details');
		if (days) days.open = true;
		await tick();
		answerField?.scrollIntoView({ block: 'center' });
		answerField?.focus({ preventScroll: true });
	}

	// The rating after a viewing (spec 7.15): on the page from a booked
	// viewing on, behind "We've seen it" before that, and at the top of the
	// page once the viewing time has passed.
	let ratingPlace = $derived(ratingOffer(current.status?.status ?? null, anythingSaid(ratings)));
	let viewingPhotos = $derived(
		data.viewingPhotos.map(({ id, item, uploaded_by, created_at }) => {
			const src = resolve('/(app)/listings/[id]/photos/[photo]', {
				id: data.listing.id,
				photo: id
			});
			const taken = m.viewing_changed_by({
				who: (uploaded_by && data.members[uploaded_by]) || m.member_unknown(),
				time: formatShortDateTime(created_at, timeZone)
			});
			return {
				id,
				item,
				src,
				small: `${src}?size=small`,
				caption: item ? `${itemLabel(item)} · ${taken}` : taken
			};
		})
	);
	let seenIt = $state(false);
	/** From the application on; a saved home nobody has visited has nothing to rate or check. */
	let visiting = $derived(ratingPlace === 'card' || (ratingPlace === 'link' && !applying));
	/** "Tell us how it was" in the rating card: the other way in, folded under the scale. */
	let telling = $state(false);
	let ratingAnswer = $derived.by(() => {
		const { mine, other, iWasAway, otherWasAway } = ratings;
		const name = otherMember ?? m.member_unknown();
		if (mine && other?.revealed) {
			const { overallMean } = agreement(ratingValues(mine), ratingValues(other));
			if (overallMean !== null) return m.rating_mean_both({ mean: formatNumber(overallMean) });
		}
		if (mine)
			return mine.overall === null
				? m.rating_mine_no_overall()
				: m.rating_mine({ overall: mine.overall });
		if (iWasAway && other?.revealed && other.overall !== null)
			return m.rating_theirs({ name, overall: other.overall });
		if (iWasAway && !other) return otherWasAway ? m.rating_answer_nobody() : m.rating_you_away();
		if (otherWasAway) return m.rating_other_away({ name });
		return other ? m.rating_other_rated({ name }) : m.rating_answer_before();
	});
	/** From the notes to the field in the rating card, which may be further up. */
	async function tellHow() {
		seenIt = true;
		telling = true;
		await tick();
		if (!ratingNow) await visitRow?.unfold();
		// Folded to a line once it is read or saved: then the button that unfolds it.
		const field =
			document.getElementById('impression-text') ?? document.getElementById('impression-told');
		field?.scrollIntoView({ block: 'center' });
		// The fold's content cannot take the focus until it has begun to unfold.
		for (let frame = 0; field && document.activeElement !== field && frame < 10; frame++) {
			await new Promise(requestAnimationFrame);
			field.focus({ preventScroll: true });
		}
	}
	let nowCard = $state<HTMLElement>();
	// The letter is further down the page: what it says must not move as the card changes.
	$effect.pre(() => {
		void asksSent;
		const still = untrack(() => nowCard)?.nextElementSibling;
		const top = still?.getBoundingClientRect().top;
		if (!still || top === undefined || top > 0 || CSS.supports('overflow-anchor', 'auto')) return;
		void tick().then(() =>
			scrollBy({ top: still.getBoundingClientRect().top - top, behavior: 'instant' })
		);
	});
	/** Beside the rows on a wide screen: taller than the window, it follows the page to its end. */
	let sideHeight = $state(0);
	/** Back to the list the home was opened from. */
	let homes = $derived(toHomes(homeTab.now ?? homeTabFor(data.status?.status)));

	/** "We've seen it": the viewing's row comes, with the rating in it. */
	async function sawIt() {
		seenIt = true;
		await tick();
		void visitRow?.show();
	}
	// "Write to the landlord" on På gång leads here (#letter).
	onMount(() => {
		if (location.hash === '#letter') void tick().then(() => messageFold?.show());
		// The page about what the app can do leads to the thing itself.
		if (location.hash === '#money') void tick().then(() => costFold?.show());
		if (location.hash === '#reply') void tick().then(() => replyFold?.show());
		if (location.hash === '#check') void tick().then(() => checkFold?.show());
		// "Write again" there brings the short letter that asks how it goes.
		if (location.hash === '#follow-up')
			void tick().then(() => {
				composer?.write('followUp');
				void messageFold?.show();
			});
		// "We have an answer" there: the card asks which.
		if (location.hash === '#answer' && status === 'applied')
			void tick().then(() => {
				askAnswer();
				nowCard?.scrollIntoView({ block: 'nearest' });
			});
	});
	// "Rate it" on the viewing page leads here (#rating), whatever the status.
	onMount(() => {
		if (location.hash !== '#rating') return;
		seenIt = true;
		void tick().then(() =>
			visitRow && !ratingNow ? visitRow.show() : nowCard?.scrollIntoView({ block: 'start' })
		);
	});
	// A notice about a note leads to it (#note-<id>, spec 7.4): the notes open,
	// the new ones are marked, and the page goes to the first of them.
	let linked = $state<string | null>(null);
	let toShow = $state<string | null>(null);
	let newNotes = $derived(newNotesFrom(notes, linked, data.userId));
	// After the navigation's own scroll to the top, which would undo this one.
	afterNavigate(() => {
		if (location.hash !== '#share') return;
		moreOpen = true;
		void tick().then(() => share?.show());
	});
	afterNavigate(() => {
		linked = toShow = linkedNote(location.hash);
		if (linked || location.hash === '#notes') void tick().then(() => notesFold?.show());
	});
	$effect(() => {
		const id = toShow;
		if (!id || !notes.some((note) => note.id === id)) return;
		toShow = null;
		void tick().then(async () => {
			await notesFold?.show(`#note-${id}`);
			document.getElementById(`note-${id}`)?.scrollIntoView({ block: 'center' });
		});
	});
	/** Straight after the viewing, rating it is the next step. */
	let ratingNow = $derived(status === 'viewing_booked' && data.viewingPassed);
	/** På gång then asks "go ahead or say no", so that question stands above the rating. */
	let decideFirst = $derived(
		ratingNow &&
			!!current.status?.viewing_at &&
			decisionIsDue(current.status.viewing_at, new Date())
	);
	/** Booked and not been to yet: the scale waits. */
	let tooEarly = $derived(
		status === 'viewing_booked' && !data.viewingPassed && !seenIt && !anythingSaid(ratings)
	);
	/** The viewing's row: from a booked viewing on, or once there is something from one. */
	let visitShown = $derived(
		ratingPlace === 'card' || seenIt || data.viewingFindings.length + viewingPhotos.length > 0
	);
	let visitAnswer = $derived(
		[
			status === 'viewing_booked' &&
				!data.viewingPassed &&
				(current.status?.viewing_at
					? formatShortDateTime(current.status.viewing_at, timeZone)
					: m.row_visit_no_time()),
			findingsText(data.viewingFindings, viewingPhotos.length) ||
				(status === 'viewing_booked' && !data.viewingPassed && m.row_visit_nothing()),
			!ratingNow && anythingSaid(ratings) && ratingAnswer
		]
			.filter(Boolean)
			.join(' · ') || ratingAnswer
	);
	let otherMember = $derived(
		Object.entries(data.members).find(([id]) => id !== data.userId)?.[1] ?? null
	);
	// Asking each other (spec 7.3): what there is to ask now, and where the two stand.
	let otherId = $derived(Object.keys(data.members).find((id) => id !== data.userId) ?? null);
	let askStage = $derived(
		otherId === null || current.hidden
			? null
			: opinionStage(current.history, Boolean(ratings.mine || ratings.other), new Date())
	);
	let standing = $derived(
		askStage &&
			standingAt(
				opinionChanges.over(data.listing.id, data.opinions),
				askStage,
				data.userId,
				new Date()
			)
	);
	let standingLine = $derived(
		askStage && standing
			? standingText(standing, askStage, {
					me: data.userId,
					name: otherMember ?? m.member_unknown(),
					savedBy: current.history.find((change) => change.status === 'saved')?.changed_by ?? null
				})
			: ''
	);
	/** While a question is open, to either of them, its own section has the next step. */
	let canAsk = $derived(standing !== null && !standing.asked && !standing.waiting);
	const askSubmit: SubmitFunction = (input) => {
		const stage = askStage;
		const other = otherId;
		if (sameTap() || !stage || !other) return input.cancel();
		questionSaid = '';
		const answer = opinionChanges.submit({
			key: listing.id,
			change: () => askOther(listing.id, other, data.userId, stage),
			failed: failedText(),
			retry: true
		})(input);
		// The button went with the question, which stands above: shown, with its way back.
		void tick().then(() => {
			const question = document.getElementById('question');
			question?.scrollIntoView({ block: 'nearest' });
			if (!document.activeElement || document.activeElement === document.body)
				question?.querySelector('button')?.focus({ preventScroll: true });
		});
		return answer;
	};
	let questionSaid = $state('');
	function questionTakenBack(done: boolean) {
		questionSaid = done ? m.opinion_taken_back() : '';
		if (!done) return;
		void refocus(
			() =>
				[...document.querySelectorAll<HTMLElement>('.ask-other')].find((button) =>
					button.checkVisibility()
				) ?? document.querySelector<HTMLElement>('[aria-controls="tag-more"]')
		);
	}
	// A notice or a step on På gång leads to the question (#question).
	afterNavigate(() => {
		if (location.hash !== '#question') return;
		void tick().then(() => {
			const question = document.getElementById('question');
			question?.scrollIntoView({ block: 'center' });
			question?.querySelector('h2')?.focus({ preventScroll: true });
		});
	});
	let ratingError = $derived(form && 'ratingError' in form ? (form.ratingError ?? null) : null);
	$effect(() => {
		if (ratingError) folds.visit = true;
	});
	let ratingSaved = $derived(Boolean(form && 'ratingSaved' in form && form.ratingSaved));

	// Each row's answer: what decides, in a line or two, and what needs a look below it in red.
	// What the rows offer until the household has added it (spec 7.2).
	let offers = $derived(
		rowOffers({
			status,
			removed: listing.removed_at !== null,
			hasPlan: listing.floorPlans.length > 0,
			hasFurniture: data.hasFurniture,
			hasPosition: listing.lat !== null,
			travelOn: data.travelOn,
			hasOwnPlace: data.travelNow.some(({ place }) => !place.is_default),
			moveInOn: data.moveInOn,
			today: todayIn(timeZone)
		})
	);
	/** How many drawings there are, or what they say about the furniture: the row's answer. */
	let planAnswer = $derived(
		data.furnitureRoom && 'left' in data.furnitureRoom
			? roomText(data.furnitureRoom.left)
			: drawings.length === 1
				? m.floor_plan_answer_one()
				: m.floor_plan_answer_many({ n: drawings.length })
	);
	let homeAnswer = $derived.by(() => {
		const toAsk =
			askCount === 0
				? null
				: askCount === 1
					? m.row_home_question()
					: m.row_home_questions({ count: askCount });
		// What there is to ask decides before an application, so it stays beside the offer.
		if (offers.furniture) return [toAsk, m.row_home_offer()].filter(Boolean).join('. ');
		// One fact makes room for what there is to ask.
		const facts = [tellingFacts(told, toAsk ? 1 : 2), toAsk].filter(Boolean).join(' · ');
		return [
			data.furnitureRoom && 'left' in data.furnitureRoom
				? roomText(data.furnitureRoom.left)
				: drawings.length > 0 && m.row_home_plan(),
			facts || m.facts_none()
		]
			.filter(Boolean)
			.join('. ');
	});
	/** The longest trip, which decides; without any, where it is. */
	let placeAnswer = $derived(
		listing.lat === null
			? m.listing_no_position()
			: offers.travel
				? [
						result.distanceKm === null ? listing.area : distanceText(result.distanceKm),
						m.us_places_none()
					]
						.filter(Boolean)
						.join('. ')
				: (travelRows.length > 0 && commuteText(commute, data.preferences.commute_mode, 1)) ||
					[listing.area, result.distanceKm === null ? null : distanceText(result.distanceKm)]
						.filter(Boolean)
						.join(' · ')
	);
	/** Moving in and the income are answers of their own, inside the row. */
	let moneyAnswer = $derived(
		cost
			? [
					cost.incomplete
						? m.row_cost_at_least({ total: formatNumber(cost.total) })
						: m.row_cost({ total: formatNumber(cost.total) }),
					// Far above is said in red under the answer.
					compared?.state === 'compared' &&
						compared.verdict === 'above' &&
						!compared.farApart &&
						m.rent_compare_tag_above({ percent: formatNumber(compared.difference) })
				]
					.filter(Boolean)
					.join(' · ')
			: m.cost_no_rent()
	);
	/** The check's count, once it is close to being used: on a saved home it reads as work left undone. */
	let checkCounts = $derived(
		status === 'offered' || status === 'signed' || (signingTicks ?? []).some((tick) => tick.done)
	);
	let trustAnswer = $derived(
		[
			lettingTag(letting, listing.contract_type),
			!warned &&
				(unchecked.length > 0
					? m.warning_answer_alone({ signs: signNames(unchecked) }).replace(/\.$/, '')
					: looked
						? m.row_trust_none()
						: m.signing_answer_unread()),
			checkShown &&
				signingTicks &&
				checkCounts &&
				(signed.size === counted.length || status === 'signed'
					? signingCount
					: m.row_trust_check({ done: signed.size, total: counted.length }))
		]
			.filter(Boolean)
			.join(' · ')
	);
	/** The way there, on the card about the viewing. */
	let mapUrl = $derived(externalMapUrl(listing));
	/** One change of status, with who made it and when. */
	const historyEntry = (change: (typeof current.history)[number]) =>
		m.status_history_entry({
			status: statusText(change.status, byQueue),
			who: memberName(change.changed_by),
			date: formatDateTime(change.changed_at, timeZone)
		});
	/** When the application went off, and by whom. */
	let sent = $derived(current.history.find((change) => change.status === 'applied') ?? null);
	let applicationAnswer = $derived(
		[
			sent
				? byQueue
					? m.row_application_registered({ date: shortDate(sent.changed_at) })
					: m.row_application_sent({ date: shortDate(sent.changed_at) })
				: applying
					? byQueue
						? m.row_application_not_registered()
						: m.row_application_new()
					: m.row_application_letter(),
			papersCount,
			// How many there are: what a note says may have nothing to do with the application.
			notes.length > 0 && m.row_application_notes({ count: notes.length })
		]
			.filter(Boolean)
			.join(' · ')
	);
	/** A busy road or a railway close by, once the map data is there. */
	let noise = $state<string | null>(null);
	$effect(() => {
		let left = false;
		noise = null;
		void Promise.resolve(data.surroundings).then(
			(area) => {
				if (!left) noise = noiseAlert(area);
			},
			() => {}
		);
		return () => (left = true);
	});
	/** The rows in the order of the stage the home is in when the page opens: nothing moves
	    while a member is on it. */
	let rowOrder = $derived.by(() => {
		void listingId;
		return untrack(() => pageRows(status, { viewingPassed: data.viewingPassed, warned }));
	});
	const kept = keptOpen();
	/** The answer came from the "Now" card, which then asks, and says how it went, itself. */
	let fromCard = $state(false);
	/** The answer on the card that could not be saved, to try again. */
	let cardFailed = $state<{ id: string; picked: ListingStatusName } | null>(null);
	let cardFailure = $derived(cardFailed?.id === listing.id ? cardFailed.picked : null);
	let confirmsHere = $derived(confirming && fromCard);
	/** An answer given on the "Now" card, saved like a pick in the steps: a rule is said first. */
	async function answerWith(picked: ListingStatusName) {
		fromCard = true;
		cardFailed = null;
		selectedStatus = picked;
		await tick();
		if (!confirming) return saveAnswer();
		nowCard?.querySelector<HTMLElement>('.confirm-actions button')?.focus();
	}
	async function tryAgain() {
		if (!cardFailure) return;
		selectedStatus = cardFailure;
		cardFailed = null;
		fromCard = true;
		await tick();
		await saveAnswer();
	}
	async function saveAnswer() {
		const picked = selectedStatus;
		statusSave.save();
		await goOnFrom(() => status === picked);
	}
	/** The button goes with the question it answered: the keyboard goes on to what came instead. */
	async function goOnFrom(shown: () => boolean) {
		for (let n = 0; n < 20 && !(shown() && document.activeElement === document.body); n++)
			await new Promise(requestAnimationFrame);
		// The card of the new stage, not the one on its way out.
		await tick();
		if (document.activeElement !== document.body) return;
		const next = nowCard?.querySelector('h2') ?? moving;
		if (!next) return;
		next.focus({ preventScroll: true });
		// Clear of the slip with the undo, which hangs at the top of a phone.
		const { top, bottom } = next.getBoundingClientRect();
		if (top < 140 || bottom > window.innerHeight - 90) next.scrollIntoView({ block: 'start' });
	}
	/** The question is put away: the keyboard is back where it was asked. */
	async function cancelAnswer() {
		selectedStatus = status;
		const here = fromCard;
		fromCard = false;
		await tick();
		if (here) nowCard?.querySelector<HTMLElement>('.now-actions button')?.focus();
		else focusStatus();
	}
	let moving = $state<HTMLElement>();

	function memberName(id: string | null): string {
		return (id && data.members[id]) || m.member_unknown();
	}

	function latestOf(list: typeof notes) {
		return list.reduce<(typeof notes)[number] | null>(
			(latest, note) => (latest && latest.created_at >= note.created_at ? latest : note),
			null
		);
	}

	/** The latest note, with who wrote it. */
	let latestNote = $derived(latestOf(notes));
	// A note that was not saved is said where it is written.
	$effect(() => {
		if (form?.noteError || form?.noteDeleteError) folds.notes = folds.application = true;
	});

	let noteField = $state<HTMLTextAreaElement>();

	/** The note joins the list and the field empties at once; a note that is not saved goes back there. */
	const addNoteSubmit: SubmitFunction = (input) => {
		const body = parseNoteForm(input.formData);
		const field = noteField;
		if (!body || !field) return;
		const note = addNote(body, data.userId);
		const id = listing.id;
		const elsewhere = failedText();
		const here = () => field.isConnected && listing.id === id;
		return noteChanges.submit({
			// Its own id too: a note written right after does not take its place.
			key: [listing.id, note.id],
			change: () => (list) => note.apply(list),
			onstart: () => {
				field.value = '';
				noteDrafts.delete(draftKey);
			},
			onsaved: (saved) => (note.savedId = (saved?.noteId as string | undefined) ?? null),
			onfailed: () => {
				if (!here()) return;
				field.value = [body, field.value].filter(Boolean).join('\n\n');
				noteDrafts.set(draftKey, field.value);
			},
			failed: () => (here() ? m.note_save_failed() : elsewhere())
		})(input);
	};

	// What is written in the field stays while the member looks at another page.
	let draftKey = $derived(`${data.userId}/${data.listing.id}`);
	$effect(() => {
		const key = draftKey;
		if (noteField) noteField.value = noteDrafts.get(key) ?? '';
	});

	/** Gone at once, and sent when the time for undo has passed. */
	const deleteNoteSubmit =
		(id: string): SubmitFunction =>
		(input) => {
			input.cancel();
			const at = notes.findIndex((note) => note.id === id);
			const next = notes[at + 1] ?? notes[at - 1];
			notice = null;
			noteRemovals.remove({
				noteId: id,
				listingId: listing.id,
				action: input.action.href,
				body: input.formData
			});
			// The pressed button went with its note.
			void refocus(() => (next && document.getElementById(`note-${next.id}`)) || noteField);
		};

	function undoRemoval() {
		const id = noteRemovals.undo();
		if (id) void tick().then(() => document.getElementById(`note-${id}`)?.focus());
	}
</script>

<svelte:window onpagehide={() => noteRemovals.send()} />
<svelte:document onvisibilitychange={() => (pageShown = !document.hidden)} />

<svelte:head>
	<title>{listingName(listing)} · {m.app_name()}</title>
</svelte:head>

{#snippet questions(flags?: ShownSummary['flags'])}
	{@const list = askList(flags)}
	<Questions
		flags={list.flags}
		own={list.own}
		{listingLang}
		bind:open={folds.questions}
		onask={ended || status === 'signed' ? null : askLandlord}
	/>
{/snippet}

{#snippet wayBack(here: Destination)}
	{#if cameFrom?.to === here}
		<!-- Back to the letter is sideways: it may stand above or below the warnings. -->
		{@const toLetter = here === 'warnings' && !cameFrom.check}
		<p class="way-back">
			<button type="button" class="link" onclick={goBack}>
				<svg viewBox="0 0 12 12" aria-hidden="true">
					<path d={toLetter ? 'M11 6H1.5M5.5 2l-4 4 4 4' : 'M6 11V1.5M2 5.5l4-4 4 4'} />
				</svg>
				{cameFrom.check
					? m.signing_back()
					: toLetter
						? m.warning_back_to_letter()
						: m.listing_back_to_home()}
			</button>
		</p>
	{/if}
{/snippet}

<!-- The mark of a link that leaves the app. -->
{#snippet leaves()}
	<svg class="leaves" viewBox="0 0 12 12" aria-hidden="true">
		<path d="M5 2.5H2.5v7h7V7M7 2h3v3M10 2 5.5 6.5" />
	</svg>
{/snippet}

{#snippet warnings()}
	<Fold
		id="warnings"
		class={warned ? 'whole alarmed' : 'whole'}
		title={m.warning_title()}
		answer={warningsAnswer}
		bind:open={folds.warnings}
		bind:this={warningsFold}
	>
		{@render wayBack('warnings')}
		{#key listing.id}
			<Warnings
				listingId={listing.id}
				userId={data.userId}
				{signs}
				rows={scamRows}
				{memberName}
				{listingLang}
				{timeZone}
				checked={data.warnings.checked}
				{looked}
				reading={readingSigns}
				oncompare={toFold(compareFold)}
				onask={ended || status === 'signed' ? null : askLandlord}
				onhide={current.hidden ? null : hideSubmit(true)}
			/>
		{/key}
	</Fold>
{/snippet}

{#snippet letter()}
	<Fold
		title={m.message_title()}
		answer={byQueue && interest ? m.queue_message_answer() : m.message_answer()}
		bind:open={messageOpen}
		bind:this={messageFold}
	>
		{@render wayBack('letter')}
		{#if warned}
			<!-- Read before writing: a landlord who is not one asks for money early (spec 7.9). -->
			<p class="warning">
				{openWarnings.length > 0
					? m.warning_message_named({
							sign: signLabel[openWarnings[0].kind]().toLocaleLowerCase()
						})
					: m.warning_message()}
				<a href="#warnings" onclick={toWarnings}>{m.warning_message_link()}</a>
			</p>
		{/if}
		{#if !warned && listing.sources.some((source) => Object.hasOwn(OPEN_FORMS, source.source))}
			<!-- The landlord's own form can be filled in by the iPhone shortcut (spec 7.20). -->
			<p class="small">
				{m.autofill_listing()}
				<a href={resolve('/(app)/finances/autofill')}>{m.finances_forms_link()}</a>
			</p>
		{/if}
		{#if beforeLine && !byQueue}
			<!-- The main button goes straight here, past the list above (spec 7.2). -->
			<p class="small papers-left">
				{beforeLine.title}:
				<a class="tap" href="#application" onclick={toFold(beforeFold)}>{beforeLine.text}</a>
			</p>
		{/if}
		{#key listing.id}
			<MessageComposer
				bind:this={composer}
				{timeZone}
				asksAfterwards={!byQueue}
				nextAsk={asksAgain && asksAgainText(asksAgain)}
				{otherWrote}
				bind:outSince={letterOut}
				listingId={listing.id}
				onresume={() => (messageOpen = folds.application = true)}
				context={{
					listing,
					names: data.memberNames,
					targetMoveIn: data.preferences.target_move_in
				}}
				templates={data.templates}
				links={data.links}
				draft={data.draft}
				status={current.status?.status ?? null}
				{warned}
				sources={listing.sources}
				remembered={{
					templateId: data.preferences.message_template_id,
					language: data.preferences.message_language
				}}
				userId={data.userId}
				name={listingName(listing)}
				onstatus={() => (notice = null)}
			/>
		{/key}
	</Fold>
{/snippet}

{#snippet reply()}
	{#if data.replyAvailable && status !== 'new' && !(signedFirst && status === 'signed')}
		<!-- Starts open while the household waits for an answer, or has a reply half done. -->
		<Fold
			class="reply-part"
			title={m.reply_title()}
			answer={m.reply_answer()}
			bind:open={replyOpen}
			bind:this={replyFold}
		>
			{@render wayBack('reply')}
			{#key listing.id}
				<ReplyReader
					listingId={listing.id}
					userId={data.userId}
					name={listingName(listing)}
					current={current.status}
					{timeZone}
					viewing={storedViewing}
					members={data.members}
					onsave={() => (notice = null)}
					onresume={() => (replyOpen = folds.application = true)}
					onstatus={changeStatus}
				/>
			{/key}
		</Fold>
	{/if}
{/snippet}

{#snippet check()}
	{#if checkShown}
		<Fold
			title={m.signing_title()}
			answer={signingAnswer}
			bind:open={signingOpen}
			bind:this={checkFold}
		>
			{#if signingTicks}
				{#key listing.id}
					<SigningCheck
						listingId={listing.id}
						contract={listing.contract_type}
						{steps}
						{counted}
						answer={signingAnswer}
						done={signed}
						ticks={signingTicks}
						openSigns={unchecked.length}
						flagged={flag !== undefined}
						{looked}
						dismissed={signsDismissed}
						onsigns={fromCheck('warnings', warningsFold)}
						viewingUsed={data.viewingUsed}
						description={listing.description}
						{listingLang}
						onask={ended || status === 'signed'
							? null
							: (questions: Question[]) => askLandlord(questions, true)}
						inLetter={(question: Question) => composer?.holds(question) ?? false}
						{rentLine}
						oncompare={compared ? fromCheck('compare', compareFold) : undefined}
						onconsent={listing.contract_type === 'first_hand' ? undefined : toRule('consent', true)}
						onrules={listing.contract_type === 'first_hand' ? undefined : toRule('rent', true)}
						userId={data.userId}
						members={data.members}
						{timeZone}
					/>
				{/key}
			{:else}
				<p class="warning small" role="status">{m.signing_failed()}</p>
				<button type="button" class="secondary" onclick={() => void reloadPage()}>
					{m.autosave_retry()}
				</button>
			{/if}
		</Fold>
	{/if}
{/snippet}

{#snippet noted()}
	<Fold
		title={m.notes_title()}
		count={notes.length}
		answer={latestNote
			? `${memberName(latestNote.author_id)}: ${latestNote.body}`
			: m.notes_empty()}
		bind:open={folds.notes}
		bind:this={notesFold}
	>
		{#if notes.length === 0}
			<p class="muted small">{m.notes_empty()}</p>
		{:else}
			<ul class="notes">
				{#each notes as note (note.id)}
					<li id="note-{note.id}" tabindex="-1" data-new={newNotes.has(note.id) || undefined}>
						{#if newNotes.has(note.id)}
							<span class="stamp new">{m.notifications_unread()}</span>
						{/if}
						<p class="note-body">{note.body}</p>
						<div class="muted small note-meta">
							{m.notes_by({
								who: memberName(note.author_id),
								date: formatDateTime(note.created_at, timeZone)
							})}
							{#if note.author_id === data.userId && !isUnsaved(note)}
								<form
									method="POST"
									action="?/deleteNote"
									use:enhance={deleteNoteSubmit(note.id)}
									class="inline"
								>
									<input type="hidden" name="id" value={note.id} />
									<button type="submit" class="link tap">{m.notes_delete()}</button>
								</form>
							{/if}
						</div>
					</li>
				{/each}
			</ul>
		{/if}
		{#if form?.noteDeleteError}<p class="error" role="alert">{m.error_generic()}</p>{/if}
		<form method="POST" action="?/note" use:enhance={addNoteSubmit} class="note-form">
			<label>
				{m.notes_new()}
				<textarea
					name="body"
					rows="2"
					maxlength="5000"
					required
					bind:this={noteField}
					aria-describedby={otherMember ? 'notes-told' : undefined}
					oninput={(event) => noteDrafts.set(draftKey, event.currentTarget.value)}></textarea>
			</label>
			{#if otherMember}
				<p id="notes-told" class="muted small">{m.notes_told({ name: otherMember })}</p>
			{/if}
			<div class="note-actions">
				<button type="submit" class="secondary">{m.notes_add()}</button>
				{#if visiting}
					<button type="button" class="link" onclick={tellHow}>{m.impression_link()}</button>
				{/if}
			</div>
			{#if form?.noteError}
				<p class="error" role="alert">
					{form.noteError === 'invalid' ? m.notes_invalid() : m.error_generic()}
				</p>
			{/if}
		</form>
	</Fold>
{/snippet}

{#snippet endings()}
	<div class="endings">
		{#each STATUS_ENDINGS as ending (ending)}
			<label class="step">
				<input
					type="radio"
					name="status"
					value={ending}
					bind:group={selectedStatus}
					data-autosave={asksFirst(ending) ? 'off' : undefined}
				/>
				<span>{statusText(ending, byQueue)}</span>
			</label>
		{/each}
	</div>
{/snippet}

{#snippet strip()}
	{#if pictures.length > 0}
		<div class="gallery" {@attach inStrips}>
			{#each pictures as image, i (i)}
				{@const drawing = i >= listing.images.length}
				<button
					type="button"
					class={['photo', { drawing }]}
					aria-label={drawing
						? openDrawingLabel(i - listing.images.length)
						: i === 0
							? `${listing.images.length} ${photosWord}. ${m.listing_photo_open({ n: 1, total: listing.images.length })}`
							: m.listing_photo_open({ n: i + 1, total: listing.images.length })}
					onclick={() => openPhotos(i)}
					onfocus={wholePhoto}
				>
					{#if drawing && drawn[image]?.missing}
						<span class="drawing-missing">{m.floor_plan_failed()}</span>
					{:else}
						<ListingPhoto
							src={image}
							first={i === 0}
							onshown={(photo: HTMLImageElement) => drawing && drawingShown(image, photo)}
							onfailed={() => drawing && (drawn[image] = { missing: 'failed' })}
						/>
					{/if}
					{#if drawing}
						<!-- Under the drawing, which it would hide a room of. -->
						<span class="photo-count" aria-hidden="true">
							{drawingTitle(i - listing.images.length)}
						</span>
					{:else if i === 0}
						<!-- A paper tag: how many photos, that there is a floor plan, and that they open. -->
						<span class="photo-count" aria-hidden="true">
							<span class="photo-count-n">{listing.images.length}</span>
							<span>{photosWord}</span>
							<svg viewBox="0 0 12 12">
								<path d="M7 1.5h3.5V5M5 10.5H1.5V7M10.5 1.5 7 5M1.5 10.5 5 7" />
							</svg>
						</span>
					{/if}
				</button>
			{/each}
		</div>
	{:else}
		<p class="no-photos">
			<span>{m.listing_no_photos()}</span>
		</p>
	{/if}
{/snippet}

{#snippet addFurniture()}
	<p>{m.room_no_furniture()}</p>
	<p>
		<!-- eslint-disable svelte/no-navigation-without-resolve -- resolved, with a query -->
		<a class="button secondary" href="{resolve('/(app)/us/furniture')}?home={listing.id}">
			{m.furniture_go()}
		</a>
		<!-- eslint-enable svelte/no-navigation-without-resolve -->
	</p>
{/snippet}

{#snippet homeParts()}
	<!-- What the row offered, first: it is why the row was opened. -->
	{#if offers.furniture}<div class="part">{@render addFurniture()}</div>{/if}
	{#if applicationFirst}<div class="part row-strip">{@render strip()}</div>{/if}
	{#await data.summary}
		{#if listing.description && applicationFirst}
			<div class="part muted small" role="status">
				<AiWorking text={m.summary_loading()} lines={2} />
			</div>
		{/if}
	{:then summary}
		{#if summary && applicationFirst}<SummaryNote {summary} />{/if}
		{@render questions(summary?.flags)}
	{:catch}
		<!-- Without a summary the listing's own text leads. -->
		{@render questions()}
	{/await}
	{#if listing.floorPlans.length > 0}
		<Fold title={m.floor_plan_title()} answer={planAnswer} bind:open={folds.plan}>
			<!-- Spec 7.21: an estimate, or why there is none. First, as it is what the row's
					     answer began to say. -->
			{#if data.furnitureRoom}
				{@const room = data.furnitureRoom}
				<p class="room-estimate">
					{#if 'left' in room}
						{#if room.left.length > 0}
							{m.room_left_named({ names: joinList(room.left) })}
						{:else}
							{m.room_all_placed()}
						{/if}
						<span class="muted">{m.room_estimate_note()}</span>
					{:else}
						{noRoomAnswer[room.reason]()}
					{/if}
				</p>
			{:else if data.furnitureFailed}
				<p>{m.room_failed()}</p>
			{:else if !data.hasFurniture && !offers.furniture}
				{@render addFurniture()}
			{/if}
			{#each drawings as drawing, i (drawing)}
				{@const known = drawn[drawing]}
				<div class="plan-box">
					{#if known?.missing}
						<div class="plan-missing">
							<p role="status">
								{known.missing === 'trying' ? m.floor_plan_loading() : m.floor_plan_failed()}
							</p>
							<button
								type="button"
								class="secondary"
								onclick={(event) => retryDrawing(drawing, event.currentTarget)}
							>
								{m.error_retry()}
							</button>
						</div>
					{:else}
						<button
							type="button"
							class="plan"
							style:--ratio={known?.ratio}
							style:--natural={known?.width && `${known.width}px`}
							aria-label={openDrawingLabel(i)}
							onclick={(event) => openPhotoFrom(event, listing.images.length + i)}
						>
							<ListingPhoto
								src={drawing}
								onshown={(photo: HTMLImageElement) => drawingShown(drawing, photo)}
								onfailed={() => (drawn[drawing] = { missing: 'failed' })}
							/>
						</button>
					{/if}
				</div>
			{/each}
			{#if listing.floorPlans.some((plan) => plan.kind === 'pdf')}
				<ul class="plan-links">
					{#each listing.floorPlans as plan, i (plan.url)}
						{#if plan.kind === 'pdf'}
							<li>
								<a href={plan.url} target="_blank" rel="external noreferrer">
									{openFileLabel(i)}
								</a>
							</li>
						{/if}
					{/each}
				</ul>
			{/if}
			<p>
				<a
					class="button secondary"
					href={resolve('/(app)/listings/[id]/furniture', { id: listing.id })}
				>
					{data.hasFurniture ? m.fit_title() : m.plan_open_drawing()}
				</a>
			</p>
			<p class="muted small">{m.floor_plan_note()}</p>
			<div class="plan-letters">
				<h4>{m.floor_plan_letters_title()}</h4>
				<dl>
					{#each PLAN_LETTERS as { letters, meaning } (letters)}
						<div>
							<dt>{letters}</dt>
							<dd>{meaning()}</dd>
						</div>
					{/each}
				</dl>
				<p class="muted small">{m.floor_plan_letters_note()}</p>
			</div>
		</Fold>
	{/if}
	<Fold
		title={m.listing_facts_title()}
		answer={factsText(told)}
		bind:open={folds.facts}
		bind:this={factsFold}
	>
		<dl class="facts">
			{#each facts as { label, value } (label)}
				{#if value !== null}
					<div>
						<dt class="box-label">{label}</dt>
						<dd>{value}</dd>
					</div>
				{/if}
			{/each}
		</dl>
		{#if notSaid.length > 0}
			<p class="muted small not-said">
				{m.facts_not_said({ facts: notSaid.join(', ').toLowerCase() })}
			</p>
		{/if}
		{#if listing.created_by}
			<p class="edit-link">
				<a class="tap" href={resolve('/(app)/listings/[id]/edit', { id: listing.id })}>
					{m.listing_edit_title()}
				</a>
			</p>
		{/if}
		{#if data.changes.length > 0}
			<h4 id="changes" class="box-label changes-title" tabindex="-1" bind:this={changesTitle}>
				{m.listing_changes_title()}
			</h4>
			<div class="changes-list">
				<ul class="changes">
					{#each data.changes as change (change.id)}
						<li>
							<span class="muted">{shortDate(change.changed_at)}</span>
							<span>{changeText(change, getLocale(), timeZone)}</span>
						</li>
					{/each}
				</ul>
			</div>
		{/if}
	</Fold>
	{#if listing.description && shortText}
		<div class="part">
			<h3>{m.listing_description_title()}</h3>
			<p class="description" lang={listingLang}>{listing.description}</p>
		</div>
	{:else if listing.description}
		<Fold
			title={m.listing_description_title()}
			answer={descriptionAnswer(listing.description, getLocale())}
			bind:open={folds.text}
		>
			<p class="description" lang={listingLang}>{listing.description}</p>
		</Fold>
	{/if}
{/snippet}

{#snippet placeParts()}
	{#if offers.travel}
		<div class="part">
			<!-- eslint-disable svelte/no-navigation-without-resolve -- resolved, with a query -->
			<a class="button secondary" href="{resolve('/(app)/search/places')}?home={listing.id}">
				{m.us_places_none()}
			</a>
			<!-- eslint-enable svelte/no-navigation-without-resolve -->
		</div>
	{/if}
	{#if listing.lat === null || listing.lng === null}
		<div class="part">
			{#if listing.position_rejected_at}
				<p class="muted small position-removed">
					{restoring === data.listing.id
						? m.listing_position_restoring()
						: data.memberNames.length > 1
							? m.listing_position_removed_both()
							: m.listing_position_removed()}
				</p>
				<form method="POST" action="?/position" use:enhance={positionSubmit(false)}>
					<button
						class="link position-action"
						aria-disabled={restoring === data.listing.id}
						{@attach takesFocus('restore')}
					>
						{m.listing_position_restore()}
					</button>
				</form>
			{:else}
				<p class="muted small">{m.listing_no_position()}</p>
			{/if}
			<OutsideMaps home={listing} />
		</div>
	{:else}
		<Fold
			title={m.listing_map_title()}
			answer={[
				listing.area,
				result.distanceKm === null ? null : distanceText(result.distanceKm),
				listing.position_looked_up ? m.listing_position_short() : null
			]
				.filter(Boolean)
				.join(' · ')}
			bind:open={folds.map}
		>
			<div class="place-map">
				{#if mapWanted}
					{#await import('#lib/map/ListingMap.svelte')}
						<p class="muted" role="status">{m.map_loading()}</p>
					{:then { default: ListingMap }}
						<ListingMap
							pins={pin}
							areas={data.areas}
							radiusKm={Number(data.preferences.radius_km)}
							selectedId={listing.id}
							hoverId=""
							fitKey={listing.id}
							coverBottom={0}
							bind:this={placeMap}
							places={placePoints}
							{placeNotes}
							nearKm={NEAR_HOME_KM}
							onplaces={(ids: string[]) => {
								placesInView = ids;
								mapSeen = true;
							}}
							label={mapLabel}
							cooperative
							failedText={m.listing_map_failed()}
							onselect={() => {}}
							onhover={() => {}}
						/>
					{:catch}
						<p class="warning" role="status">{m.listing_map_failed()}</p>
					{/await}
				{/if}
			</div>
			{#if placesOutside.length > 0}
				<p class="places-outside">
					<button
						type="button"
						class="link"
						onclick={() => placeMap?.showPlaces(placesOutside.map((place) => place.properties.id))}
					>
						{placesOutside.length <= 2
							? m.map_outside_one({
									name: placesOutside.map((place) => place.properties.label).join(', ')
								})
							: m.map_outside({ count: placesOutside.length })}
					</button>
				</p>
			{/if}
			{#if listing.position_looked_up}
				<p class="muted small position-note">{m.listing_position_from_address()}</p>
				<OutsideMaps home={listing} />
				<form method="POST" action="?/position" use:enhance={positionSubmit(true)}>
					<input type="hidden" name="rejected" value="1" />
					<button class="link position-action" {@attach takesFocus('remove')}>
						{m.listing_position_wrong()}
					</button>
				</form>
				<p class="muted small position-credit">
					© openrouteservice.org (HeiGIT).
					<a
						href="https://www.openstreetmap.org/copyright"
						target="_blank"
						rel="noopener noreferrer"
					>
						{m.listing_position_data()}
					</a>
				</p>
			{:else}
				<OutsideMaps home={listing} />
			{/if}
		</Fold>
		<Fold
			id="travel"
			title={m.travel_title()}
			answer={travelAnswer}
			bind:open={folds.travel}
			bind:this={travelFold}
		>
			{#await data.travel}
				<p class="muted small" role="status">{m.travel_loading()}</p>
			{:then travel}
				<TravelTimes {travel} commute={data.preferences} offered={offers.travel} />
			{:catch}
				<p class="warning small" role="status">{m.error_generic()}</p>
			{/await}
		</Fold>
		{#snippet around()}
			{#await data.surroundings}
				{m.area_loading()}
			{:then area}
				{areaAnswer(area, noise !== null)}
			{:catch}
				{areaAnswer(null)}
			{/await}
		{/snippet}
		<Fold title={m.area_title()} answer={around} bind:open={folds.area}>
			<div class="area">
				<AboutArea
					lat={listing.lat}
					lng={listing.lng}
					saved={listing.facing}
					detected={data.facingInText}
					profile={data.surroundings}
					estimated={listing.position_looked_up}
				/>
			</div>
		</Fold>
	{/if}
{/snippet}

{#snippet moneyParts()}
	<Fold
		id="money"
		title={m.cost_title()}
		answer={cost ? costAnswer(cost, (item) => costLabel[item](), getLocale()) : m.cost_no_rent()}
		bind:open={folds.cost}
		bind:this={costFold}
	>
		<div class="amounts">
			{#if cost}
				<table class="cost-table">
					<tbody>
						<tr>
							<th scope="row">{m.listing_field_rent()}</th>
							<td>{formatRent(cost.rent)}</td>
						</tr>
						{#each cost.lines as line (line.item)}
							<tr>
								<th scope="row">
									{costLabel[line.item]()}
									<span class="muted small">· {costBasis(line)}</span>
								</th>
								<td>{costAmount(line)}</td>
							</tr>
						{/each}
					</tbody>
					<tfoot>
						<tr>
							<th scope="row">{cost.incomplete ? m.cost_total_at_least() : m.cost_total()}</th>
							<td>{formatRent(cost.total)}</td>
						</tr>
					</tfoot>
				</table>
			{:else}
				<p class="muted">{m.cost_no_rent()}</p>
			{/if}
			<p class="muted small">{m.cost_explained()}</p>
			<CostAdjust
				{form}
				about={m.cost_title()}
				note={m.costs_estimates_note()}
				fields={[
					{
						name: 'cost_electricity_per_m2',
						label: m.costs_electricity(),
						unit: m.unit_sek_m2_month(),
						value: data.costs.electricityPerM2,
						hint: m.costs_electricity_hint()
					},
					{
						name: 'cost_heating_per_m2',
						label: m.costs_heating(),
						unit: m.unit_sek_m2_month(),
						value: data.costs.heatingPerM2,
						hint: m.costs_heating_hint()
					},
					{
						name: 'cost_water_month',
						label: m.costs_water(),
						unit: m.unit_sek_month(),
						value: data.costs.waterMonth
					},
					{
						name: 'cost_internet_month',
						label: m.costs_internet(),
						unit: m.unit_sek_month(),
						value: data.costs.internetMonth
					},
					{
						name: 'cost_other_month',
						label: m.costs_other(),
						unit: m.unit_sek_month(),
						value: data.costs.otherMonth,
						hint: m.costs_other_hint()
					}
				]}
			/>
		</div>
	</Fold>

	<Fold
		id="landlord"
		title={data.landlordNote ? m.landlord_asks_title() : m.landlord_income_title()}
		answer={landlordAnswer}
		bind:open={folds.landlord}
		bind:this={landlordFold}
	>
		<LandlordAsks
			note={data.landlordNote}
			{incomeText}
			income={data.incomeStanding}
			onask={() => askLandlord([incomeQuestion])}
		/>
	</Fold>

	<Fold title={m.move_in_title()} answer={moveInAnswer} bind:open={folds.moveIn}>
		<div class="amounts">
			{#if moveIn}
				<p class="muted small">{m.move_in_intro()}</p>
				<table class="cost-table">
					<tbody>
						{#each moveIn.lines as line (line.item)}
							<tr>
								<th scope="row">
									{moveInLabel[line.item]()}
									<span class="muted small">· {moveInBasis(line)}</span>
								</th>
								<td>{line.amount === 0 ? '–' : formatAmount(line.amount)}</td>
							</tr>
						{/each}
					</tbody>
					<tfoot>
						<tr>
							<th scope="row">
								{moveIn.incomplete ? m.cost_total_at_least() : m.move_in_total()}
							</th>
							<td>{formatAmount(moveIn.total)}</td>
						</tr>
					</tfoot>
				</table>
				{#if moveIn.refundable > 0}
					<p class="muted small">
						{m.move_in_refundable({ amount: formatAmount(moveIn.refundable) })}
					</p>
				{:else if moveIn.incomplete}
					<p class="muted small">{m.move_in_deposit_open()}</p>
				{/if}
			{:else}
				<p class="muted">{m.move_in_no_rent()}</p>
			{/if}
			<CostAdjust
				{form}
				about={m.move_in_title()}
				note={depositStated ? m.costs_deposit_stated() : undefined}
				fields={[
					{
						name: 'move_in_deposit_months',
						label: m.costs_deposit_months(),
						unit: m.unit_rents(),
						value: data.costs.depositMonths,
						hint: m.costs_deposit_months_hint()
					}
				]}
			/>
		</div>
	</Fold>

	{#if compared}
		<Fold
			title={m.rent_compare_title()}
			answer={comparisonAnswer}
			bind:open={folds.compare}
			bind:this={compareFold}
		>
			{@render wayBack('compare')}
			<RentComparison
				answer={compared}
				similar={data.similarHomes}
				type={listing.type}
				onrules={toRule('rent')}
			/>
		</Fold>
	{/if}
{/snippet}

{#snippet trustParts()}
	{#if warningsFirst}{@render warnings()}{/if}
	{#if offeredFirst}{@render check()}{/if}
	<Fold title={m.letting_title()} answer={lettingText[letting]()} bind:open={folds.letting}>
		<p>{lettingText[letting]()}</p>
		{#if queueLandlord && listing.closes_at}
			<p>{lastDayToRegister(listing.closes_at)}</p>
		{/if}
		{#if queueLandlord}
			{#if queueLandlord.id === 'mkb_fastighets_ab'}
				<p>{m.letting_note_mkb()}</p>
			{/if}
			<p class="muted small">
				<a href={queueLandlord.url} target="_blank" rel="external noreferrer">
					{m.letting_rules_link()}
				</a>
				· {m.letting_rules_read({ date: shortDate(queueLandlord.readAt) })}
			</p>
		{/if}
		{#if queueLine}
			<p class="queue-line small">
				{queueLine}
				<a class="tap" href={resolve('/(app)/search/queues')}>{m.queue_in_link()}</a>
			</p>
		{/if}
	</Fold>
	{#if !warningsFirst}{@render warnings()}{/if}
	<!-- An ad that names no contract may well be a second-hand one. -->
	{#if listing.contract_type !== 'first_hand'}
		{@const unknown = listing.contract_type === 'unknown'}
		<Fold
			title={m.rent_rules_title()}
			answer={unknown ? m.rent_rules_answer_unknown() : m.rent_rules_answer()}
			bind:open={folds.rules}
			bind:this={rulesFold}
		>
			<RentRules {unknown} compared={compared?.state === 'compared'} type={listing.type}>
				{#snippet back(rule)}
					{#if cameFrom?.rule === rule}{@render wayBack('rules')}{/if}
				{/snippet}
			</RentRules>
		</Fold>
	{/if}

	{#if !offeredFirst}{@render check()}{/if}
{/snippet}

{#snippet visitParts()}
	<div class="part">
		{#if visiting}
			<!-- Prepared before the viewing, used during it (spec 7.15). -->
			<p class="status-link">
				<a href={resolve('/(app)/listings/[id]/viewing', { id: listing.id })}>
					{m.viewing_link()}
				</a>
			</p>
		{/if}
		<ViewingFindings
			listingId={listing.id}
			userId={data.userId}
			items={data.viewingFindings}
			photos={viewingPhotos}
			title={listingName(listing)}
			language={listingLang}
			onunsent={() => (folds.visit = true)}
		/>
		{#if tooEarly}
			<!-- Nothing to rate yet; whoever has been there early says so. -->
			<p class="muted small">{m.rating_after_viewing()}</p>
			<button type="button" class="link seen-link" onclick={sawIt}>{m.rating_seen_link()}</button>
		{:else if !ratingNow && (ratingPlace === 'card' || seenIt)}
			{#key listing.id}
				<RatingCard
					name={listingName(listing)}
					{ratings}
					otherName={otherMember}
					error={ratingError}
					saved={ratingSaved}
					listingId={listing.id}
					userId={data.userId}
					aiAvailable={data.replyAvailable}
					bind:telling
					onresume={() => (folds.visit = true)}
				/>
			{/key}
		{/if}
	</div>
{/snippet}

{#snippet applicationParts()}
	{#if !applicationFirst}
		<!-- What comes next stands under the step that was just tapped, which stays put. -->
		<div class="part">
			{@render statusPart()}
			{@render now()}
		</div>
	{/if}
	{#if applicationFirst}
		{@render reply()}
		{@render noted()}
		{@render letter()}
	{:else}
		{#if beforeShown}
			<BeforeApplying
				papers={data.papers}
				members={data.members}
				{byQueue}
				note={data.landlordNote}
				onlandlord={toFold(landlordFold)}
				bind:open={folds.before}
				bind:this={beforeFold}
			/>
		{/if}
		{@render letter()}
		{@render reply()}
		{@render noted()}
	{/if}
	{#if status !== 'applied' && placed}<div class="part">{@render queuePlace()}</div>{/if}
	{#if current.history.length > 0}
		<Fold title={m.status_history()} answer={historyEntry(current.history[0])}>
			<ul class="history small">
				{#each current.history as change (change.id)}
					<li>
						{historyEntry(change)}
						{#if change.answer_by}
							· {m.status_history_answer({
								date: formatShortDate(change.answer_by, timeZone)
							})}
						{/if}
					</li>
				{/each}
			</ul>
		</Fold>
	{/if}
{/snippet}

{#snippet queuePlace()}
	{#if placed}
		<div class="queue-full">
			{#key placed.id}
				<QueuePlace
					changeId={placed.id.startsWith('unsaved-') ? null : placed.id}
					place={placed.queue_place_of ?? null}
					both={placed.queue_place_both ?? false}
					userId={data.userId}
					members={data.members}
					submit={queuePlaceSubmit}
				/>
			{/key}
		</div>
	{/if}
{/snippet}

{#snippet viewingDay()}
	<!-- Part of the status form, which saves it with the status. -->
	<details
		class="day"
		class:asks={!storedViewing}
		open={kept(`viewing ${listing.id}`, !storedViewing)}
	>
		<summary>{m.status_viewing_edit()}</summary>
		<label>
			{m.status_viewing_at()}
			<!-- Saved when left, not per segment: every save adds a line to the history. -->
			<input
				bind:this={viewingField}
				type="datetime-local"
				name="viewing_at"
				form="status-form"
				data-autosave="off"
				aria-describedby={storedViewing ? undefined : 'viewing-time-hint'}
				defaultValue={storedViewing}
				onblur={(event) => {
					if (event.currentTarget.value === event.currentTarget.defaultValue) return;
					fromCard = true;
					cardFailed = null;
					const first = !storedViewing;
					statusSave.save();
					if (first) void goOnFrom(() => storedViewing !== '');
				}}
			/>
		</label>
		{#if !storedViewing}
			<p class="small time-hint" id="viewing-time-hint">{m.status_viewing_hint()}</p>
			<!-- The field saves when it is left; the button is where a thumb looks for it. -->
			<button type="button" onclick={() => viewingField?.value || viewingField?.focus()}>
				{m.status_viewing_save()}
			</button>
		{/if}
	</details>
{/snippet}

{#snippet answerDay()}
	<details
		class="day"
		class:asks={!storedAnswer}
		open={kept(`answer ${listing.id}`, !storedAnswer)}
	>
		<summary>{storedAnswer ? m.status_answer_edit() : m.status_answer_add()}</summary>
		<label>
			{m.status_answer_by()}
			<!-- Saved when left, as the viewing time is. -->
			<input
				bind:this={answerField}
				type="date"
				name="answer_by"
				form="status-form"
				data-autosave="off"
				aria-describedby="answer-hint"
				min={earliestAnswerDay(storedAnswer, timeZone)}
				defaultValue={storedAnswer}
				oninput={() => (answerRefused = '')}
				onblur={(event) => {
					const field = event.currentTarget;
					// A day that has passed goes back, so it never holds up the next status.
					answerRefused = field.validity.rangeUnderflow ? field.value : '';
					if (answerRefused) field.value = field.defaultValue;
					else if (field.value !== field.defaultValue) {
						fromCard = true;
						cardFailed = null;
						statusSave.save();
					}
				}}
			/>
		</label>
		{#if answerRefused}
			<p class="error" role="alert">
				{storedAnswer
					? m.status_answer_by_refused({
							refused: formatShortDate(answerRefused, timeZone),
							kept: formatShortDate(storedAnswer, timeZone)
						})
					: m.status_answer_by_refused_none({
							refused: formatShortDate(answerRefused, timeZone)
						})}
			</p>
		{/if}
		<p class="small muted answer-hint" id="answer-hint">
			{#if data.preferences.reminder_hours_before.length === 0}
				{m.status_answer_by_off()}
				<a href={resolve('/(app)/settings')}>{m.status_answer_by_turn_on()}</a>.
			{:else}
				{m.status_answer_by_hint()}
			{/if}
			{m.status_answer_by_autosaves()}
		</p>
	</details>
{/snippet}

<!-- Asks the other member what they think of the home (spec 7.3). -->
{#snippet askButton()}
	{#if canAsk && askStage && otherMember}
		<form method="POST" action="?/ask" use:enhance={askSubmit}>
			<input type="hidden" name="stage" value={askStage} />
			<button type="submit" class="link ask-other">{m.opinion_ask({ name: otherMember })}</button>
		</form>
	{/if}
{/snippet}

<!-- Said before it is saved, where the answer was given. -->
{#snippet confirmStep()}
	<div class="confirm-step">
		{#if selectedStatus === 'signed' && openChecks}
			<p class="warning">{m.signing_left_open({ steps: openChecks })}</p>
			<button type="button" class="link to-check" onclick={() => void checkFold?.show()}>
				{m.now_check_left()}
			</button>
		{/if}
		{#if selectedStatus === 'declined' || data.offerRules.signing}
			<OfferRules
				rules={data.offerRules}
				only={selectedStatus === 'declined' ? 'refusal' : 'signing'}
				level={applicationFirst ? 3 : 4}
			/>
		{/if}
		<div class="confirm-actions">
			<button type="button" onclick={() => void saveAnswer()}>
				{selectedStatus === 'declined' ? m.offer_decline_yes() : m.offer_sign_yes()}
			</button>
			<button type="button" class="link" onclick={() => void cancelAnswer()}>
				{m.offer_cancel()}
			</button>
			<span class="small muted">{m.status_unsaved()}</span>
		</div>
	</div>
{/snippet}

{#snippet cardFailedLine()}
	{#if cardFailure}
		<p class="warning card-failed" role="alert">
			{m.autosave_failed()}
			<button type="button" class="link" onclick={() => void tryAgain()}>
				{m.autosave_retry()}
			</button>
		</p>
	{/if}
{/snippet}

<!-- Where the household is with the home. -->
{#snippet statusPart()}
	<div class="status-part">
		<div class="part-head" class:quiet={applicationFirst}>
			<svelte:element
				this={applicationFirst ? 'h2' : 'h3'}
				class:visually-hidden={applicationFirst}
			>
				{m.status_title()}
			</svelte:element>
			{#if applicationFirst && current.status && status !== 'applied' && current.status.changed_by !== data.userId}
				<p class="muted small">
					{m.status_changed_by({
						who: memberName(current.status.changed_by),
						date: shortDate(current.status.changed_at)
					})}
				</p>
			{/if}
			{#if !fromCard}
				<SaveState save={statusSave} idle="" invalid={m.status_invalid()} />
			{/if}
		</div>
		<form
			method="POST"
			action="?/status"
			id="status-form"
			use:enhance={statusSubmit(
				'steps',
				{
					onfailed: (picked) => {
						if (fromCard) {
							cardFailed = { id: listing.id, picked };
							void refocus(() => nowCard?.querySelector<HTMLElement>('.card-failed button'));
							return;
						}
						// The pick stays, so "Try again" beside it sends it once more.
						void tick().then(() => (selectedStatus = picked));
					}
				},
				statusSave.submit
			)}
			{@attach statusSave.form}
			class="status-form"
		>
			<fieldset
				class="status-steps"
				bind:this={statusSteps}
				onchange={() => {
					fromCard = false;
					cardFailed = null;
				}}
				aria-describedby={selectedStatus === 'new' ? 'status-steps-hint' : undefined}
				{@attach keyboardPick(
					() => {
						if (!confirming) statusSave.save();
					},
					(waits) => (pickWaits = waits)
				)}
			>
				<!-- Said until they have used it once: five circles look like a picture of progress. -->
				<legend class={selectedStatus === 'new' ? 'steps-ask' : 'visually-hidden'}>
					{m.status_current()}
				</legend>
				{#if selectedStatus === 'new'}
					<p class="muted small steps-hint" id="status-steps-hint">{m.status_steps_hint()}</p>
				{/if}
				<ol class="steps">
					{#each STATUS_STEPS as step (step)}
						<li class:done={taken.has(step)}>
							<label class="step">
								<input
									type="radio"
									name="status"
									value={step}
									bind:group={selectedStatus}
									data-autosave={asksFirst(step) ? 'off' : undefined}
								/>
								<span>{statusText(step, byQueue)}</span>
							</label>
						</li>
					{/each}
				</ol>
				<!-- Nothing to end or take back before the first step. -->
				{#if selectedStatus !== 'new'}
					<!-- Seldom needed, so it is quiet until then. -->
					<details class="more-endings" open={kept(`ended ${listing.id}`, ended)}>
						<summary>
							{selectedStatus === 'signed' ? m.status_endings_signed() : m.status_endings_open()}
						</summary>
						{@render endings()}
					</details>
				{/if}
				{#if selectedStatus === 'saved'}
					<!-- Not an ending: it only takes the home off the list. -->
					<label class="step unsave">
						<input type="radio" name="status" value="new" bind:group={selectedStatus} />
						<span>{m.status_remove_saved()}</span>
					</label>
				{/if}
			</fieldset>
			<p class="small enter-saves" role="status">
				{#if pickWaits && !confirming}
					{m.status_enter_saves({
						status: statusText(selectedStatus, byQueue).toLowerCase()
					})}
				{/if}
			</p>
			{#if confirming && !fromCard}{@render confirmStep()}{/if}
			<noscript><button type="submit">{m.status_save()}</button></noscript>
			{#if form?.statusSaved}<p class="success" role="status">{m.status_saved_ok()}</p>{/if}
			{#if form?.statusError}<p class="error" role="alert">{m.status_invalid()}</p>{/if}
		</form>
	</div>
{/snippet}

{#snippet goingOn()}
	{#if !current.hidden}
		<!-- What the rating is for: do they still want it? After a week it is asked first, rated or not. -->
		<div class="going-on" class:leads={decideFirst}>
			<svelte:element this={decideFirst ? 'h2' : 'h3'} tabindex={decideFirst ? -1 : undefined}>
				{saidYes ? m.now_waiting() : m.going_on_title()}
			</svelte:element>
			{#if saidYes}
				<p>
					{m.going_on_written({
						date: lastDate(saidYes.created_at),
						who: memberName(saidYes.author_id)
					})}
				</p>
			{/if}
			<div class="now-actions">
				{#if !saidYes}
					<button type="button" onclick={sayYes}>{m.going_on_yes()}</button>
				{/if}
				<button type="button" class="link" onclick={() => void answerWith('declined')}>
					{m.going_on_no()}
				</button>
				<button type="button" class="link" onclick={() => void answerWith('offered')}>
					{m.now_got_it()}
				</button>
				{#if !saidYes && !standing?.other?.answer}{@render askButton()}{/if}
			</div>
		</div>
	{/if}
{/snippet}

<!-- One next step for the stage the home is in (spec 7.2). A home that is not applied for
     has it on the key tag, and a signed one in the moving plan's slip. -->
{#snippet now()}
	{#if !applying && status !== 'signed'}
		<section
			class="now"
			id={ratingNow ? 'rating' : undefined}
			bind:this={nowCard}
			aria-label={m.now_label()}
		>
			<p class="box-label now-label">{m.now_label()}</p>
			{@render cardFailedLine()}
			{#if status === 'applied'}
				<h2 tabindex="-1">
					{asksAnswer
						? m.follow_up_which()
						: asksSent
							? m.follow_up_sent_title()
							: followsUp
								? m.follow_up_title()
								: m.now_waiting()}
				</h2>
				{#if asksSent && !asksAnswer}
					<p>{m.message_sent_hint_again()}</p>
				{:else if sent}
					<p>
						{(byQueue ? m.now_registered : m.now_sent)({
							date: shortDate(sent.changed_at),
							who: memberName(sent.changed_by)
						})}
						{#if followsUp && !wroteAgain}{m.follow_up_ago({
								ago: agoOf(sent.changed_at)
							})}{/if}
					</p>
				{/if}
				{#if wroteAgain && !(asksSent && !asksAnswer)}
					<p>
						{m.going_on_written({
							date: lastDate(wroteAgain.created_at),
							who: memberName(wroteAgain.author_id)
						})}
						{#if followsUp}{m.follow_up_ago({ ago: agoOf(wroteAgain.created_at) })}{/if}
					</p>
				{/if}
				{#if asksAgain && !asksAnswer && !asksSent}
					<p class="muted small">
						{#if waiting && waitingBy}
							{m.follow_up_waiting({ who: memberName(waitingBy) })}
						{/if}
						{asksAgainText(asksAgain)}
					</p>
				{/if}
				{#if byQueue && listing.closes_at}<p class="muted small">{m.queue_apply_next()}</p>{/if}
				{@render queuePlace()}
				{#if asksAnswer}
					<div class="now-actions">
						<button type="button" class="secondary" onclick={() => void heard('viewing_booked')}>
							{m.follow_up_viewing()}
						</button>
						<button type="button" class="secondary" onclick={() => void heard('offered')}>
							{m.now_got_it()}
						</button>
						<button type="button" class="secondary" onclick={() => void heard('rejected')}>
							{m.ongoing_came_to_nothing()}
						</button>
						{#if mainStep === 'reply'}
							<button type="button" class="link" onclick={toMainStep}>
								{m.listing_paste_reply()}
							</button>
						{/if}
						<button
							type="button"
							class="link"
							onclick={() => {
								whichFor = null;
								void toNowHeading();
							}}
						>
							{m.follow_up_back()}
						</button>
					</div>
				{:else if asksSent}
					<div class="now-actions">
						<button type="button" onclick={saveSent}>{m.message_save_sent()}</button>
						<button
							type="button"
							class="link"
							onclick={() => {
								composer?.notSent();
								void toNowHeading();
							}}
						>
							{m.message_not_yet()}
						</button>
					</div>
				{:else}
					<div class="now-actions">
						{#if followsUp}
							<button type="button" onclick={writeAgain}>{m.ongoing_write_again()}</button>
						{/if}
						{@render nextButton(followsUp)}
						{#if followsUp}
							<form
								method="POST"
								action="?/wait"
								use:enhance={submitWait(
									{ id: listing.id, name: listingName(listing) },
									{
										onstart: () => {
											notice = { kind: 'wait', before: application.keptWaitingAt };
											void refocus(() => nowCard?.querySelector('h2'));
										},
										onfailed: () => {
											if (notice?.kind === 'wait') notice = null;
										}
									}
								)}
							>
								<button type="submit" class="link">
									{m.follow_up_wait_until({ date: unbroken(shortDate(waitUntil)) })}
								</button>
							</form>
						{/if}
						{#if ratingPlace === 'link' && !seenIt}
							<button type="button" class="link" onclick={sawIt}>{m.rating_seen_link()}</button>
						{/if}
					</div>
				{/if}
			{:else if ratingNow}
				{#if decideFirst}{@render goingOn()}{/if}
				{#key listing.id}
					<RatingCard
						name={listingName(listing)}
						{ratings}
						otherName={otherMember}
						error={ratingError}
						saved={ratingSaved}
						listingId={listing.id}
						userId={data.userId}
						aiAvailable={data.replyAvailable}
						bind:telling
						prompt={!haveISaid(ratings)}
						quiet={decideFirst}
						headingLevel={2}
					/>
				{/key}
				{#if haveISaid(ratings) && !decideFirst}{@render goingOn()}{/if}
				{@render viewingDay()}
				{#if data.viewingNow}
					<p class="status-link">
						<a href={resolve('/(app)/listings/[id]/viewing', { id: listing.id })}>
							{m.viewing_open()}
						</a>
					</p>
				{/if}
			{:else if status === 'viewing_booked'}
				<h2 tabindex="-1">
					{current.status?.viewing_at
						? m.status_viewing_on({
								date: formatShortDateTime(current.status.viewing_at, timeZone)
							})
						: m.status_viewing_add()}
				</h2>
				{@render viewingDay()}
				<div class="now-actions">
					<a
						class="button"
						class:secondary={!storedViewing}
						href={resolve('/(app)/listings/[id]/viewing', { id: listing.id })}
					>
						{data.viewingNow ? m.viewing_open() : m.viewing_prepare()}
					</a>
					{#if data.replyAvailable}
						<button type="button" class="link" onclick={toMainStep}>
							{m.listing_paste_reply()}
						</button>
					{/if}
					{#if current.status?.viewing_at}
						<a href={resolve('/(app)/listings/[id]/viewing.ics', { id: listing.id })} download>
							{m.status_download_ics()}
						</a>
					{/if}
					{#if mapUrl}
						<a href={mapUrl} target="_blank" rel="noopener noreferrer external">
							{m.listing_map_open()}
						</a>
					{/if}
				</div>
			{:else if status === 'offered'}
				<h2
					tabindex="-1"
					class:pressing={storedAnswer !== '' && answerState(storedAnswer, timeZone) !== 'later'}
				>
					{storedAnswer ? offerDayText(storedAnswer, timeZone) : m.offer_slip_title()}
				</h2>
				<p>{m.offer_answer_where()}</p>
				{@render answerDay()}
				{#if confirmsHere}
					{@render confirmStep()}
				{:else}
					<!-- Information beside the offer, never a stop (spec 7.3). -->
					<OfferRules rules={data.offerRules} level={3} />
					<div class="now-actions">
						{#if checkShown && signingTicks && signed.size < counted.length}
							<button type="button" onclick={() => void checkFold?.show()}>
								{m.now_check()}
							</button>
						{/if}
						<button type="button" class="secondary" onclick={() => void answerWith('signed')}>
							{m.status_next_signed()}
						</button>
						<button type="button" class="link" onclick={() => void answerWith('declined')}>
							{m.going_on_no()}
						</button>
						{#if !standing?.other?.answer}{@render askButton()}{/if}
					</div>
				{/if}
			{:else}
				<h2 tabindex="-1">
					{m.now_ended({ status: statusText(status, byQueue).toLocaleLowerCase(getLocale()) })}
				</h2>
				<div class="now-actions">
					<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved in toHomes() -->
					<a class="button secondary" href={homes.href}>{homes.label}</a>
					{#if ratingPlace === 'link' && !seenIt}
						<button type="button" class="link" onclick={sawIt}>{m.rating_seen_link()}</button>
					{/if}
				</div>
			{/if}
		</section>
	{/if}
{/snippet}

{#snippet nextButton(second = false)}
	{#if mainStep === 'reply' || mainStep === 'heard'}
		<button type="button" class:secondary={second} onclick={toMainStep}>
			{mainStep === 'reply' ? m.listing_paste_reply() : m.now_heard()}
		</button>
	{/if}
{/snippet}

<!-- One home (spec 7.2): the key tag, what comes next, and at most six rows that each
     answer in a line. On a wide screen the tag and the next step stay beside the rows. -->
<div class="listing-page" class:application-first={applicationFirst}>
	<header class="head">
		<p class="back">
			{#if fromNotifications}
				<a class="tap" href={resolve('/(app)/notifications')}>← {m.notifications_title()}</a>
			{:else}
				<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved in toHomes() -->
				<a class="tap" href={homes.href}>← {homes.label}</a>
			{/if}
		</p>
		<div class="name-row" class:with-photo={applicationFirst && listing.images.length > 0}>
			{#if applicationFirst && listing.images.length > 0}
				<!-- The home is known by now: its photos are one tap away, and in its row. -->
				<button
					type="button"
					class="head-photo"
					aria-label={m.listing_photo_open({ n: 1, total: listing.images.length })}
					onclick={(event) => openPhotoFrom(event, 0)}
				>
					<ListingPhoto src={listing.images[0]} first />
				</button>
			{/if}
			<div>
				<h1 class="listing-heading">{listingName(listing)}</h1>
				{#if (listing.title && listing.address) || listing.area}
					<!-- Waits while the heading travels in (page transitions, +layout.svelte). -->
					<p class="listing-subtitle muted">
						{[listing.title && listing.address ? listing.title : null, listing.area]
							.filter(Boolean)
							.join(' · ')}
					</p>
				{/if}
			</div>
		</div>
		{#if listing.removed_at}
			<p class="warning" role="status">
				{m.listing_removed_at_source({ date: shortDate(listing.removed_at) })}
			</p>
		{/if}
		{#if current.hidden}
			<div class="hidden-line">
				<p>
					{m.hidden_by({
						who: memberName(current.hidden.hidden_by),
						date: day(current.hidden.hidden_at)
					})}
				</p>
				<form method="POST" action="?/unhide" use:enhance={hideSubmit(false)}>
					<button type="submit" class="link">{m.unhide_listing()}</button>
				</form>
			</div>
		{/if}
	</header>

	{#if !applicationFirst || pictures.length > 0}
		<div class="gallery-room" class:wide-only={applicationFirst}>{@render strip()}</div>
	{/if}

	<div class="side" bind:offsetHeight={sideHeight} style:--side-height="{sideHeight}px">
		<!-- The same key tag as on the feed, with the score's breakdown behind the stub. -->
		<div class="tag-room">
			<div
				class="coupon tag"
				class:compact={applicationFirst}
				class:signed={current.status?.status === 'signed'}
				class:dimmed={current.hidden}
			>
				<button
					type="button"
					class="stub"
					aria-expanded={scoreOpen}
					aria-controls="score-breakdown"
					onclick={() => (scoreOpen = !scoreOpen)}
				>
					<span class="stub-label">{m.listing_box_score()}</span>
					<span class="stub-score">{result.score}</span>
					<!-- As on the feed: the stub opens the breakdown, and counts what is missing. -->
					<span class="stub-why">
						{scoreOpen ? m.feed_score_close() : m.feed_score_why()}
					</span>
					{#if result.missing.length > 0}
						<span class="stub-missing">
							{m.listing_missing_short({ count: result.missing.length })}
						</span>
					{/if}
				</button>
				<div class="coupon-body">
					{#if (!applicationFirst && status !== 'new' && !savedByYou) || tagStamp || warned}
						<div class="stamps">
							{#if warned}
								<!-- Before the rest: read it before anything is paid or written (spec 7.9). -->
								<a class="stamp tap" href="#warnings" onclick={toFold(warningsFold)}>
									{m.warning_title()}
								</a>
							{/if}
							{#if !applicationFirst && current.status && status !== 'new' && !savedByYou}
								<!-- Where the household is with this home, and who said so when it was not you. -->
								<span class="status-mark">
									<span class="stamp status" class:ended>
										{current.status.status === 'viewing_booked' && current.status.viewing_at
											? m.status_viewing_on({
													date: formatShortDateTime(current.status.viewing_at, timeZone)
												})
											: current.status.status === 'viewing_booked'
												? m.status_viewing_no_time()
												: statusText(current.status.status, byQueue)}
									</span>
									{#if current.status.changed_by !== data.userId}
										<span class="muted small">
											{m.listing_status_by_who({ who: memberName(current.status.changed_by) })}
										</span>
									{/if}
								</span>
							{/if}
							{#if tagStamp === 'strong_match'}
								<span class="stamp good">{m.listing_strong_match()}</span>
							{:else if tagStamp === 'hidden_over_budget'}
								<span class="stamp">{m.listing_hidden_over_budget()}</span>
							{:else if tagStamp === 'second_hand'}
								<span class="stamp">{m.listing_hidden_second_hand()}</span>
							{:else if tagStamp === 'short_let'}
								<span class="stamp">{m.listing_hidden_short_let()}</span>
							{:else if tagStamp === 'too_far'}
								<span class="stamp">{m.listing_hidden_too_far()}</span>
							{:else if tagStamp === 'over_budget'}
								<span class="stamp">{m.listing_over_budget()}</span>
							{/if}
						</div>
					{/if}
					<dl class="fact-boxes" bind:this={factBoxes}>
						{#each [{ label: m.listing_box_rent(), value: listing.rent_sek, field: 'rent_sek' }, { label: m.listing_field_rooms(), value: listing.rooms, field: 'rooms' }, { label: m.listing_box_size(), value: listing.size_m2, field: 'size_m2' }] as box (box.label)}
							<div class:missing={box.value === null}>
								<dt class="box-label">{box.label}</dt>
								<dd>
									{#if box.value !== null}
										{formatNumber(Number(box.value))}
									{:else if listing.created_by}
										<!-- Entered by hand: whoever knows it can fill it in. -->
										<a
											class="fill-in"
											href="{resolve('/(app)/listings/[id]/edit', {
												id: listing.id
											})}#f-{box.field}"
											aria-label="{m.listing_missing()}. {m.listing_edit_add({
												field: box.label.toLowerCase()
											})}"
										>
											{m.listing_missing()}
										</a>
									{:else}
										{m.listing_missing()}
									{/if}
								</dd>
							</div>
						{/each}
					</dl>
					<!-- When and what: the days that decide, then the contract. -->
					<div class="tag-group">
						{#if status === 'offered' && !applicationFirst}
							<p class="coupon-meta closes">
								<button
									type="button"
									class="link answer-day"
									class:pressing={storedAnswer !== '' &&
										answerState(storedAnswer, timeZone) !== 'later'}
									onclick={toAnswerField}
								>
									{storedAnswer ? offerDayText(storedAnswer, timeZone) : m.listing_answer_add()}
								</button>
							</p>
						{/if}
						{#if listing.closes_at && applying}
							<!-- The one date that costs them the home: first, and stamped on its last days. -->
							{@const date = shortDate(listing.closes_at)}
							{@const by = byQueue ? m.listing_register({ date }) : m.listing_closes({ date })}
							<!-- A queue home that can no longer be registered for says so beside its button. -->
							{#if mainStep !== 'closed'}
								<p class="coupon-meta closes">
									{#if closesIn && closesSoon}
										{by}
										<span class="stamp">{closesIn}</span>
									{:else if closesIn}
										{byQueue
											? m.listing_register_in({ date, when: closesIn })
											: m.listing_closes_in({ date, when: closesIn })}
									{:else}
										{by}
									{/if}
								</p>
							{/if}
							{#if closesMoved}
								{@render changeNote(
									closesMoved.changed_at,
									m.listing_closes_moved({ before: shortDate(closesMoved.old_value) })
								)}
							{/if}
						{/if}
						{#if limited}<p class="coupon-meta limited">{limited}</p>{/if}
						<!-- First- or second-hand decides whether many read on at all. -->
						<p class="coupon-meta kind">
							{#each kind as part (part)}<span>{`${part} `}</span>{/each}
						</p>
						{#if outside}
							<p class="coupon-meta" class:warning={!outside.kept}>
								{#if !outside.kept}{m.listing_not_in_list()}{/if}
								{outside.why}
								{#if outside.kept}{m.listing_kept_saved()}{/if}
								<a href="{resolve('/(app)/search')}#f-second_hand">
									{m.listing_second_hand_change()}
								</a>
							</p>
						{:else if noEndDate}
							<p class="coupon-meta">{m.listing_second_hand_no_end()}</p>
						{/if}
						{#if moveInMoved}
							{@render changeNote(
								moveInMoved.changed_at,
								m.listing_move_in_moved({ before: shortDate(moveInMoved.old_value) })
							)}
						{/if}
						{#if returned && !listing.removed_at}
							{@render changeNote(returned.changed_at, changeText(returned, getLocale(), timeZone))}
						{/if}
					</div>
					<!-- What it costs, in money and in time. -->
					<div class="tag-group">
						{#if rentBefore}
							{@const rent = unbroken(formatAmount(rentBefore.from))}
							{@render changeNote(
								rentBefore.at,
								rentBefore.since === rentBefore.at
									? m.listing_rent_was({ rent })
									: m.listing_rent_was_until({ rent, date: shortDate(rentBefore.since) })
							)}
						{/if}
						{#if cost && applying}
							<p class="coupon-cost">
								<a class="tap" href="#money" onclick={toFold(costFold)}>
									{cost.incomplete
										? m.cost_card_total_at_least({ total: formatNumber(cost.total) })
										: m.cost_card_total({ total: formatNumber(cost.total) })}
								</a>
							</p>
						{/if}
					</div>
					{#if scoreOpen}
						<div id="score-breakdown" class="score-why">
							<!-- What the stamp above rests on. -->
							{#if result.hidden === 'over_budget'}
								<p class="warning">{m.listing_hidden_over_budget_long()}</p>
							{:else if result.overBudget}
								<p class="warning">{m.listing_over_budget_long()}</p>
							{/if}
							{#if result.hidden === 'too_far'}
								<p class="warning">
									{listing.position_looked_up
										? m.listing_too_far_looked_up()
										: m.listing_hidden_too_far_long()}
								</p>
							{/if}
							{#if result.missing.length > 0}
								<p class="small">
									{m.listing_missing_factors({
										factors: result.missing
											.map((factor) =>
												factor === 'commute' && commuteWaiting
													? m.listing_missing_partly({
															factor: factorLabel.commute(),
															waiting: commuteWaiting,
															count: commute.length
														})
													: factorLabel[factor]()
											)
											.join(', ')
									})}
								</p>
							{/if}
							{#if listing.lat === null && listing.position_rejected_at}
								<p class="small">{m.listing_missing_position_removed()}</p>
							{/if}
							<p class="muted small">{m.listing_score_explained()}</p>
							<ul class="breakdown">
								{#each result.factors as factor (factor.factor)}
									<li class:off={factor.unused}>
										<span>
											{factorLabel[factor.factor]()}
											<!-- This home's own value; the rule only where there is none. -->
											<span class="muted hint">
												{factorDetail(factor, {
													listing,
													result,
													preferences: data.preferences,
													commute,
													postedAt
												}) ??
													(factor.leftOut
														? m.queue_left_out_freshness()
														: factorHint[factor.factor]())}
											</span>
										</span>
										<span class="breakdown-value">
											{#if !factor.unused && factor.missing}
												<span class="badge muted">{m.listing_missing()}</span>
											{:else if !factor.unused}
												{Math.round(factor.value * 100)}
											{/if}
										</span>
										<span class="muted">
											{factor.unused
												? m.feed_breakdown_unused()
												: m.feed_breakdown_weight({ weight: factor.weight })}
										</span>
										{#if factor.factor === 'condition' && data.conditionReason && !factor.unused}
											<!-- What the AI's rating rests on (issue #18). -->
											<span class="hint reason">
												{m.condition_ai_reason({ reason: data.conditionReason.reason })}
												{#each data.conditionReason.phrases as phrase (phrase)}
													<q class="muted" lang={textLanguage(phrase, listingLang)}>{phrase}</q>
												{/each}
												{#if data.conditionReason.photos.length > 0}
													<span class="reason-photos">
														<span class="muted">{m.condition_ai_photos()}</span>
														{#each data.conditionReason.photos as n (n)}
															<button
																type="button"
																class="secondary"
																aria-label={m.listing_photo_open({
																	n,
																	total: listing.images.length
																})}
																onclick={(event) => openPhotoFrom(event, n - 1)}
															>
																{n}
															</button>
														{/each}
													</span>
												{/if}
											</span>
										{/if}
									</li>
								{/each}
							</ul>
							<!-- What the stamp, and the monthly cost mean, as on the feed. -->
							{#if stamp === 'strong_match'}
								<p class="muted small">
									{m.listing_strong_match_hint({ threshold: data.preferences.alert_threshold })}
								</p>
							{/if}
							{#if cost}<p class="muted small">{m.cost_card_hint()}</p>{/if}
						</div>
					{/if}
					<div class="coupon-foot">
						{#if mainStep === 'register' && interest && !askShown}
							<!-- Read before they leave: whose login, and where the button goes. -->
							<div class="queue-before">
								{#if advice.kind === 'nobody' && queueKeeper}
									{@const params = { queue: queueKeeper }}
									<p class="warning">
										{memberCount > 1
											? m.queue_apply_not_queued(params)
											: m.queue_apply_not_queued_alone(params)}
									</p>
									<p class="queue-links small">
										{#if throughBoplats(listing.sources)}
											<a
												class="tap"
												href="https://boplatssyd.se"
												target="_blank"
												rel="noopener noreferrer external"
											>
												{m.queue_apply_join(params)}
											</a>
										{:else if queueLandlord}
											<a
												class="tap"
												href={queueLandlord.url}
												target="_blank"
												rel="noopener noreferrer external"
											>
												{m.queue_apply_rules(params)}
											</a>
										{/if}
										<a class="tap" href={resolve('/(app)/search/queues')}>
											{memberCount > 1 ? m.queue_apply_already() : m.queue_apply_already_alone()}
										</a>
									</p>
								{:else if logIn}
									<p><strong>{logIn}</strong></p>
								{/if}
								<p class="muted small">
									{throughBoplats(listing.sources)
										? m.queue_apply_opens_boplats()
										: m.queue_apply_opens({ site: sourceText(interest.source) })}
								</p>
							</div>
						{:else if mainStep === 'closed' && !askShown}
							<div class="queue-before">
								<p>
									{listing.closes_at && daysUntil(listing.closes_at, timeZone) < 0
										? m.queue_apply_closed({
												date: shortDate(listing.closes_at).replace(/\.$/, '')
											})
										: m.queue_apply_removed()}
								</p>
								<p class="small">
									<button type="button" class="link tap" onclick={registering}>
										{memberCount > 1 ? m.queue_apply_made_it() : m.queue_apply_made_it_alone()}
									</button>
								</p>
							</div>
						{/if}
						<div class="coupon-actions" bind:this={tagActions}>
							{#if status !== 'new'}
								{#if savedByYou}<span class="stamp status">{statusText('saved')}</span>{/if}
							{:else if !current.hidden}
								<form method="POST" action="?/status" use:enhance={saveOnTag}>
									<input type="hidden" name="status" value="saved" />
									<button type="submit" class="save-button" data-act="save">
										<svg viewBox="0 0 12 16" aria-hidden="true">
											<path d="M1 1h10v14l-5-4-5 4z" />
										</svg>
										{m.feed_save()}
									</button>
								</form>
							{/if}
							<button
								type="button"
								class="link more-button"
								data-act={status === 'new' ? undefined : 'save'}
								aria-expanded={moreOpen}
								aria-controls="tag-more"
								onclick={toggleMore}
							>
								{m.listing_more()}
							</button>
							{#if applicationFirst && !applying}
								<!-- The next step stands on the "Now" card. -->
							{:else if mainStep === 'register' && interest}
								<a
									class="button write-button register"
									class:secondary={askShown}
									href={interest.url}
									target="_blank"
									rel="noopener noreferrer external"
									onclick={registering}
									onauxclick={(event) => event.button === 1 && registering()}
								>
									{askShown ? m.queue_apply_again() : m.queue_apply_register()}
									{@render leaves()}
								</a>
							{:else if mainStep && mainStep !== 'closed'}
								{#if warned && applying}
									<!-- Read before the button, not after it (spec 7.9). -->
									<p class="before-writing">
										<a href="#warnings" onclick={toFold(warningsFold)}>
											{m.warned_before_writing()}
										</a>
									</p>
								{/if}
								<button
									type="button"
									class="write-button"
									class:secondary={applying ? warned : status !== 'applied' && status !== 'offered'}
									onclick={toMainStep}
								>
									{mainStep === 'answer'
										? m.listing_answer_offer()
										: mainStep === 'reply'
											? m.listing_paste_reply()
											: mainStep === 'heard'
												? m.now_heard()
												: m.listing_write_to_landlord()}
								</button>
							{/if}
						</div>
						<div class="tag-more" id="tag-more" hidden={!moreOpen}>
							{#key listing.id}
								<ShareListing
									bind:this={share}
									{listing}
									ownShown={data.ownShown}
									{otherMember}
									{timeZone}
								>
									<ul class="source-links">
										{#each listing.sources as source (source.source)}
											<li>
												{#if source.url}
													<a href={source.url} target="_blank" rel="noopener noreferrer external">
														{m.listing_open_at({ source: sourceText(source.source) })}
													</a>
												{:else}
													<span class="badge">{sourceText(source.source)}</span>
												{/if}
											</li>
										{/each}
									</ul>
								</ShareListing>
							{/key}
							<div class="more-actions">
								{@render askButton()}
								{#if !applicationFirst}
									<button type="button" class="link" onclick={() => void changeStatus()}>
										{m.listing_change_status()}
									</button>
								{/if}
								{#if current.hidden}
									<form
										class="hide-form"
										method="POST"
										action="?/unhide"
										use:enhance={hideSubmit(false)}
									>
										<button type="submit" class="link save" data-act="hide">
											{m.feed_show_again()}
										</button>
									</form>
								{:else}
									<!-- Hide sits at the far end from Save, as on the feed. -->
									<form
										class="hide-form"
										method="POST"
										action="?/hide"
										use:enhance={hideSubmit(true)}
									>
										<button type="submit" class="link hide-button" data-act="hide">
											{m.feed_hide()}
										</button>
									</form>
								{/if}
							</div>
						</div>
						{#if byQueue}
							<p class="visually-hidden" aria-live="polite">
								{askShown && pageShown
									? [m.queue_apply_asked(), memberCount > 1 ? m.queue_apply_whose() : '']
											.join(' ')
											.trim()
									: ''}
							</p>
						{/if}
						{#if askShown}
							<div class="queue-full" bind:this={askBox}>
								<QueueAsk
									userId={data.userId}
									members={data.members}
									{queued}
									submit={answerAsked}
									notYet={status === 'new' && !current.hidden ? saveNotYet : null}
									onskip={skipAsk}
								/>
							</div>
						{/if}
						<p class="queue-full small" role="status">{remindedLine}</p>
						{#if form?.hideError}
							<p class="error" role="alert">{m.error_generic()}</p>
						{/if}
					</div>
				</div>
			</div>
		</div>

		<p class="visually-hidden" role="status">{questionSaid}</p>
		{#if standing && askStage && otherId && (standing.asked || standingLine)}
			{#key `${listing.id}/${askStage}`}
				<Opinions
					listingId={listing.id}
					stage={askStage}
					{standing}
					line={standingLine}
					me={data.userId}
					other={{ id: otherId, name: otherMember ?? m.member_unknown() }}
					again={askSubmit}
					ontakenback={questionTakenBack}
					failed={failedText}
				/>
			{/key}
		{/if}
		{#if applicationFirst}{@render now()}{/if}
		{#if data.movePlan || data.inspected || status === 'signed'}
			<!-- Once signed, the move is what comes next (spec 7.19): the plan, or the offer to make one. -->
			<section
				class={['moving', { now: status === 'signed' }]}
				tabindex="-1"
				bind:this={moving}
				aria-label={status === 'signed' ? m.now_label() : m.move_title()}
			>
				{#if status === 'signed'}
					<p class="box-label now-label">{m.now_label()}</p>
					{@render cardFailedLine()}
				{/if}
				{#if status === 'signed' && openChecks && !data.movePlan}
					<p class="warning">{m.signing_left_open({ steps: openChecks })}</p>
					<div class="now-actions">
						<button type="button" onclick={() => void checkFold?.show()}>
							{m.now_check_left()}
						</button>
					</div>
				{/if}
				{#if data.movePlan || status === 'signed'}
					<MoveSlip
						inTab={(browser ? unread.move : data.move)?.id === listing.id}
						quiet={openChecks !== ''}
						slip={data.movePlan ?? {
							kind: 'offer',
							listing: {
								id: listing.id,
								title: listing.title,
								address: listing.address,
								type: listing.type
							}
						}}
					/>
				{/if}
				{#if data.inspected}
					<!-- Kept when the plan is removed: it is the record of the home. -->
					<p>
						<a
							class="tap"
							href={resolve('/(app)/listings/[id]/move/inspection', { id: listing.id })}
						>
							{m.inspection_link()} →
						</a>
					</p>
				{/if}
			</section>
		{/if}
		{#if applicationFirst}{@render statusPart()}{/if}
	</div>

	<!-- Outside the rows, which are closed: what is found while the page is open is heard. -->
	<p class="visually-hidden" role="status">{signsSaid}</p>
	<!-- On the page before anything changes, so that the change is announced. -->
	<p class="visually-hidden" role="status">
		{positionSaid.id === data.listing.id ? positionSaid.text : ''}
	</p>
	<div class="sheet rows">
		{#if !applicationFirst}
			<!-- What the home is like, before the rows: a new home is judged on it. -->
			{#await data.summary}
				{#if listing.description}
					<div class="part muted small" role="status">
						<AiWorking text={m.summary_loading()} lines={2} />
					</div>
				{/if}
			{:then summary}
				{#if summary}<SummaryNote {summary} />{/if}
			{:catch}
				<!-- Without a summary the listing's own text is in the row. -->
			{/await}
		{/if}
		{#each rowOrder as row (row)}
			{#if row === 'visit' && visitShown}
				<Fold
					row
					title={m.row_visit()}
					icon="eye"
					answer={visitAnswer}
					bind:open={folds.visit}
					id={ratingNow ? undefined : 'rating'}
					bind:this={visitRow}
				>
					{@render visitParts()}
				</Fold>
			{:else if row === 'application'}
				<Fold
					row
					title={m.listing_group_application()}
					icon="document"
					answer={applicationAnswer}
					bind:open={folds.application}
					id="application"
					bind:this={applicationRow}
				>
					{@render applicationParts()}
				</Fold>
			{:else if row === 'home'}
				<Fold
					row
					title={m.listing_group_home()}
					icon="home"
					answer={homeAnswer}
					bind:open={folds.home}
				>
					{@render homeParts()}
				</Fold>
			{:else if row === 'place'}
				<Fold
					row
					title={m.listing_group_place()}
					icon="pin"
					answer={placeAnswer}
					bind:open={folds.place}
					alert={noise}
				>
					{@render placeParts()}
				</Fold>
			{:else if row === 'money'}
				<Fold
					row
					title={m.row_money()}
					icon="money"
					answer={moneyAnswer}
					class="whole"
					bind:open={folds.money}
					alert={compared?.state === 'compared' && compared.difference > 0 ? rentApart : null}
				>
					{@render moneyParts()}
				</Fold>
			{:else if row === 'trust'}
				<Fold
					row
					title={m.row_trust()}
					icon="shield"
					answer={trustAnswer}
					bind:open={folds.trust}
					alert={warned ? warningsAnswer : null}
					class="whole"
				>
					{@render trustParts()}
				</Fold>
			{/if}
		{/each}
	</div>

	{#if listing.created_by}
		<div class="delete own-home">
			<a class="button secondary" href={resolve('/(app)/listings/[id]/edit', { id: listing.id })}>
				{m.listing_edit_title()}
			</a>
			<form
				method="POST"
				action="?/delete"
				use:enhance={confirmed(() => {
					if (data.inspected)
						return data.movePlan
							? m.listing_delete_confirm_plan_inspection()
							: m.listing_delete_confirm_inspection();
					return data.movePlan ? m.listing_delete_confirm_plan() : m.listing_delete_confirm();
				})}
			>
				<button type="submit" class="danger">{m.listing_delete()}</button>
				{#if form?.deleteError}<p class="error" role="alert">{m.error_generic()}</p>{/if}
			</form>
		</div>
	{/if}
</div>

{#if pictures.length > 0}
	<PhotoViewer
		bind:this={photoViewer}
		images={pictures}
		{drawings}
		ondrawing={(url: string, picture: HTMLImageElement) => {
			if (!drawn[url] || drawn[url].missing) drawingShown(url, picture);
		}}
		title={listingName(listing)}
		small={photoInStrip}
		onclose={returnToPhoto}
	>
		{#snippet context()}
			<div class="photo-context">
				<!-- The key tag in miniature: the score in carbon, the rent and the street
				     sign. The hidden commas let a screen reader pause between them. -->
				<p class="photo-tag">
					<span class="photo-tag-score">
						<span aria-hidden="true">{result.score}</span>
						<span class="visually-hidden">{m.listing_photo_score({ score: result.score })},</span>
					</span>
					<span class="photo-tag-text">
						{#if listing.rent_sek != null}
							<!-- "8 450 kr" fits beside the address; a screen reader hears the month too. -->
							<span class="photo-tag-rent">
								<span aria-hidden="true">{formatAmount(listing.rent_sek)}</span>
								<span class="visually-hidden">{formatRent(listing.rent_sek)},</span>
							</span>
						{/if}
						<span class="photo-tag-name">{listingName(listing)}</span>
					</span>
				</p>
				<div class="photo-acts">
					{#if current.hidden}
						<span class="stamp status photo-status" role="status">{m.ask_card_hidden()}</span>
						<form
							method="POST"
							action="?/unhide"
							class="photo-hide"
							use:enhance={hideOnPhotos(false)}
						>
							<button type="submit" class="link">
								{photoSave === 'hidden' ? m.feed_undo() : m.feed_show_again()}
							</button>
						</form>
					{:else if selectedStatus === 'new'}
						<!-- Hide at the far end from Save, as on the tag. -->
						<form method="POST" action="?/hide" class="photo-hide" use:enhance={hideOnPhotos(true)}>
							<button type="submit" class="link">{m.feed_hide()}</button>
						</form>
						<form
							method="POST"
							action="?/status"
							class="photo-save"
							use:enhance={statusSubmit('tag', {
								onstart: () => {
									photoSave = 'saved';
									glow.lightUp();
								},
								// Said here: the slip is under the photos.
								onfailed: () => {
									photoSave = 'failed';
									void refocus(() => document.querySelector<HTMLElement>('.photo-save button'));
								}
							})}
						>
							<input type="hidden" name="status" value="saved" />
							<button type="submit" class="save-button">
								<svg viewBox="0 0 12 16" aria-hidden="true">
									<path d="M1 1h10v14l-5-4-5 4z" />
								</svg>
								{m.feed_save()}
							</button>
						</form>
					{:else}
						<!-- Saved here, the stamp lands: the header's lamp is under the photos. -->
						<span
							class="stamp status photo-status"
							class:ended
							class:land={photoSave === 'saved'}
							role={photosOpen ? 'status' : undefined}
						>
							{statusText(status, byQueue)}
						</span>
					{/if}
				</div>
				{#if photoSave === 'failed'}
					<p class="warning photo-save-failed" role="alert">{m.listing_photo_save_failed()}</p>
				{/if}
			</div>
		{/snippet}
	</PhotoViewer>
{/if}

{#if applying && actionsAway && factsClear && !(applicationShown && folds.application) && !photosOpen && !(mainStep === 'closed' && current.hidden)}
	<div class="listing-dock" bind:this={dock}>
		{#if (current.status?.status ?? 'new') !== 'new'}
			<button type="button" class="secondary" onclick={changeStatus}>
				{m.listing_change_status()}
			</button>
		{:else if !current.hidden}
			<form method="POST" action="?/status" use:enhance={saveOnDock}>
				<input type="hidden" name="status" value="saved" />
				<button type="submit" class="secondary save-button">
					<svg viewBox="0 0 12 16" aria-hidden="true"><path d="M1 1h10v14l-5-4-5 4z" /></svg>
					{m.feed_save()}
				</button>
			</form>
		{/if}
		{#if mainStep === 'register' && interest}
			<a
				class="button write register"
				class:secondary={askShown}
				href={interest.url}
				target="_blank"
				rel="noopener noreferrer external"
				onclick={registering}
				onauxclick={(event) => event.button === 1 && registering()}
			>
				<span>
					{askShown ? m.queue_apply_again() : m.queue_apply_register()}
					{@render leaves()}
				</span>
				{#if logInShort && !askShown}<span class="dock-as">{logInShort}</span>{/if}
			</a>
		{:else if mainStep !== 'closed'}
			<button type="button" class="write" class:secondary={warned} onclick={toMainStep}>
				{m.listing_write_to_landlord()}
			</button>
		{/if}
	</div>
{/if}

{#if notice}
	<div
		class="undo-slip high"
		role="status"
		onpointerenter={() => (noticeHeld = true)}
		onpointerleave={() => (noticeHeld = false)}
		onfocusin={() => (noticeHeld = true)}
		onfocusout={() => (noticeHeld = false)}
	>
		<span class="undo-text">
			{#if notice.kind === 'hidden'}
				{m.listing_hidden_notice()}
			{:else if notice.kind === 'wait'}
				{asksAgain ? asksAgainText(asksAgain) : ''}
			{:else}
				{notice.status === 'new'
					? m.feed_saved_undone()
					: m.listing_status_notice({ status: statusText(notice.status, byQueue) })}
				{notice.status === 'applied' ? placeSaid : ''}
			{/if}
		</span>
		<form
			method="POST"
			action={notice.kind === 'status'
				? '?/undoStatus'
				: notice.kind === 'wait'
					? '?/wait'
					: '?/unhide'}
			use:enhance={undoSubmit}
		>
			{#if notice.kind === 'wait'}
				<input type="hidden" name="before" value={notice.before ?? ''} />
			{/if}
			<button type="submit" class="link">{m.feed_undo()}</button>
		</form>
		{#if notice.kind === 'hidden'}
			<!-- Nothing more to do with this one. -->
			<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved in toHomes() -->
			<a class="to-list" href={homes.href}>{homes.label}</a>
		{/if}
		<button
			type="button"
			class="link close"
			aria-label={m.feed_notice_close()}
			onclick={() => (notice = null)}
		>
			<svg class="search-chip-x" viewBox="0 0 12 12" aria-hidden="true">
				<path d="M3 3l6 6M9 3l-6 6" />
			</svg>
		</button>
	</div>
{/if}

{#if !notice && noteRemovals.waiting?.listingId === listing.id}
	<div class="undo-slip high" role="status">
		<span class="undo-text">{m.note_removed()}</span>
		<button type="button" class="link" onclick={undoRemoval}>{m.feed_undo()}</button>
	</div>
{/if}

<!-- "Ändrat 20 dec. Sista dagen var 23 dec." -->
{#snippet changeNote(at: string, text: string)}
	<p class="coupon-meta change-note">
		<a href="#changes" onclick={toChanges}>
			<span class="box-label">{m.listing_changed_on({ date: shortDate(at) })}</span>
			{text}
		</a>
	</p>
{/snippet}

<style>
	/* Phone: one column: the photos, the tag, what comes next, the rows. */
	.listing-page {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		/* A word too long for the screen (enlarged text) breaks instead of widening the page. */
		overflow-wrap: break-word;
	}

	/* Not a row gap: the areas without content would leave theirs behind. */
	.listing-page > :not(.head, .visually-hidden) {
		margin-top: 1.25rem;
	}

	.listing-page > .gallery-room {
		min-width: 0;
		margin-top: calc(1.25rem - 4px);
	}

	@media (max-width: 63.99rem) {
		.wide-only {
			display: none;
		}
	}

	.side {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 1rem;
		min-width: 0;
	}

	/* The photo beside the name, once the home is known. */
	.name-row.with-photo {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.75rem;
	}

	/* With enlarged text the name goes below the photo. */
	.with-photo > div {
		flex: 1 1 9rem;
		min-width: 0;
	}

	.head-photo {
		display: block;
		flex: none;
		width: 88px;
		padding: 0;
		border: none;
		border-radius: var(--radius);
		background: var(--color-bg);
		cursor: zoom-in;
	}

	.head-photo :global(img) {
		display: block;
		width: 100%;
		aspect-ratio: 4 / 3;
		object-fit: cover;
		border-radius: var(--radius);
	}

	/* The one next step: the page's loudest box after the tag. */
	.now {
		margin-top: 0.75rem;
		padding: 0.85rem 1rem 1rem;
		background: var(--color-surface);
		border: 2px solid var(--color-keyline);
		border-radius: var(--radius);
	}

	.side > .now {
		margin-top: 0;
	}

	/* Gone to after an answer: clear of the top bar and the slip with the undo. */
	.now h2,
	.moving {
		scroll-margin-top: calc(var(--app-tabs-height) + 5.5rem);
	}

	/* A day that is missing is asked for before the rest; one to change stands last. */
	.now {
		display: flex;
		flex-direction: column;
	}

	.now > .day:not(.asks) {
		order: 1;
		margin-top: 0.35rem;
	}

	.day.asks {
		margin-block: 0.25rem 0.35rem;
	}

	.day > :global(* + *) {
		margin-top: 0.4rem;
	}

	.day input[type='datetime-local'] {
		max-width: 18rem;
	}

	/* The heading asks it. */
	.now > .day.asks[open] > summary {
		display: none;
	}

	.card-failed {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		column-gap: 0.75rem;
	}

	.to-check,
	.card-failed button {
		min-height: 2.75rem;
	}

	/* In the card, the moving plan is the card. */
	.now > :global(.move-slip) {
		margin: 0;
		padding: 0;
		border: none;
		background: none;
	}

	.now > .now-actions + :global(.move-slip) {
		margin-top: 0.75rem;
	}

	.before-writing {
		flex-basis: 100%;
		margin: 0;
	}

	.before-writing a {
		display: inline-flex;
		align-items: center;
		min-height: 2.75rem;
		color: var(--color-error);
		font-weight: 700;
		font-size: 0.95rem;
	}

	.seen-link {
		min-height: 2.75rem;
	}

	/* A line to read, not the width of the window. */
	.sheet :global(.detail p) {
		max-width: 70ch;
	}

	.now-label {
		margin: 0 0 0.15rem;
		color: var(--color-accent);
	}

	.now h2 {
		margin: 0 0 0.35rem;
		hyphens: auto;
	}

	.now h2.pressing {
		color: var(--color-error);
	}

	.now p {
		margin-block: 0 0.35rem;
	}

	.now-actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.6rem 1.25rem;
		margin-top: 0.6rem;
	}

	.now-actions > * {
		display: inline-flex;
		align-items: center;
		min-height: 2.75rem;
	}

	.now-actions > form {
		margin: 0;
	}

	.now-actions > form button {
		min-height: 2.75rem;
	}

	/* The main step takes the card's width; the others share the row under it. */
	.now-actions > :is(button, a.button):first-child:not(.link) {
		flex: 1 1 100%;
		justify-content: center;
	}

	.tag-more {
		flex-basis: 100%;
		min-width: 0;
		margin-top: 0.35rem;
		padding-top: 0.35rem;
		border-top: 1px dashed var(--color-keyline);
	}

	.tag-more[hidden] {
		display: none;
	}

	.more-actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0 1rem;
	}

	.more-actions form {
		margin: 0;
	}

	.more-actions button {
		min-height: 2.75rem;
	}

	.coupon-actions button.more-button {
		display: inline-flex;
		align-items: center;
		gap: 0.4rem;
		min-width: 2.75rem;
		text-decoration: none;
	}

	.more-button::after {
		content: '';
		width: 0.5rem;
		height: 0.5rem;
		background: var(--chevron) no-repeat center / contain;
	}

	.more-button[aria-expanded='true']::after {
		transform: rotate(180deg);
	}

	/* Measured, so the tag can change shape when its text is enlarged. */
	.tag-room {
		container: tag / inline-size;
	}

	/* What a member can do with a home they entered themselves. */
	.own-home {
		display: flex;
		flex-wrap: wrap;
		align-items: start;
		justify-content: space-between;
		gap: 0.75rem;
	}

	.own-home form {
		margin: 0;
	}

	.edit-link {
		margin-block: 0.5rem 0;
	}

	/* The whole box is the target, not only the word. */
	.tag .fact-boxes div:has(.fill-in) {
		position: relative;
	}

	.fill-in::after {
		position: absolute;
		inset: 0;
		content: '';
	}

	.head > * {
		margin: 0;
	}

	.back {
		margin-bottom: 0.25rem;
	}

	.head h1 {
		margin: 0.35rem 0 0.15rem;
		/* A long street name breaks when the text is enlarged. */
		overflow-wrap: anywhere;
		hyphens: auto;
	}

	.head .listing-subtitle {
		margin: 0;
	}

	.head .warning {
		margin-top: 0.75rem;
	}

	.hidden-line {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0 0.75rem;
	}

	.hidden-line > * {
		margin: 0;
	}

	.hidden-line button {
		min-height: 2.75rem;
	}

	/* Photos: a strip that scrolls sideways and snaps */
	.gallery {
		--photo-height: 13rem;
		display: flex;
		gap: 0.4rem;
		overflow-x: auto;
		scroll-snap-type: x mandatory;
		overscroll-behavior-x: contain;
		margin-inline: -0.75rem;
		/* Room for the focus ring: the scroll box clips everything outside it. */
		padding: 4px 0.75rem;
		margin-bottom: -4px;
		scroll-padding-inline: 0.75rem;
		scrollbar-width: thin;
	}

	.gallery .photo {
		/* Positioned, so the photo count tag sits on it and nothing inside
		   can escape the strip's clip and widen the page. */
		position: relative;
		flex: none;
		max-width: 85%;
		padding: 0;
		border: none;
		border-radius: var(--radius);
		background: var(--color-bg);
		scroll-snap-align: start;
		cursor: zoom-in;
	}

	/* Every photo the same 4:3 card, so the strip's width is known before
	   the photos load and nothing jumps; the viewer shows the whole photo. */
	.gallery :global(img) {
		display: block;
		height: var(--photo-height);
		aspect-ratio: 4 / 3;
		max-width: 100%;
		object-fit: cover;
		border-radius: var(--radius);
	}

	/* A drawing is shown whole: cut like a photo it would lose rooms. White,
	   whatever the colour scheme, since some are black lines on nothing. */
	.gallery .drawing {
		min-width: 9.75rem;
		background: var(--color-drawing);
	}

	.gallery .drawing :global(img),
	.drawing-missing {
		height: calc(var(--photo-height) - 2rem);
	}

	.gallery .drawing:has(.drawing-missing) {
		background: var(--color-surface);
	}

	.gallery .drawing .photo-count {
		position: static;
		margin: 0.25rem;
	}

	.drawing-missing {
		display: grid;
		place-content: center;
		width: 9.75rem;
		padding: 0.5rem;
		color: var(--color-text);
		font-size: 0.875rem;
	}

	.gallery .drawing :global(img) {
		width: auto;
		aspect-ratio: auto;
		margin-inline: auto;
		object-fit: contain;
	}

	.plan {
		display: block;
		width: 100%;
		padding: 0.5rem;
		border: 1px solid var(--color-border);
		border-radius: var(--radius);
		background: var(--color-drawing);
		cursor: zoom-in;
	}

	/* Its room is kept before it is there: its own shape when the strip has
	   shown it, else a square. */
	.plan :global(img) {
		display: block;
		width: min(100%, 28rem * var(--ratio, 1), var(--natural, 100%));
		aspect-ratio: var(--ratio, 1);
		margin-inline: auto;
		object-fit: contain;
	}

	.plan-links {
		margin: 0 0 0.75rem;
		padding: 0;
		list-style: none;
	}

	.plan-links a {
		display: inline-block;
		padding-block: 0.7rem;
	}

	.plan-letters dl {
		display: flex;
		flex-wrap: wrap;
		gap: 0 0.75rem;
		margin: 0.25rem 0 0.5rem;
		font-size: 0.875rem;
	}

	.plan-letters h4 {
		margin: 1rem 0 0;
		font-size: 1rem;
	}

	.plan-letters dl div {
		display: flex;
		gap: 0.25rem;
	}

	.plan-letters dt {
		flex: none;
		font-family: var(--font-label);
		font-weight: 600;
		letter-spacing: 0.06em;
	}

	.plan-letters dd {
		min-width: 0;
		margin: 0;
		overflow-wrap: anywhere;
		hyphens: auto;
	}

	.plan-box {
		margin-bottom: 0.75rem;
	}

	.plan-missing {
		padding: 0.75rem;
		border: 1px dashed var(--color-border);
		border-radius: var(--radius);
	}

	.plan-missing p {
		margin: 0 0 0.5rem;
	}

	.photo-count {
		position: absolute;
		left: 0.5rem;
		bottom: 0.5rem;
		display: inline-flex;
		align-items: center;
		max-width: calc(100% - 1rem);
		gap: 0.35rem;
		text-align: left;
		padding: 0.2rem 0.45rem;
		background: var(--color-surface);
		color: var(--color-text);
		border: 1px solid var(--color-keyline);
		border-radius: var(--radius);
		font-family: var(--font-label);
		font-size: 0.75rem;
		font-weight: 600;
		letter-spacing: 0.08em;
		text-transform: uppercase;
	}

	/* It goes with the photo it lies on, and comes back once that is home. */
	.photo-count {
		transition: opacity 120ms ease-out;
	}

	.photo:has(:global(img[data-lifted])) .photo-count {
		opacity: 0;
		transition-duration: 70ms;
	}

	.photo-count-n {
		font-family: var(--font-carbon);
		font-size: 0.9rem;
		font-weight: 700;
		letter-spacing: 0;
		color: var(--color-carbon);
	}

	.photo-count svg {
		flex: none;
		width: 0.7rem;
		height: 0.7rem;
		fill: none;
		stroke: currentColor;
		stroke-width: 1.5;
		stroke-linecap: round;
		stroke-linejoin: round;
	}

	/* In the photo viewer: a paper tag on the shell, the score in carbon on
	   paper (as on the key tag), the rent and the street sign beside it.
	   The tag takes what the buttons leave, and a long address gets two lines. */
	/* As tall as Save, so the photo stays put when Save becomes a stamp. */
	.photo-context {
		min-height: 2.75rem;
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		align-items: center;
		gap: 0.5rem 0.75rem;
	}

	/* Room for the score, the rent and the start of the address; with less than
	   that beside it (large text), Hide and Save go below. */
	.photo-tag {
		flex: 1 1 14rem;
		max-width: max-content;
		position: relative;
		display: flex;
		align-items: stretch;
		min-width: 0;
		margin: 0;
		background: var(--color-surface);
		color: var(--color-text);
		border: 1px solid var(--color-keyline);
		border-radius: var(--radius);
	}

	/* Carbon-large, as on the key tag's stub, set tight to keep the tag low. The
	   largest text on the smallest phone gives a little, so the rent still fits. */
	.photo-tag-score {
		display: grid;
		place-items: center;
		padding: 0 min(0.5rem, 3vw);
		border-right: 2px dashed var(--color-keyline);
		font-family: var(--font-carbon);
		font-size: min(1.9rem, 14vw);
		line-height: 1;
		font-weight: 700;
		font-variant-numeric: tabular-nums;
		color: var(--color-carbon);
	}

	/* With large text the address goes below the rent. */
	.photo-tag-text {
		display: flex;
		flex-wrap: wrap;
		align-content: center;
		min-width: 0;
	}

	/* The rent stays whole; the address gives way first. */
	.photo-tag-rent {
		align-self: center;
		flex: none;
		padding: 0.25rem 0 0.25rem min(0.6rem, 3vw);
		font-family: var(--font-carbon);
		font-size: 1rem;
		font-weight: 700;
		font-variant-numeric: tabular-nums;
		white-space: nowrap;
	}

	.photo-tag-name {
		flex: 1 1 6rem;
		align-self: center;
		min-width: 0;
		padding: 0.25rem min(0.6rem, 3vw);
		overflow: hidden;
		font-family: var(--font-label);
		font-size: 0.95rem;
		font-weight: 700;
		line-height: 1.2;
		letter-spacing: 0.04em;
		overflow-wrap: break-word;
		text-transform: uppercase;
		/* Two lines, so the street number is there too. */
		display: -webkit-box;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
		line-clamp: 2;
	}

	/* What can be done with the home. On a phone always a row of its own, so the
	   photo keeps its size whatever stands here. */
	.photo-acts {
		flex: none;
		display: flex;
		align-items: center;
		justify-content: flex-end;
		gap: 0.5rem min(1rem, 3vw);
		min-height: 2.75rem;
	}

	@media (max-width: 40rem) {
		.photo-acts {
			flex: 1 0 100%;
		}

		.photo-hide {
			margin-right: auto;
		}
	}

	.photo-hide {
		order: -1;
		flex: none;
		margin-block: 0;
	}

	.photo-hide button {
		min-width: 2.75rem;
		min-height: 2.75rem;
		padding-inline: 0.4rem;
		color: var(--color-shell-text);
		font-family: var(--font-label);
		font-size: 0.9rem;
		font-weight: 700;
		letter-spacing: 0.08em;
		text-decoration: none;
		text-transform: uppercase;
	}

	/* A form carries a bottom margin everywhere else; here it would lift Save
	   off the tag's line and make the row taller than the stamp that follows. */
	.photo-save {
		flex: none;
		margin: 0;
	}

	/* The feed's Save: an outlined bookmark, drawn in the shell's light text
	   so the photos stay the loudest thing on screen. */
	.photo-save .save-button {
		display: inline-flex;
		align-items: center;
		gap: 0.4rem;
		min-height: 2.75rem;
		padding: 0.3rem 0.75rem;
		background: transparent;
		color: var(--color-shell-text);
		border: 1px solid var(--color-shell-text);
		font-size: 0.9rem;
		letter-spacing: 0.08em;
	}

	.photo-save .save-button:active {
		background: color-mix(in srgb, var(--color-shell-text) 14%, transparent);
	}

	@media (hover: hover) {
		.photo-save .save-button:hover {
			background: color-mix(in srgb, var(--color-shell-text) 14%, transparent);
		}
	}

	/* On the shell, the stamp is drawn in the shell's own light text; an
	   ended application keeps the feed's red, lifted toward that text so it
	   reads on the dark ground. */
	.photo-status {
		flex: none;
		color: var(--color-shell-text);
	}

	.stamp.photo-status.ended {
		color: color-mix(in srgb, var(--color-error) 35%, var(--color-shell-text));
	}

	/* Wide screens: the tag and Save side by side under the photo, not at
	   opposite edges of the window. */
	@media (min-width: 48rem) {
		.photo-context {
			justify-content: center;
		}
	}

	/* A failed save is a warning slip across the row, as everywhere else. */
	.photo-save-failed {
		flex: 1 0 100%;
		margin: 0;
		font-size: 0.875rem;
	}

	/* The lower the phone's screen, the lower the photos: the tag's facts and
	   actions are what the page opens for. */
	@media (max-width: 39.99rem) {
		.gallery {
			--photo-height: clamp(6.5rem, 34svh - 8rem, 13rem);
		}
	}

	/* No photos: say so, with the dashed badge for missing data. */
	.no-photos {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.25rem 0.75rem;
		margin-bottom: 0;
	}

	.no-photos span {
		display: inline-block;
		padding: 0.15rem 0.45rem;
		border: 1px dashed var(--color-border);
		border-radius: var(--radius);
		color: var(--color-muted);
		font-family: var(--font-label);
		font-size: 0.8rem;
		letter-spacing: 0.08em;
		text-transform: uppercase;
	}

	@media (hover: hover) {
		/* Eased: a photo may land here, from full size, under the pointer. */
		.gallery .photo :global(img) {
			transition: opacity 150ms ease-out;
		}

		.gallery .photo:hover :global(img) {
			opacity: 0.88;
		}
	}

	/* The key tag: a little larger than on the feed, the same parts */
	.tag {
		--stub: 5.25rem;
		--hole-y: 3.35rem;
	}

	/* The score hangs at the top, level with the hole, so it stays under the
	   pointer when the breakdown makes the tag taller. */
	.tag button.stub {
		justify-content: flex-start;
		padding-top: 1.1rem;
	}

	.tag .stub-score {
		font-size: 2rem;
	}

	.tag .coupon-body {
		padding: 0.7rem 0.85rem 0.6rem;
	}

	.tag .fact-boxes {
		margin-top: 0;
	}

	.tag .fact-boxes dd {
		font-size: 1.2rem;
	}

	/* The word, not a figure: at the figures' size it runs out of its box. */
	.tag .fact-boxes .missing dd {
		font-size: 0.75rem;
		letter-spacing: 0.04em;
	}

	/* Labels may wrap here: the boxes share the width with a wider stub */
	.tag .fact-boxes dt {
		white-space: normal;
	}

	.tag .stamps {
		margin: 0 0 0.6rem;
	}

	/* What the home costs in all: as plain as the rent above it. */
	.tag .coupon-cost a {
		color: var(--color-text);
		font-weight: 700;
	}

	/* Two groups with a little air between them, and none lost inside. */
	.tag-group {
		margin-top: 0.4rem;
	}

	.tag .coupon-meta {
		margin-top: 0.15rem;
	}

	.tag .tag-group .coupon-meta:first-child {
		margin-top: 0;
	}

	/* A let that ends can rule the home out: as loud as the last day. */
	.tag .limited {
		color: var(--color-text);
		font-weight: 700;
	}

	/* News beside the fact it changed; the whole line leads to the list of changes. */
	.change-note a {
		display: inline-block;
		position: relative;
		z-index: 1;
		min-height: 2.75rem;
		padding-block: 0.7rem;
		color: var(--color-text);
	}

	.change-note .box-label {
		margin-right: 0.3rem;
		color: inherit;
	}

	.tag .coupon-meta.kind {
		color: var(--color-text);
	}

	/* Each fact stays whole when it fits on a line. The dot before it is cut off with
	   the margin where the fact begins a line, so none hangs at an end. */
	.tag .kind {
		--dot: 0.9em;
		display: flex;
		flex-wrap: wrap;
		margin-left: calc(-1 * var(--dot));
		clip-path: inset(0 0 0 var(--dot));
	}

	.kind span {
		position: relative;
		padding-left: var(--dot);
	}

	.kind span::before {
		position: absolute;
		left: 0;
		width: var(--dot);
		text-align: center;
		content: '·';
	}

	.time-hint {
		margin: 0;
	}

	/* Clear of the phone's tabs when it is scrolled to. */
	#tag-status {
		scroll-margin-bottom: calc(var(--dock) + 0.5rem);
	}

	.steps-ask {
		padding: 0;
		font-weight: 700;
	}

	.steps-hint {
		margin: 0 0 0.6rem;
	}

	.enter-saves {
		margin: 0;
	}

	.enter-saves:empty {
		display: none;
	}

	.more-endings summary,
	.day summary {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		min-height: 2.75rem;
		font-size: 0.95rem;
		cursor: pointer;
	}

	/* The chevron at the far end, as on every other fold on the page (Fold.svelte). */
	.more-endings summary::before,
	.day summary::before {
		grid-area: 1 / 2;
	}

	/* A row each, tall enough for a thumb: as `.tap` they would overlap. */
	.status-link {
		margin: 0;
	}

	.status-link a {
		display: inline-flex;
		align-items: center;
		min-height: 2.75rem;
	}

	.way-back {
		margin: 0 0 0.5rem;
	}

	.way-back button {
		display: inline-flex;
		align-items: center;
		gap: 0.4rem;
		min-height: 2.75rem;
	}

	.way-back svg {
		width: 0.8rem;
		height: 0.8rem;
		fill: none;
		stroke: currentColor;
		stroke-width: 1.75;
		stroke-linecap: round;
		stroke-linejoin: round;
	}

	.going-on {
		margin-top: 0.75rem;
		padding-top: 0.75rem;
		border-top: 2px dashed var(--color-keyline);
	}

	.going-on.leads {
		margin: 0 0 0.75rem;
		padding: 0 0 0.75rem;
		border-top: 0;
		border-bottom: 2px dashed var(--color-keyline);
	}

	/* Its own row, or the message is squeezed on a small phone. */
	.undo-slip .to-list {
		grid-row: 2;
		grid-column: 1;
		display: inline-flex;
		align-items: center;
		min-height: 2.75rem;
		font-weight: 700;
	}

	.status-mark {
		display: inline-flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.1rem 0.5rem;
	}

	@container tag (max-width: 22rem) {
		.tag .fact-boxes .missing dd {
			padding-inline: 0.15rem;
			letter-spacing: 0;
		}
	}

	/* One full-width button on a phone; in the row where there is room. */
	.write-button {
		flex: 1 1 100%;
		min-width: 0;
		min-height: 2.75rem;
		padding-inline: 0.5rem;
		margin-top: 0.25rem;
	}

	@container tag (min-width: 34rem) {
		.write-button {
			flex: none;
			margin-top: 0;
			padding-inline: 1rem;
		}
	}

	a.register {
		display: flex;
		align-items: center;
		justify-content: center;
		justify-self: stretch;
		text-align: center;
	}

	/* A queue home's question, warnings and notes take the tag's whole width. */
	.queue-before,
	.queue-full {
		flex-basis: 100%;
		min-width: 0;
	}

	.queue-before p {
		margin: 0.35rem 0 0;
	}

	.queue-links {
		display: flex;
		flex-wrap: wrap;
		gap: 0 1.25rem;
	}

	p.queue-full {
		margin: 0.5rem 0 0;
	}

	p.queue-full:empty {
		margin: 0;
	}

	/* An outward arrow after a button that opens another site. */
	.leaves {
		width: 0.75em;
		height: 0.75em;
		margin-left: 0.35em;
		fill: none;
		stroke: currentColor;
		stroke-width: 1.5;
	}

	.listing-dock a.register {
		container-type: inline-size;
		flex-direction: column;
		gap: 0;
		line-height: 1.15;
	}

	.dock-as {
		font-size: 0.8em;
		font-weight: 400;
	}

	/* With large text on a narrow phone, the bar keeps only what the button does. */
	@container (max-width: 8em) {
		.dock-as,
		.listing-dock .leaves {
			display: none;
		}
	}

	/* Only "More" is left there. */
	.compact .coupon-foot {
		margin-top: 0;
		padding-top: 0;
		border-top: none;
	}

	/* Beside the type and the date, when nothing more stands under them. */
	.compact .coupon-body:has(.kind:last-child):not(:has(.score-why, .change-note)) {
		.kind {
			margin-right: 4.5rem;
			min-height: 2.4rem;
		}

		.coupon-actions {
			flex: none;
			margin-top: -2.9rem;
		}
	}

	.coupon-foot .error {
		margin: 0.5rem 0 0;
	}

	/* The one date that costs them the home if it is missed. */
	.tag .closes {
		color: var(--color-text);
		font-weight: 700;
	}

	.tag .closes .stamp {
		margin-left: 0.35rem;
	}

	.closes::first-letter {
		text-transform: uppercase;
	}

	.score-why {
		margin-top: 0.5rem;
	}

	.score-why .breakdown {
		font-size: 0.9rem;
		gap: 0.35rem 0.5rem;
	}

	/* Small enough that the three columns fit a 320px screen */
	.score-why .breakdown .badge {
		padding-inline: 0.3rem;
		font-size: 0.75rem;
	}

	.score-why .hint {
		display: block;
		font-size: 0.8rem;
	}

	/* Under its factor, across all three columns */
	.score-why .reason {
		grid-column: 1 / -1;
		margin: -0.2rem 0 0.2rem;
		overflow-wrap: anywhere;
	}

	.score-why .reason q {
		display: block;
		font-style: italic;
	}

	.reason-photos {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.4rem;
		margin-top: 0.3rem;
	}

	/* Numbers to tap: they open the photos the rating rests on */
	.reason-photos button {
		min-width: 2.75rem;
		min-height: 2.75rem;
		padding: 0;
		font-family: var(--font-carbon);
		font-size: 1rem;
		letter-spacing: 0;
	}

	/* Enlarged text (200% on a phone): the score moves above the facts, which
	   stack, and a factor's name takes its own line. The limits are in rem, so
	   they follow the text size and not only the screen. */
	@container tag (max-width: 15rem) {
		.coupon.tag {
			--hole-y: 2rem;
			grid-template-columns: minmax(0, 1fr);
		}

		.tag button.stub {
			align-items: flex-start;
			padding: 0.75rem 0.85rem 0.6rem 2.25rem;
			border-right: none;
			border-bottom: 2px dashed var(--color-keyline);
		}

		.tag .fact-boxes {
			grid-template-columns: minmax(0, 1fr);
		}

		.tag .fact-boxes div {
			border-right: none;
		}

		.tag .fact-boxes div + div {
			border-top: 1px solid var(--color-keyline);
		}

		.score-why .breakdown {
			grid-template-columns: auto minmax(0, 1fr);
		}

		.score-why .breakdown li > span:first-child {
			grid-column: 1 / -1;
		}

		.source-links {
			flex-direction: column;
		}
	}

	.status-part {
		container: status / inline-size;
	}

	/* Enlarged text: the steps stand in a column, each name beside its circle. */
	@container status (max-width: 13rem) {
		.steps {
			grid-template-columns: minmax(0, 1fr);
		}

		.steps li + li::before {
			display: none;
		}

		.steps .step {
			grid-template-columns: auto minmax(0, 1fr);
			align-items: center;
			justify-items: start;
			text-align: left;
		}
	}

	.amounts {
		container-type: inline-size;
	}

	/* Enlarged text: the amount may break after the figure, and a long name inside a word. */
	@container (max-width: 13rem) {
		.amounts .cost-table td {
			padding-left: 0.5rem;
			white-space: normal;
		}

		.amounts .cost-table th {
			overflow-wrap: anywhere;
			hyphens: auto;
		}
	}

	.score-why li.off > span {
		color: var(--color-muted);
	}

	.score-why p {
		margin: 0.5rem 0 0;
	}

	.coupon-foot {
		margin-top: 0.5rem;
		padding-top: 0.45rem;
		border-top: 1px dashed var(--color-keyline);
	}

	.source-links {
		display: flex;
		flex-wrap: wrap;
		gap: 0.1rem 1rem;
		list-style: none;
		margin: 0.35rem 0 0;
		padding: 0;
	}

	.source-links li {
		margin: 0;
	}

	/* "In the queue since", for a landlord a member queues with (spec 7.14) */
	.queue-line {
		margin: 0.45rem 0 0;
	}

	.source-links a {
		display: inline-block;
		padding-block: 0.7rem;
		margin-block: -0.55rem;
		font-weight: 500;
	}

	.sheet {
		background: var(--color-surface);
		border: 1px solid var(--color-border);
		border-radius: var(--radius);
	}

	/* Also the parts that Fold and SummaryNote draw. */
	.sheet :global(.part) {
		margin: 0;
		padding: 1rem;
	}

	.sheet :global(.part.fold) {
		padding-block: 0.75rem;
	}

	/* The area's tables follow their own width (AboutArea.svelte). */
	.area {
		container-type: inline-size;
	}

	.sheet :global(.part + .part) {
		border-top: 2px dashed var(--color-keyline);
	}

	/* Folds in a row are one list: a thin rule between them, not a tear. */
	.sheet :global(.fold + .fold) {
		border-top: 1px solid var(--color-border);
	}

	.part-head {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 0.5rem;
		margin-bottom: 0.6rem;
	}

	.part-head.quiet {
		margin-bottom: 0;
	}

	.part-head.quiet :global(.save-status) {
		min-height: 0;
	}

	.part-head h3 {
		margin: 0;
	}

	.part-head :global(.save-status) {
		margin: 0;
	}

	.part h3 {
		margin: 0 0 0.6rem;
		font-size: 1.05rem;
	}

	.sheet :global(.part h3) {
		font-family: var(--font-label);
		font-weight: 700;
		letter-spacing: 0.04em;
		text-transform: uppercase;
	}

	/* The suggestions are filled in on the page, so the field needs scripts. */
	@media (scripting: none) {
		.sheet :global(.reply-part) {
			display: none;
		}
	}

	.status-form {
		gap: 0;
		margin: 0;
	}

	.status-form details > :global(* + *) {
		margin-top: 0.4rem;
	}

	.confirm-step {
		display: grid;
		gap: 0.6rem;
		margin-top: 0.75rem;
	}

	.confirm-actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem 1rem;
	}

	.answer-hint {
		max-width: 65ch;
		margin: 0;
	}

	.answer-day {
		min-height: 2.75rem;
		text-align: left;
		font-weight: 700;
		color: var(--color-text);
	}

	.answer-day.pressing {
		color: var(--color-error);
	}

	.notes {
		margin-top: 0;
	}

	/* A note the member was brought to: tinted, with its stamp. */
	.notes li[data-new] {
		background: color-mix(in srgb, var(--color-keyline) 10%, transparent);
		padding-inline: 0.5rem;
	}

	.notes li:focus {
		outline: 1px dashed var(--color-keyline);
		outline-offset: 2px;
	}

	.note-form {
		margin: 0.75rem 0 0;
		gap: 0.5rem;
	}

	.note-actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.25rem 1rem;
	}

	/* Needs scripts, like the field it leads to. */
	@media (scripting: none) {
		.note-actions .link {
			display: none;
		}
	}

	.note-form button {
		justify-self: start;
		min-height: 2.75rem;
	}

	.description {
		margin: 0;
		max-width: 65ch;
		line-height: 1.55;
	}

	/* Facts: a ruled grid of small boxes, two across on a phone */
	.facts {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(7rem, 1fr));
		column-gap: 1rem;
		margin: 0;
	}

	.facts div {
		padding: 0.35rem 0 0.4rem;
		border-bottom: 1px solid var(--color-border);
		min-width: 0;
	}

	.facts dt {
		display: block;
	}

	.facts dd {
		margin: 0.1rem 0 0;
	}

	.changes-title {
		margin: 0.9rem 0 0.2rem;
	}

	.changes-list {
		container-type: inline-size;
	}

	/* The days in a column of their own, as wide as the longest ("27 dec. 2025"). */
	.changes {
		display: grid;
		grid-template-columns: max-content minmax(0, 1fr);
		column-gap: 0.75rem;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.changes li {
		display: grid;
		grid-column: 1 / -1;
		grid-template-columns: subgrid;
		padding: 0.2rem 0;
	}

	/* Little room, as with large text on a phone: the day above its line. */
	@container (max-width: 14rem) {
		.changes li {
			display: block;
		}

		.changes li > span {
			display: block;
		}
	}

	/* Tall enough to see the streets around it, short enough to scroll past. */
	.place-map {
		height: 15rem;
	}

	.position-note,
	.places-outside {
		margin: 0.4rem 0 0;
	}

	/* A whole row to tap, as the links below it. */
	.position-action {
		min-height: 2.75rem;
		/* Below the top bar and above what floats at the bottom. */
		scroll-margin-block: 5rem calc(var(--dock) + 1rem);
	}

	.position-action[aria-disabled='true'] {
		opacity: 0.5;
		cursor: default;
	}

	/* The card's own padding is the space above its first line. */
	.position-removed {
		margin-top: 0;
	}

	/* A licence line: there to be found, not to compete with the actions. */
	.position-credit {
		margin: 0.6rem 0 0;
	}

	.position-credit a {
		display: inline-flex;
		align-items: center;
		min-height: 2.75rem;
		color: inherit;
	}

	.places-outside button {
		min-height: 2.75rem;
		text-align: left;
	}

	.amounts > p:last-child {
		margin-bottom: 0;
	}

	/* The two links stand on a line each on a phone, each with a thumb's room of
	   its own: as `.tap` alone their areas would reach into each other's text. */
	.tag .coupon-cost {
		gap: 0 0.6rem;
		margin-top: 0;
	}

	.tag .coupon-cost .tap {
		display: inline-flex;
		align-items: center;
		min-height: 2.75rem;
		margin-block: 0;
		padding-block: 0;
	}

	.not-said {
		margin: 0.6rem 0 0;
	}

	/* On a phone the slip hangs under the top bar: at the bottom it would lie on
	   the button that comes next after saving. */
	@media (max-width: 39.99rem) {
		.undo-slip.high {
			top: calc(var(--app-tabs-height) + 0.75rem);
			bottom: auto;
		}
	}

	/* Wide: the tag and the next step stay in view beside the rows. */
	@media (min-width: 64rem) {
		.listing-page {
			grid-template-columns: minmax(0, 1fr) minmax(0, 25rem);
			column-gap: 1.5rem;
		}

		.listing-page > * {
			grid-column: 1;
		}

		.listing-page > .side {
			grid-column: 2;
			grid-row: 1 / span 12;
			align-self: start;
			margin-top: 0;
			position: sticky;
			/* Taller than the window: it scrolls with the page until its last button is seen. */
			top: min(calc(var(--app-tabs-height) + 0.75rem), calc(100dvh - var(--side-height) - 0.75rem));
		}

		.head-photo,
		.row-strip {
			display: none;
		}

		/* Flush with the column, with just room for the focus ring. */
		.gallery {
			margin-inline: -4px;
			padding-inline: 4px;
			--photo-height: 15rem;
			scroll-padding-inline: 4px;
		}
	}

	/* It names the household's furniture, as long as a member wrote it. */
	.room-estimate {
		overflow-wrap: anywhere;
	}
</style>
