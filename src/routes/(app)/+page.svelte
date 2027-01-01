<script lang="ts">
	import AiMark from '#lib/ai-work/AiMark.svelte';
	import { todayIn } from '#lib/queues.ts';
	import { onMount, tick, untrack } from 'svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import { enhance } from '$app/forms';
	import { afterNavigate, goto, replaceState } from '$app/navigation';
	import { browser } from '$app/env';
	import { resolve } from '$app/paths';
	import { unread } from '#lib/notifications/unread.svelte.ts';
	import { page } from '$app/state';
	import { newOnArrival } from '#lib/listings/acted-on.svelte.ts';
	import { roomsOutsideWish, wishesText } from '#lib/listings/wishes-text.ts';
	import { homesAhead } from '#lib/instant/instant.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { lettingOf } from '#lib/letting.ts';
	import {
		factorHint,
		factorLabel,
		daysUntil,
		formatNumber,
		formatShortDate,
		formatShortDateTime,
		formatTime,
		listingName,
		sourceLabel,
		sourceText,
		statusText,
		typeLabel
	} from '#lib/listings/labels.ts';
	import {
		autoHidden,
		changedWeights,
		closing,
		compareFeedItems,
		filtersFromUrl,
		filtersToUrl,
		hasEnded,
		hasFilters,
		inFeedView,
		newSince,
		NO_FILTERS,
		panelFilterCount,
		parseNewIds,
		verdict,
		type FeedFilters,
		type FeedItem,
		type FeedLayout,
		type FeedView
	} from '#lib/listings/feed.ts';
	import ListingTag from '#lib/listings/ListingTag.svelte';
	import {
		listingChanges,
		setHidden,
		setStatus,
		statusStep,
		undoTold,
		withChanges,
		type StatusTold
	} from '#lib/listings/listing-changes.ts';
	import {
		chipText,
		EMPTY_QUERY,
		hasQuery,
		MAX_SEARCH_CHARS,
		metaFromUrl,
		queryChips,
		queryFromUrl,
		queryMatch,
		queryNarrows,
		queryToUrl,
		ruleQuery,
		searchText,
		sortItems,
		withChipText,
		withLimit,
		withoutChip,
		type EditableChip,
		type FeedQuery,
		type QueryChip,
		type SearchReader
	} from '#lib/listings/feed-search.ts';
	import {
		chipLabel,
		chipUnit,
		chipValueLabel,
		joinList,
		labelParts,
		sortLabel,
		unstatedText
	} from '#lib/listings/search-chips.ts';
	import { Autosave } from '#lib/autosave/autosave.svelte.ts';
	import SaveState from '#lib/autosave/SaveState.svelte';
	import { WEIGHT_FIELDS, type Weights } from '#lib/preferences.ts';
	import { FACTORS, scoreListing, type Factor } from '#lib/scoring.ts';
	import { MediaQuery } from 'svelte/reactivity';
	import { draggableSheet } from '#lib/sheet/drag.ts';
	import Grip from '#lib/sheet/Grip.svelte';
	import { monthlyCost } from '#lib/costs.ts';
	import { listingHasPosition } from '#lib/map/pins.ts';
	import { areasNeedFetch } from '#lib/area.ts';
	import { areaRefresh } from '#lib/listings/area-refresh.svelte.ts';
	import { closeUp } from '#lib/motion/close-up.ts';
	import { travellingMark } from '#lib/motion/tab-mark.ts';
	import { swipeHintDue } from '#lib/listings/swipe-hint.ts';
	import ViewingSlip from '#lib/viewing/ViewingSlip.svelte';
	import QueueAskSlip from '#lib/listings/QueueAskSlip.svelte';
	import PullToRefresh from '#lib/pull/PullToRefresh.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	// The listings as the member has left them: a save, a status or a hide shows
	// at the tap, before the server has answered.
	let listings = $derived(data.listings.map(withChanges));
	const byQueue = (listing: FeedItem['listing']) =>
		lettingOf(
			listing.contract_type,
			listing.sources.map((s) => s.source)
		) === 'queue';
	/** Queue homes the member may have been sent off to register interest for. */
	let toRegister = $derived(
		listings.filter(
			(listing) =>
				byQueue(listing) &&
				!listing.notInterested &&
				(listing.status === 'new' || listing.status === 'saved')
		)
	);

	// The sliders start from the saved weights; moving one re-ranks at once,
	// and letting go of it keeps the new weights for next time. The feed is
	// already up to date, so a save reloads nothing.
	let weights = $state<Weights>(
		untrack(() => {
			const p = data.preferences;
			return {
				weight_price: p.weight_price,
				weight_size: p.weight_size,
				weight_freshness: p.weight_freshness,
				weight_condition: p.weight_condition,
				weight_outdoor: p.weight_outdoor,
				weight_distance: p.weight_distance,
				weight_move_in: p.weight_move_in,
				weight_commute: p.weight_commute
			};
		})
	);
	const weightsSave = new Autosave({ refresh: false });

	/**
	 * The query in the address bar. `replaceState` leaves `page.url` as it was
	 * when the page loaded, also on the browser's way back to it.
	 */
	const shownParams = () => (page.shallow?.url ?? page.url).searchParams;

	// Filters live in the URL, so a reload or the way back from a listing keeps them.
	let filters = $state<FeedFilters>(untrack(() => filtersFromUrl(shownParams())));

	// The search in plain words (issue #155): the text last searched, the
	// filters it gave, what it could not use and who read it. All of it lives
	// in the URL like the other filters, so the way back from a listing and a
	// link to the other member keep it. The field itself empties after a
	// search; "Ändra" puts the text back.
	const initialMeta = untrack(() => metaFromUrl(shownParams()));
	let query = $state<FeedQuery>(untrack(() => queryFromUrl(shownParams())));
	let searchInput = $state('');
	let searchedText = $state(untrack(() => searchText(shownParams())));
	let unused = $state<string[]>(initialMeta.unused);
	let searchBy = $state<SearchReader | null>(initialMeta.by);
	// Listings that do not state a searched value (rent, balcony) are left
	// out but counted; this shows them, marked.
	let showUnstated = $state(initialMeta.showUnstated);
	let searching = $state(false);
	// False when the last search gave no filter at all.
	let searchFound = $state(true);
	// Words with one wrong letter, and the street or place they were read as.
	let guessed = $state<{ from: string; to: string }[]>([]);
	// What the status region says: set only when the member does something,
	// so a slider or a new listing never makes a screen reader talk.
	let status = $state('');

	let filtering = $derived(hasFilters(filters) || hasQuery(query));
	$effect(() => {
		const next = queryToUrl(
			filtersToUrl(
				untrack(() => shownParams()),
				filters
			),
			query,
			searchedText,
			{ by: searchBy, unused, showUnstated }
		);
		// Nothing but the filters is read here: a replace gives the page a new
		// URL and state, and reading those would run this again and again.
		untrack(() => {
			const search = next.toString();
			if (search === shownParams().toString()) return;
			const url = `${resolve('/(app)')}${search ? `?${search}` : ''}`;
			// Only the query changes; the path above comes from resolve().
			// eslint-disable-next-line svelte/no-navigation-without-resolve
			void replaceState(url, page.state);
		});
	});

	// The household's own homes are a page of their own (spec 7.3): only their
	// map is here, and its way back to a list leads there.
	$effect(() => {
		if (filters.view === 'saved' && filters.layout === 'list')
			void goto(resolve('/(app)/ongoing'), { replaceState: true });
	});

	// A link or a tab to the feed from the feed itself: the page stays, and
	// takes its filters from the new address.
	afterNavigate(({ from, to, type }) => {
		if (type === 'enter' || from?.route.id !== '/(app)' || !to) return;
		const params = to.url.searchParams;
		filters = filtersFromUrl(params);
		query = queryFromUrl(params);
		searchedText = searchText(params);
		const meta = metaFromUrl(params);
		unused = meta.unused;
		searchBy = meta.by;
		showUnstated = meta.showUnstated;
		for (const id of parseNewIds(params.get('new'))) alertIds.add(id);
	});

	// The ids whose text has the search's words. The words are matched on the
	// server, where the listing text is: a new search brings its matches, and
	// the feed's load matches the words in the URL on a reload. Null when
	// neither has these words; they then filter nothing.
	let searchMatches = $state<{ key: string; ids: Set<string> } | null>(null);
	let wordMatches = $derived.by(() => {
		const key = query.words.join(' ');
		if (!key) return null;
		if (searchMatches?.key === key) return searchMatches.ids;
		if (data.wordsKey === key && data.wordMatches) return new Set(data.wordMatches);
		return null;
	});
	let wordsUnmatched = $derived(!searching && query.words.length > 0 && wordMatches === null);
	// Words no listing mentions (a typo, a made-up word) would empty the feed
	// with no reason given: they are shown, but they do not filter.
	let wordsNone = $derived(!searching && wordMatches !== null && wordMatches.size === 0);
	let activeWords = $derived(wordsNone ? null : wordMatches);

	// Every filter in force is a chip, whether the search or the Filter panel
	// set it, so there is one place to see and undo them. The order is a chip
	// of its own: it sorts, it does not filter.
	type ChipKey = Exclude<QueryChip, 'sort'> | 'source' | 'panel-type' | 'furniture';
	let chips = $derived<ChipKey[]>([
		...(filters.type ? (['panel-type'] as const) : []),
		...(filters.source ? (['source'] as const) : []),
		...(filters.furniture ? (['furniture'] as const) : []),
		...queryChips(query).filter((chip): chip is Exclude<QueryChip, 'sort'> => chip !== 'sort')
	]);

	function labelFor(chip: ChipKey): string {
		if (chip === 'source') return m.feed_search_source({ source: sourceText(filters.source) });
		if (chip === 'furniture') return m.room_filter_chip();
		if (chip === 'panel-type') return filters.type ? typeLabel[filters.type]() : '';
		return chipLabel(query, chip);
	}

	/** The search and filters without one chip. */
	function without(chip: ChipKey): { query: FeedQuery; filters: FeedFilters } {
		if (chip === 'source') return { query, filters: { ...filters, source: '' } };
		if (chip === 'furniture') return { query, filters: { ...filters, furniture: false } };
		if (chip === 'panel-type') return { query, filters: { ...filters, type: '' } };
		return { query: withoutChip(query, chip), filters };
	}

	const EDITABLE: readonly ChipKey[] = ['rooms', 'rent', 'size'];
	const editable = (chip: ChipKey): chip is EditableChip =>
		EDITABLE.includes(chip) && chipText(query, chip as QueryChip) !== '';

	function provenance(by: SearchReader | null): string {
		return by === 'ai'
			? m.feed_search_check()
			: by === 'off'
				? m.feed_search_by_rules()
				: by === 'failed'
					? m.feed_search_by_failed()
					: '';
	}

	let guessText = $derived(
		guessed.map(({ from, to }) => m.feed_search_guessed({ from, to })).join(' ')
	);

	async function search(text: string) {
		text = text.trim().slice(0, MAX_SEARCH_CHARS);
		if (!text || searching) return;
		searching = true;
		status = m.feed_search_searching();
		let answer: {
			query: FeedQuery;
			unused: string[];
			by: SearchReader;
			wordMatches?: string[] | null;
			guessed?: { from: string; to: string }[];
		};
		try {
			const response = await fetch(resolve('/(app)/listings/search'), {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ q: text })
			});
			if (!response.ok) throw new Error(`HTTP ${response.status}`);
			answer = (await response.json()) as typeof answer;
		} catch {
			// Offline or a failed answer: the same rules the server falls back to.
			answer = { ...ruleQuery(text), by: 'failed' };
		} finally {
			searching = false;
		}
		// One type is the Filter panel's type, so there is one type filter, not
		// two that can contradict; several types stay with the search.
		let next = answer.query;
		if (next.types.length === 1) {
			filters = { ...filters, type: next.types[0] };
			next = { ...next, types: [] };
		} else if (next.types.length > 1) {
			filters = { ...filters, type: '' };
		}
		const found = hasQuery(next) || answer.query.types.length > 0;
		searchFound = found;
		searchedText = text;
		// The text stays in the field when it gave nothing, to be written again.
		searchInput = found ? '' : text;
		query = next;
		unused = answer.unused;
		guessed = answer.guessed ?? [];
		searchBy = answer.by;
		showUnstated = false;
		searchMatches = answer.wordMatches
			? { key: answer.query.words.join(' '), ids: new Set(answer.wordMatches) }
			: null;
		if (found) remember(text);
		await tick();
		status = found
			? `${guessText} ${resultText()} ${answer.by === 'ai' ? m.feed_search_by_ai() : provenance(answer.by)}`
			: m.feed_search_nothing();
	}

	let chipList = $state<HTMLUListElement>();
	let searchField = $state<HTMLInputElement>();

	/** Says how many listings are left, and keeps keyboard focus in the search. */
	async function changed(focusIndex: number) {
		if (!hasQuery(query)) endSearch();
		await tick();
		status = filtering ? resultText() : m.feed_search_cleared();
		const left = chipList?.querySelectorAll<HTMLButtonElement>('[data-chip-remove]') ?? [];
		(left[Math.min(focusIndex, left.length - 1)] ?? searchField)?.focus();
	}

	/** Removes a chip; focus moves to the chip that took its place, or the field. */
	function removeChip(chip: ChipKey) {
		const index = chips.indexOf(chip);
		const next = without(chip);
		query = next.query;
		filters = next.filters;
		void changed(index);
	}

	/** The panel's type replaces the search's, so the two never contradict. */
	function typeChosen() {
		if (filters.type && query.types.length > 0) {
			query = withoutChip(query, 'types');
			if (!hasQuery(query)) endSearch();
		}
	}

	// The panel's own limits, on the same numbers as the search's: a chip shows either.
	const LIMITS: { key: EditableChip; label: () => string; example: number }[] = [
		{ key: 'rent', label: () => m.feed_filter_rent(), example: 9000 },
		{ key: 'rooms', label: () => m.feed_filter_rooms(), example: 2 },
		{ key: 'size', label: () => m.feed_filter_size(), example: 50 }
	];
	/** What was typed in a limit's field and could not be read, kept there to be corrected. */
	let limitErrors = $state<Partial<Record<EditableChip, string>>>({});
	function limitText(key: EditableChip): string {
		const value = { rent: query.rentMax, rooms: query.roomsMin, size: query.sizeMin }[key];
		return value === null ? '' : formatNumber(value);
	}

	async function limitTyped(key: EditableChip, field: HTMLInputElement) {
		const next = withLimit(query, key, field.value);
		limitErrors[key] = next ? undefined : field.value;
		if (!next) return;
		query = next;
		if (!hasQuery(query)) endSearch();
		await tick();
		// "9.000 kr" is written as the app writes it, also when the number is the same.
		field.value = limitText(key);
	}

	/** Forgets the search, its text and notes; the panel's filters stay. */
	function endSearch() {
		query = EMPTY_QUERY;
		searchedText = '';
		unused = [];
		guessed = [];
		searchBy = null;
		searchMatches = null;
		showUnstated = false;
		searchFound = true;
	}

	/** "Ändra": the last search back in the field, to change and send again. */
	async function editSearch() {
		searchInput = searchedText;
		await tick();
		searchField?.focus();
	}

	// A chip's number changed in place (F19): rent, size or rooms.
	let editing = $state<EditableChip | null>(null);
	let editValue = $state('');
	// Said under the chip when what was typed is not a number.
	let editError = $state('');
	let editInput = $state<HTMLInputElement>();

	async function startEdit(chip: EditableChip) {
		editing = chip;
		editError = '';
		editValue = chipText(query, chip);
		await tick();
		editInput?.focus();
		editInput?.select();
	}

	/**
	 * Enter and blur apply the number, Escape keeps the old one. Focus goes
	 * back to the tag after a key, not after a tap that moved it elsewhere.
	 * Enter on something that is not a number keeps the field open and says
	 * why; leaving the field then keeps the old value and says so too.
	 */
	async function endEdit(apply: boolean, refocus: boolean) {
		const chip = editing;
		if (!chip) return;
		const next = apply && editValue.trim() !== '' ? withChipText(query, chip, editValue) : query;
		if (next === null) {
			editError = m.feed_search_edit_invalid();
			status = editError;
			if (refocus) return;
		}
		editing = null;
		editError = '';
		if (next) query = next;
		await tick();
		if (refocus) chipList?.querySelector<HTMLButtonElement>(`[data-chip-edit="${chip}"]`)?.focus();
		if (apply && next) status = resultText();
	}

	// The help under the field (F13, F14, F20): the last searches, a few to
	// try and what the search can read. Shown while the empty field has focus
	// and no search is in force; Escape puts it away.
	const RECENT_KEY = 'feed-recent-searches';
	let recent = $state<string[]>([]);
	let focusWithin = $state(false);
	let helpDismissed = $state(false);
	let helpOpen = $derived(
		focusWithin && !helpDismissed && !searching && !searchInput.trim() && !hasQuery(query)
	);
	const examples = [
		() => m.feed_search_example_1(),
		() => m.feed_search_example_2(),
		() => m.feed_search_example_3()
	];

	function remember(text: string) {
		recent = [text, ...recent.filter((other) => other !== text)].slice(0, 3);
		try {
			localStorage.setItem(RECENT_KEY, JSON.stringify(recent));
		} catch {
			// Private mode: the list lasts for this page only.
		}
	}

	onMount(() => {
		try {
			const saved: unknown = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]');
			if (Array.isArray(saved))
				recent = saved.filter((text): text is string => typeof text === 'string').slice(0, 3);
		} catch {
			recent = [];
		}
	});

	let searchBox = $state<HTMLDivElement>();

	// The help opens when the field is tapped or clicked, or on ArrowDown; a
	// keyboard passing through on Tab is not stopped by its suggestions.
	let pointerFocus = false;

	function focusIn(event: FocusEvent) {
		if (!focusWithin && event.target === searchField) helpDismissed = !pointerFocus;
		pointerFocus = false;
		focusWithin = true;
	}

	async function openHelp() {
		helpDismissed = false;
		await tick();
		searchBox?.querySelector<HTMLButtonElement>('.search-suggestion')?.focus();
	}

	/** Up and down move between the suggestions; Escape goes back to the field. */
	function helpKeydown(event: KeyboardEvent) {
		const buttons = [...(searchBox?.querySelectorAll<HTMLElement>('.search-suggestion') ?? [])];
		const index = buttons.indexOf(event.target as HTMLElement);
		if (index === -1) return;
		if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
			event.preventDefault();
			const step = event.key === 'ArrowDown' ? 1 : -1;
			if (index + step < 0) searchField?.focus();
			else buttons[Math.min(index + step, buttons.length - 1)]?.focus();
		} else if (event.key === 'Escape') {
			event.preventDefault();
			helpDismissed = true;
			searchField?.focus();
		}
	}

	// A short wait, so a tap on a suggestion lands before the help closes.
	function focusOut() {
		setTimeout(() => {
			focusWithin = Boolean(searchBox?.contains(document.activeElement));
		}, 120);
	}

	async function suggest(text: string) {
		// The suggestions go away. A keyboard goes back to the field; after a tap
		// that would only open the phone's keyboard over the answer.
		const byKeyboard = document.activeElement?.matches(':focus-visible') ?? false;
		searchInput = text;
		await search(text);
		if (byKeyboard) searchField?.focus();
	}

	// "New": listings from the alert that opened the feed, and listings first
	// seen since this device last opened the feed, at least a day back. The
	// baseline is kept for the browser tab, so the marks survive opening a
	// listing and coming back.
	const alertIds = new SvelteSet(untrack(() => parseNewIds(shownParams().get('new'))));
	let baseline = $state<string | null>(null);
	onMount(() => {
		const now = new Date();
		try {
			let since = sessionStorage.getItem('feed-new-since');
			if (!since) {
				since = newSince(localStorage.getItem('feed-last-visit'), now);
				sessionStorage.setItem('feed-new-since', since);
				localStorage.setItem('feed-last-visit', now.toISOString());
			}
			baseline = since;
		} catch {
			baseline = newSince(null, now);
		}
	});

	/** "Markera som sedda": nothing first seen until now counts as new any more. */
	function markSeen() {
		const seen = new Date().toISOString();
		try {
			sessionStorage.setItem('feed-new-since', seen);
			localStorage.setItem('feed-last-visit', seen);
		} catch {
			// Private mode: the marks clear for this page only.
		}
		baseline = seen;
		alertIds.clear();
		filters = { ...filters, onlyNew: false };
		void keepPlace();
	}

	// What the list holds: the homes nobody has acted on, those that were new when
	// the member came here, and those of the alert that led here.
	$effect(() => {
		for (const { id, status } of listings) if (status === 'new') newOnArrival.add(id);
	});
	const stays = (id: string) => newOnArrival.has(id) || alertIds.has(id);

	const now = new Date();
	const timeZone = untrack(() => data.preferences.time_zone);

	let scored: FeedItem[] = $derived(
		listings
			.map((listing) => {
				const result = scoreListing(listing, { ...data.preferences, ...weights }, data.areas, now);
				return {
					listing,
					result,
					hidden: autoHidden(listing.status, result, listing.position_looked_up),
					verdict: verdict(result, data.preferences.alert_threshold),
					// What the home costs each month (spec 7.2).
					cost: monthlyCost(listing, data.costs),
					roomsNote:
						listing.status === 'new' ? roomsOutsideWish(listing.rooms, data.preferences) : null,
					closesSoon:
						closing(
							listing.status,
							listing.closes_at ? daysUntil(listing.closes_at, timeZone, now) : null
						) === 'soon',
					fromAlert: alertIds.has(listing.id),
					isNew:
						alertIds.has(listing.id) ||
						(listing.status === 'new' &&
							baseline !== null &&
							Date.parse(listing.first_seen_at) > Date.parse(baseline))
				};
			})
			.sort(compareFeedItems(alertIds))
	);

	function panelMatches(listing: FeedItem['listing'], f: FeedFilters): boolean {
		return (
			(!f.source || listing.sources.some((s) => s.source === f.source)) &&
			(!f.type || listing.type === f.type) &&
			(!f.furniture || listing.furnitureLeft?.length === 0) &&
			(!f.noPosition || !listingHasPosition(listing))
		);
	}

	function inViewOf(listing: FeedItem['listing'], f: FeedFilters): boolean {
		if (f.view === 'saved' && hasEnded(listing.status)) return false;
		return inFeedView(listing, f.view, stays(listing.id));
	}

	// How each listing fares in the search: a match, no match, or one that
	// does not state a searched value (counted, and shown on request).
	let matches = $derived(
		new Map(
			scored.map(({ listing }) => [listing.id, queryMatch(listing, query, activeWords)] as const)
		)
	);
	const shows = (id: string, unstatedToo: boolean) => {
		const match = matches.get(id)?.match;
		return match === 'yes' || (unstatedToo && match === 'unstated');
	};

	let filtered = $derived(
		sortItems(
			scored.filter(
				({ listing }) => panelMatches(listing, filters) && shows(listing.id, showUnstated)
			),
			query.sort,
			alertIds
		)
	);

	// How many listings each view holds, whatever the source and type filters.
	let viewCounts = $derived({
		all: listings.filter((listing) => inFeedView(listing, 'all', stays(listing.id))).length,
		saved: listings.filter((listing) => inFeedView(listing, 'saved') && !hasEnded(listing.status))
			.length,
		not_interested: listings.filter((listing) => listing.notInterested).length
	});

	/** Left out of På gång's map, as its list folds them away; it says how many. */
	let endedCount = $derived(
		listings.filter((listing) => inFeedView(listing, 'saved') && hasEnded(listing.status)).length
	);

	let inViewAll = $derived(filtered.filter(({ listing }) => inViewOf(listing, filters)));
	// Listings outside a hard filter stay out of sight in the "all" view only.
	const outOfSight = (hidden: FeedItem['hidden'], f: FeedFilters) =>
		f.view === 'all' && !f.showHidden && Boolean(hidden);
	// "New" and "Closing soon" are applied last, so the count on each chip stays
	// the same whether it is on or off.
	const onChips = (item: Pick<FeedItem, 'isNew' | 'closesSoon'>, f: FeedFilters) =>
		(!f.onlyNew || item.isNew) && (!f.onlyClosing || Boolean(item.closesSoon));
	let withinLimits = $derived(inViewAll.filter(({ hidden }) => !outOfSight(hidden, filters)));
	let inView = $derived(inViewAll.filter((item) => onChips(item, filters)));
	let visible = $derived(withinLimits.filter((item) => onChips(item, filters)));
	let hiddenCount = $derived(
		filters.view === 'all' ? inView.filter(({ hidden }) => hidden).length : 0
	);
	// Which of the member's limits leave homes out, for the list that is empty of them.
	let limitNames = $derived.by(() => {
		const reasons = inView.flatMap(({ hidden }) => {
			if (hidden === 'over_budget') return [m.feed_limit_rent()];
			if (hidden === 'too_far') return [m.feed_limit_distance()];
			return hidden ? [m.feed_limit_second_hand()] : [];
		});
		return new Intl.ListFormat(getLocale()).format(
			reasons.filter((reason, i) => reasons.indexOf(reason) === i)
		);
	});
	let newCount = $derived(withinLimits.filter(({ isNew }) => isNew).length);
	let closingCount = $derived(withinLimits.filter(({ closesSoon }) => closesSoon).length);
	/** One of the two chips at a time: together they would often leave nothing. */
	function toggleChip(chip: 'onlyNew' | 'onlyClosing') {
		const on = !filters[chip];
		filters = { ...filters, onlyNew: false, onlyClosing: false, [chip]: on };
	}
	// Something leaves homes out of the list, so how many are shown is worth a line on a phone.
	let narrowing = $derived(hasFilters(filters) || queryNarrows(query));
	// What a search or the panel's filters also find among the homes that are not in
	// this list. Nothing is claimed for what does not choose among them: the chips, an
	// order, or words that no home mentions.
	let ongoingMatches = $derived(
		filters.view === 'all' &&
			(filters.source || filters.type || filters.furniture || queryNarrows(query, !wordsNone))
			? filtered.flatMap(({ listing }) =>
					matches.get(listing.id)?.match === 'yes' &&
					inFeedView(listing, 'saved') &&
					!inViewOf(listing, filters)
						? [listing]
						: []
				)
			: []
	);

	// The listings the search leaves out only because they do not state a
	// searched value, and which values those are.
	let unstated = $derived(
		scored.flatMap((item) => {
			const { listing, hidden } = item;
			const match = matches.get(listing.id);
			return match?.match === 'unstated' &&
				panelMatches(listing, filters) &&
				inViewOf(listing, filters) &&
				!outOfSight(hidden, filters) &&
				onChips(item, filters)
				? [match.fields]
				: [];
		})
	);
	let unstatedFields = $derived(unstatedText(unstated.flat()));
	// Both at once: outside the limits and silent on a searched value. Only
	// worth offering when nothing else is left.
	let unstatedOutside = $derived(
		visible.length > 0 || hiddenCount > 0 || unstated.length > 0 || filters.view !== 'all'
			? 0
			: scored.filter(
					(item) =>
						item.hidden &&
						matches.get(item.listing.id)?.match === 'unstated' &&
						panelMatches(item.listing, filters) &&
						inViewOf(item.listing, filters) &&
						onChips(item, filters)
				).length
	);

	// The furniture filter leaves out homes without an estimate (spec 7.21). The list says how
	// many, or it would read as if the furniture had no room in them.
	let noEstimate = $derived(
		!filters.furniture
			? 0
			: scored.filter(
					(item) =>
						!item.listing.furnitureLeft &&
						panelMatches(item.listing, { ...filters, furniture: false }) &&
						shows(item.listing.id, showUnstated) &&
						inViewOf(item.listing, filters) &&
						!outOfSight(item.hidden, filters) &&
						onChips(item, filters)
				).length
	);
	let noEstimateText = $derived(
		data.furnitureFailed
			? m.room_failed()
			: noEstimate === 1
				? m.room_filter_none_one()
				: m.room_filter_none_many({ count: noEstimate })
	);

	/** Why the list is empty, without calling homes that are only set aside no match. */
	let emptyText = $derived.by(() => {
		if (hiddenCount > 0 || unstatedOutside > 0) {
			if (hasQuery(query)) return m.feed_none_within_search();
			if (filtering) return m.feed_none_within();
			return hiddenCount > 0
				? m.feed_all_outside_limits({ limits: limitNames })
				: m.feed_none_within_plain();
		}
		if (unstated.length > 0)
			return m.feed_none_stated({ count: unstated.length, fields: unstatedFields });
		return hasQuery(query) ? m.feed_none_match_search() : m.feed_none_match();
	});
	const resultText = () =>
		[
			visible.length > 0 ? m.feed_search_done({ count: visible.length }) : emptyText,
			noEstimate > 0 ? noEstimateText : ''
		]
			.filter(Boolean)
			.join(' ');

	/** From the empty list: the homes it was silent about. The button then goes away. */
	async function showSetAside(what: { outside?: boolean; unstated?: boolean }) {
		if (what.outside) filters = { ...filters, showHidden: true };
		if (what.unstated) showUnstated = true;
		await tick();
		status = resultText();
		void keepPlace();
	}

	function unstatedOf(id: string): string | undefined {
		const match = matches.get(id);
		return showUnstated && match?.match === 'unstated' ? unstatedText(match.fields) : undefined;
	}

	// When nothing is left: how many each chip would bring back (F18).
	let relaxations = $derived.by(() => {
		if (visible.length > 0 || chips.length === 0) return [];
		return chips
			.map((chip) => {
				const next = without(chip);
				const count = scored.filter(
					(item) =>
						panelMatches(item.listing, next.filters) &&
						inViewOf(item.listing, next.filters) &&
						!outOfSight(item.hidden, next.filters) &&
						onChips(item, next.filters) &&
						['yes', showUnstated && 'unstated'].includes(
							queryMatch(item.listing, next.query, activeWords).match
						)
				).length;
				return { chip, label: labelFor(chip), count };
			})
			.filter(({ count }) => count > 0);
	});

	function showView(view: FeedView) {
		filters = { ...filters, view };
	}

	/** The hidden homes, from the end of the list or the sheet: at the top of them. */
	async function showHiddenHomes() {
		sheet?.close();
		showView('not_interested');
		await tick();
		scrollTo({ top: 0, behavior: 'instant' });
		void keepPlace();
	}

	/** From an empty view, whose button then goes away. */
	function showAll() {
		showView('all');
		void keepPlace();
	}

	const layouts: { layout: FeedLayout; label: () => string }[] = [
		{ layout: 'list', label: () => m.feed_layout_list() },
		{ layout: 'map', label: () => m.feed_layout_map() }
	];

	function showLayout(layout: FeedLayout) {
		// Listings without a position can't be on the map, so that filter ends with the list.
		filters = { ...filters, layout, noPosition: layout === 'map' ? false : filters.noPosition };
	}

	/** "N saknar position": back to the list, with only those listings. */
	function showWithoutPosition() {
		filters = { ...filters, layout: 'list', selected: '', noPosition: true };
	}

	// One score breakdown open at a time.
	let breakdownFor = $state<string | null>(null);
	/** What "Rensa allt" cleared, so its slip can put it back. */
	type Cleared = {
		filters: FeedFilters;
		query: FeedQuery;
		searchedText: string;
		unused: string[];
		searchBy: SearchReader | null;
		showUnstated: boolean;
		searchMatches: typeof searchMatches;
	};
	// What was just done, in a slip at the bottom of the screen with its undo:
	// a listing saved or hidden, the search cleared, or many listings hidden.
	let notice = $state<
		| { kind: 'status'; id: string; told: StatusTold }
		| { kind: 'saved' | 'shown'; id: string; name: string; swipeHint?: boolean }
		// `stake` is how far the household has come with a home, which is worth
		// more than a glance: such a slip stays until it is closed.
		// `offer`: hiding it also ends the reminders of its day to answer.
		| {
				kind: 'hidden';
				id: string;
				name: string;
				stake: string;
				offer: boolean;
				swipeHint?: boolean;
		  }
		| { kind: 'cleared'; before: Cleared }
		| { kind: 'bulk'; ids: string[]; stakes: { id: string; text: string }[] }
		| null
	>(null);
	/** A change was taken back: the slip does not go on saying it was made. */
	function dropNotice(ids: readonly string[]) {
		if (!notice || notice.kind === 'cleared') return;
		if (notice.kind === 'bulk') {
			// The others in the run are still hidden, and can still be undone.
			const left = notice.ids.filter((id) => !ids.includes(id));
			const stakes = notice.stakes.filter(({ id }) => !ids.includes(id));
			if (left.length < notice.ids.length)
				notice = left.length > 0 ? { kind: 'bulk', ids: left, stakes } : null;
		} else if (ids.includes(notice.id)) notice = null;
	}

	const inProgress = ['applied', 'viewing_booked', 'offered', 'signed'];
	/** How far a home has come, when hiding it would cost something. */
	function stakeOf(listing: FeedItem['listing']): string {
		if (!inProgress.includes(listing.status)) return '';
		return listing.status === 'viewing_booked' && listing.viewingAt
			? m.status_viewing_on({ date: formatShortDateTime(listing.viewingAt, timeZone, now) })
			: statusText(listing.status, byQueue(listing));
	}

	/** A home was hidden. Homes hidden in a run share one slip, so its undo covers them all. */
	function sayHidden(listing: FeedItem['listing'], swipeHint = false) {
		void closeUp('#listings .tag-slot');
		const { id } = listing;
		const name = listingName(listing);
		const stake = stakeOf(listing);
		if (notice?.kind !== 'hidden' && notice?.kind !== 'bulk') {
			const offer =
				listing.status === 'offered' &&
				!!listing.answerBy &&
				listing.answerBy >= todayIn(timeZone, now);
			notice = { kind: 'hidden', id, name, stake, offer, swipeHint };
			return;
		}
		const earlier =
			notice.kind === 'bulk'
				? notice
				: {
						ids: [notice.id],
						stakes: notice.stake
							? [{ id: notice.id, text: `${notice.name} (${notice.stake})` }]
							: []
					};
		notice = {
			kind: 'bulk',
			ids: [...earlier.ids.filter((other) => other !== id), id],
			stakes: [
				...earlier.stakes.filter((other) => other.id !== id),
				...(stake ? [{ id, text: `${name} (${stake})` }] : [])
			]
		};
	}

	function sayShown(listing: FeedItem['listing']) {
		void closeUp('#listings .tag-slot');
		notice = { kind: 'shown', id: listing.id, name: listingName(listing) };
	}

	/** A status was changed on a tag. In Saved the home moves to another group. */
	function sayStatus(told: StatusTold) {
		notice = { kind: 'status', id: told.id, told };
		void keepPlace(() => titleOf(told.id));
	}

	let noticeStays = $derived(
		(notice?.kind === 'hidden' && notice.stake !== '') ||
			(notice?.kind === 'bulk' && notice.stakes.length > 0)
	);
	// The slip for a failed save stands above this one (FailureSlip.svelte).
	let slipHeight = $state(0);
	$effect(() => {
		if (!notice) return;
		document.documentElement.style.setProperty('--undo-slip-space', `${slipHeight + 8}px`);
		return () => document.documentElement.style.removeProperty('--undo-slip-space');
	});
	// The slip waits while a pointer or keyboard focus is on it.
	let noticeHeld = $state(false);
	let slip = $state<HTMLDivElement>();
	/** Whether the home a status was just given is let by queue time. */
	function toldByQueue(id: string): boolean {
		const listing = listings.find((l) => l.id === id);
		return listing !== undefined && byQueue(listing);
	}

	/** Where a home that is not hidden any more is found again. */
	function shownText(id: string, name: string): string {
		const status = listings.find((l) => l.id === id)?.status ?? 'new';
		return status === 'new' ? m.feed_shown_notice({ name }) : m.feed_shown_notice_ongoing({ name });
	}

	/** Where keyboard focus was before it went into the slip. */
	let cameFrom: Element | null = null;

	/** The slip's sentence, also read out from the page's status line. */
	let noticeText = $derived.by(() => {
		if (!notice) return '';
		switch (notice.kind) {
			case 'saved':
				return m.feed_saved_notice({ name: notice.name });
			case 'status': {
				const { name, step } = notice.told;
				if (step.row.status === 'new') return m.feed_unsaved_notice({ name });
				const status = statusText(step.row.status, toldByQueue(notice.told.id));
				return step.row.answer_by
					? m.feed_status_notice_day({
							name,
							status,
							date: formatShortDate(step.row.answer_by, timeZone, now)
						})
					: m.feed_status_notice({ name, status });
			}
			case 'shown':
				return shownText(notice.id, notice.name);
			case 'hidden':
				if (notice.offer) return m.feed_hidden_offer({ name: notice.name });
				return notice.stake
					? m.feed_hidden_stake({ name: notice.name, stake: notice.stake })
					: m.feed_hidden_undo({ name: notice.name });
			case 'bulk': {
				const count = notice.ids.length;
				const text = count === 1 ? m.feed_bulk_notice_one() : m.feed_bulk_notice({ count });
				return notice.stakes.length > 0
					? `${text} ${m.feed_bulk_notice_stake({ homes: joinList(notice.stakes.map(({ text }) => text)) })}`
					: text;
			}
			case 'cleared':
				return m.feed_cleared_notice();
		}
	});
	// A screen reader may miss a slip that arrives with its text, so the status
	// line says it. What clears the search says so there itself.
	$effect(() => {
		if (notice && notice.kind !== 'cleared') status = noticeText;
	});

	const homeTitles = () => [...document.querySelectorAll<HTMLElement>('#listings .coupon-title')];
	const titleOf = (id: string) =>
		homeTitles().find((title) => title.getAttribute('href')?.endsWith(`/${id}`));
	/** The home after this one, or before it when it is the last. */
	function homeBeside(id: string) {
		const titles = homeTitles();
		const index = titles.findIndex((title) => title === titleOf(id));
		return titles[index + 1] ?? titles[index - 1];
	}

	/**
	 * Keeps the keyboard's place when an action takes away what had focus: it
	 * goes to what `find` gives, else to the first home, else to the open view.
	 */
	async function keepPlace(find?: () => HTMLElement | null | undefined) {
		await tick();
		const at = document.activeElement;
		// In a panel that is folding away (inert), the focus is as good as lost.
		if (at && at !== document.body && !at.closest('[inert]')) return;
		const wanted = find?.();
		const place = wanted?.isConnected
			? wanted
			: (homeTitles()[0] ??
				document.querySelector<HTMLElement>('.feed-layouts button[aria-pressed="true"]'));
		place?.focus({ preventScroll: true });
		// After a tap nothing moves; a keyboard needs to see where it is.
		if (place?.matches(':focus-visible')) place.scrollIntoView({ block: 'nearest' });
	}

	/** Closed by hand: back to where the keyboard was, or to the home it was about. */
	function closeSlip() {
		const from = cameFrom instanceof HTMLElement ? cameFrom : null;
		const id = notice && 'id' in notice ? notice.id : '';
		notice = null;
		void keepPlace(() => (from?.isConnected ? from : titleOf(id)));
	}

	function clearAll() {
		const before: Cleared = {
			filters: { ...filters },
			query,
			searchedText,
			unused,
			searchBy,
			showUnstated,
			searchMatches
		};
		filters = { ...filters, ...NO_FILTERS };
		notice = { kind: 'cleared', before };
		endSearch();
		searchInput = '';
	}

	/**
	 * The homes a pull brought in: the new ones, newest first. When the view or
	 * the filters keep them out, those are cleared, with the slip's undo.
	 */
	async function showArrived(ids: readonly string[]) {
		const inSight = () => visible.some(({ listing }) => ids.includes(listing.id));
		if (!inSight()) {
			clearAll();
			filters = { ...filters, view: 'all' };
			if (!inSight()) filters = { ...filters, showHidden: true };
		}
		filters = { ...filters, onlyNew: true, onlyClosing: false };
		query = { ...query, sort: 'newest' };
		await tick();
		document.getElementById('listings')?.scrollIntoView({ block: 'start' });
		status = m.feed_search_done({ count: visible.length });
	}

	/** "Rensa allt": the search and the panel's filters, in one go, with an undo. */
	async function clearFilters() {
		clearAll();
		await tick();
		status = m.feed_search_cleared();
		searchField?.focus();
	}

	// Filters and weights open in a sheet over the list, so a slider visibly
	// re-ranks the tags behind it (on a phone the top of the list stays in view).
	// The eight sliders in four groups, so the sheet reads in steps.
	const WEIGHT_GROUPS: { label: () => string; factors: Factor[] }[] = [
		{ label: () => m.weights_group_money(), factors: ['price', 'size'] },
		{ label: () => m.weights_group_home(), factors: ['condition', 'outdoor'] },
		{ label: () => m.weights_group_place(), factors: ['distance', 'commute'] },
		{ label: () => m.weights_group_time(), factors: ['freshness', 'move_in'] }
	];
	let sheet = $state<HTMLDialogElement>();
	/** Dragged up, or the grip tapped, on a phone. */
	let sheetTall = $state(false);
	/** On a low screen half of it is little more than the sheet's own head: it is always tall. */
	const lowScreen = new MediaQuery('(max-width: 39.99rem) and (max-height: 38rem)');
	const toolsSheet = draggableSheet({
		enabled: () => matchMedia('(max-width: 39.99rem)').matches,
		tall: () => sheetTall,
		setTall: (tall) => (sheetTall = tall),
		onclose: () => sheet?.close()
	});
	// "Dölj allt under N" in the sheet: the listings in view under that score.
	let bulkBelow = $state(40);
	let bulkIds = $derived(
		visible
			.filter(({ listing, result }) => !listing.notInterested && result.score < bulkBelow)
			.map(({ listing }) => listing.id)
	);

	// An empty Saved or Hidden view has nothing to search or sort.
	let viewEmpty = $derived(filters.view !== 'all' && viewCounts[filters.view] === 0);

	// "4 av 5 bostäder" when something keeps listings out of sight, so the
	// count and the tab's number never disagree.
	let countText = $derived(
		// Those outside the limits are counted beside it.
		visible.length + (filters.showHidden ? 0 : hiddenCount) === viewCounts[filters.view]
			? visible.length === 1
				? m.feed_count_one()
				: m.feed_count({ count: visible.length })
			: m.feed_count_of({ count: visible.length, total: viewCounts[filters.view] })
	);

	let title = $derived(
		filters.view === 'saved'
			? m.ongoing_map_title()
			: filters.view === 'not_interested'
				? m.feed_hidden_title()
				: m.nav_find()
	);

	// The order: best, newest or cheapest first. A search may ask for the largest
	// first; that order is then offered too, until it is changed.
	let sortOptions = $derived<{ value: FeedQuery['sort']; label: string }[]>([
		{ value: 'score', label: m.feed_sort_score() },
		{ value: 'newest', label: m.feed_sort_newest() },
		{ value: 'rent', label: m.feed_sort_rent() },
		...(query.sort === 'size' ? [{ value: 'size' as const, label: m.feed_sort_size() }] : [])
	]);

	let sortShown = $derived(filters.layout === 'list' && filters.view !== 'saved');

	// The number on the sheet's button is filters, as a filter button's is
	// elsewhere; changed weights are said beside the sliders.
	let filtersOn = $derived(panelFilterCount(filters, query));

	function openSheet() {
		// On a phone the sheet covers the lower half: bring the list's top up
		// above it first, so the tags it re-ranks stay in sight.
		if (matchMedia('(max-width: 39.99rem)').matches) {
			document.getElementById('listings')?.scrollIntoView({ block: 'start' });
		}
		sheet?.showModal();
		// It opens low again, so at its start too.
		if (sheet) sheet.scrollTop = 0;
	}

	/** The slip's undo for "Rensa allt": the search and filters as they were. */
	function restoreCleared(before: Cleared) {
		filters = before.filters;
		query = before.query;
		searchedText = before.searchedText;
		unused = before.unused;
		searchBy = before.searchBy;
		showUnstated = before.showUnstated;
		searchMatches = before.searchMatches;
		searchFound = true;
		notice = null;
		status = m.feed_search_done({ count: visible.length });
		void keepPlace(() => searchField);
	}

	$effect(() => {
		if (!notice) noticeHeld = false;
	});

	// The slip goes after a while, but not while it is pointed at or focused.
	$effect(() => {
		if (!notice || noticeHeld || noticeStays) return;
		const shown = notice;
		const timer = setTimeout(
			() => {
				if (notice === shown) notice = null;
			},
			'swipeHint' in shown && shown.swipeHint ? 15000 : 8000
		);
		return () => clearTimeout(timer);
	});

	/**
	 * Keyboard shortcuts on a computer: j and k move between tags, s saves
	 * and d (or h) hides the tag in focus, u undoes what the slip says. They
	 * can be turned off beside the line that names them, and work only where
	 * that line is shown: speech control may type single letters by accident.
	 */
	const KEYS_KEY = 'feed-shortcuts';
	let keysOn = $state(true);
	/** What the keys are, unfolded beside their name. */
	let keysShown = $state(false);
	onMount(() => {
		try {
			keysOn = localStorage.getItem(KEYS_KEY) !== 'off';
		} catch {
			// Private mode: they start on.
		}
	});
	function toggleKeys() {
		keysOn = !keysOn;
		try {
			localStorage.setItem(KEYS_KEY, keysOn ? 'on' : 'off');
		} catch {
			// Private mode: the choice lasts for this page only.
		}
	}

	function onKeydown(event: KeyboardEvent) {
		if (!keysOn || !matchMedia('(hover: hover) and (pointer: fine)').matches) return;
		if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
		const target = event.target as HTMLElement | null;
		if (target?.closest('input, select, textarea, [contenteditable], dialog')) return;
		if (event.key.toLowerCase() === 'u' && notice) {
			const undo = slip?.querySelector<HTMLButtonElement>('[data-undo]');
			if (undo) {
				event.preventDefault();
				undo.click();
			}
			return;
		}
		if (filters.layout !== 'list') return;
		const titles = [...document.querySelectorAll<HTMLAnchorElement>('#listings .coupon-title')];
		const current = (document.activeElement as HTMLElement | null)?.closest('.coupon');
		const index = titles.findIndex((a) => a.closest('.coupon') === current);
		const key = event.key.toLowerCase();
		if (key === 'j' || key === 'k') {
			const next = titles[key === 'j' ? index + 1 : Math.max(index - 1, 0)];
			if (!next) return;
			event.preventDefault();
			next.focus();
			next.scrollIntoView({ block: 'nearest' });
		} else if ((key === 's' || key === 'd' || key === 'h') && current) {
			const button = current.querySelector<HTMLButtonElement>(
				key === 's' ? '.save-button' : '.hide-button'
			);
			if (!button) return;
			event.preventDefault();
			// Focus stays on the tag after a save, and goes to the next one after a hide.
			button.click();
		}
	}

	// A long list is built as it is scrolled: the first homes, and an empty space
	// as high as the rest, so the scrollbar and the way back to a place in the
	// list are as if all of them were there.
	const HOMES_AT_ONCE = 30;
	let built = $state(HOMES_AT_ONCE);
	let toBuild = $derived(Math.max(0, visible.length - built));

	/** On the space after the built homes: builds more well before it is on screen. */
	function buildMore(space: HTMLElement) {
		const AHEAD = 1500;
		const near = new IntersectionObserver(
			([entry]) => {
				if (!entry.isIntersecting || toBuild === 0) return;
				const box = space.getBoundingClientRect();
				const each = box.height / toBuild;
				const missing = Math.ceil((innerHeight + AHEAD - box.top) / each);
				built += Math.max(HOMES_AT_ONCE, missing);
				// Asks again, should the space still be near.
				void tick().then(() => {
					near.unobserve(space);
					if (space.isConnected) near.observe(space);
				});
			},
			{ rootMargin: `${AHEAD}px 0px` }
		);
		near.observe(space);
		return () => near.disconnect();
	}
</script>

<svelte:window onkeydown={onKeydown} />

<svelte:head>
	<title>{title} · {m.app_name()}</title>
</svelte:head>

<PullToRefresh
	{listings}
	newIds={scored.filter(({ isNew }) => isNew).map(({ listing }) => listing.id)}
	shownIds={visible.map(({ listing }) => listing.id)}
	fetchedAt={data.lastFetchedAt && formatTime(data.lastFetchedAt, timeZone)}
	onshow={showArrived}
	enabled={filters.layout === 'list'}
/>

<ViewingSlip viewings={data.viewings} userId={data.userId} timeZone={data.preferences.time_zone} />
<QueueAskSlip listings={toRegister} userId={data.userId} />

{#if data.preferences.alerts_paused && !(browser ? unread.move : data.move)}
	<!-- The contract fell through, or the move is long over: nothing tells them of new homes. -->
	<p class="warning">
		{m.feed_alerts_paused()}
		<a class="tap" href={resolve('/(app)/settings')}>{m.feed_alerts_paused_link()}</a>
	</p>
{/if}

<div class="feed-header">
	<h1 class="feed-title">{title}</h1>
	{#if filters.view === 'all'}
		<div class="feed-actions">
			{#if data.askAvailable}
				<a class="button secondary" href={resolve('/(app)/listings/ask')}>{m.ask_link()}</a>
			{/if}
			<a class="button secondary" href={resolve('/(app)/listings/new')}>
				{m.feed_add_listing()}
			</a>
		</div>
	{/if}
</div>

{#if data.failingSources.length > 0}
	<p class="warning" role="status">
		{m.feed_source_failing({
			sources: data.failingSources.map((s) => sourceText(s)).join(', ')
		})}
	</p>
{/if}

{#if areaRefresh.running || areasNeedFetch(data.household)}
	<p class="fetching" role="status">{m.feed_areas_fetching()}</p>
{/if}

{#if data.areas.length === 0}
	<p class="warning" role="status">
		{m.feed_no_areas()}
		<a href={resolve('/(app)/search/areas')}>{m.feed_no_areas_link()}</a>
	</p>
{/if}

<!-- What the list goes by, and the list or the map. -->
<div class="feed-bar" class:over-map={filters.layout === 'map'}>
	{#if filters.view === 'all'}
		<p class="feed-wishes">
			<span class="visually-hidden">{m.feed_wishes_label()}:</span>
			<span>{wishesText(data.preferences)}</span>
			<a class="tap" href={resolve('/(app)/search')} aria-label={m.feed_wishes_change_label()}>
				{m.feed_wishes_change()}
			</a>
		</p>
	{:else}
		<p class="feed-wishes way-back">
			{#if filters.view === 'not_interested'}
				<button type="button" class="link tap" onclick={showAll}>{m.listing_back()}</button>
			{:else}
				<a class="tap" href={resolve('/(app)/ongoing')}>{m.ongoing_back()}</a>
			{/if}
		</p>
	{/if}
	<!-- På gång has its list on its own page, which the way back leads to. -->
	{#if filters.view !== 'saved'}
		<div
			class="feed-views feed-layouts"
			role="group"
			aria-label={m.feed_layout_label()}
			{@attach travellingMark}
		>
			{#each layouts as { layout, label } (layout)}
				<button
					type="button"
					aria-pressed={filters.layout === layout}
					onclick={() => showLayout(layout)}
				>
					{label()}
				</button>
			{/each}
		</div>
	{/if}
</div>

<!-- One inline span, so a flex tag keeps the spaces around the figures. -->
{#snippet figures(label: string)}
	<span>
		{#each labelParts(label) as part, i (i)}{#if part.figure}<span class="carbon">
					{part.text}
				</span>{:else}{part.text}{/if}{/each}
	</span>
{/snippet}

{#snippet chipX()}
	<svg class="search-chip-x" viewBox="0 0 12 12" aria-hidden="true">
		<path d="M3 3l6 6M9 3l-6 6" />
	</svg>
{/snippet}

{#if !viewEmpty && filters.view !== 'saved'}
	<!-- The search, and beside it the weights and filters (in a sheet). -->
	<div class="search-line">
		<div class="search-box" bind:this={searchBox} onfocusin={focusIn} onfocusout={focusOut}>
			<form
				class="feed-search"
				method="GET"
				role="search"
				onsubmit={(event) => {
					event.preventDefault();
					void search(searchInput);
				}}
			>
				<label for="feed-search" class="visually-hidden">{m.feed_search_label()}</label>
				<input
					id="feed-search"
					type="search"
					name="q"
					autocomplete="off"
					enterkeyhint="search"
					maxlength={MAX_SEARCH_CHARS}
					placeholder={chips.length > 0 || searchedText
						? m.feed_search_placeholder_more()
						: m.feed_search_placeholder()}
					aria-describedby={helpOpen ? 'search-help' : undefined}
					bind:value={searchInput}
					bind:this={searchField}
					onpointerdown={() => (pointerFocus = true)}
					onkeydown={(event) => {
						if (event.key === 'Escape' && helpOpen) {
							event.preventDefault();
							helpDismissed = true;
						} else if (event.key === 'ArrowDown' && !searchInput.trim() && !hasQuery(query)) {
							event.preventDefault();
							void openHelp();
						}
					}}
				/>
				<button type="submit" class="secondary search-submit" disabled={searching}>
					<svg class="icon" viewBox="0 0 20 20" aria-hidden="true">
						<circle cx="8.5" cy="8.5" r="5.5" />
						<path d="M12.6 12.6 17 17" />
					</svg>
					<span class="search-submit-text">{m.feed_search_submit()}</span>
				</button>
			</form>

			{#if helpOpen}
				<!-- tabindex: a tap on the help's text keeps it open; the arrow keys move
				     between its suggestions. -->
				<!-- svelte-ignore a11y_no_static_element_interactions -->
				<div class="search-help" id="search-help" tabindex="-1" onkeydown={helpKeydown}>
					{#if recent.length > 0}
						<p class="search-help-title">{m.feed_search_recent()}</p>
						<ul class="search-suggestions">
							{#each recent as text (text)}
								<li>
									<button type="button" class="search-suggestion" onclick={() => suggest(text)}>
										{text}
									</button>
								</li>
							{/each}
						</ul>
					{/if}
					<p class="search-help-title">{m.feed_search_examples()}</p>
					<ul class="search-suggestions">
						{#each examples as example, i (i)}
							<li>
								<button type="button" class="search-suggestion" onclick={() => suggest(example())}>
									{@render figures(example())}
								</button>
							</li>
						{/each}
					</ul>
					<details class="search-explain">
						<summary>{m.feed_search_help_title()}</summary>
						<p>{m.feed_search_help_body()}</p>
					</details>
					{#if data.askAvailable}
						<p class="search-help-ask">
							{m.feed_search_help_ask()}
							<a href={resolve('/(app)/listings/ask')}>{m.ask_link()}</a>.
						</p>
					{/if}
				</div>
			{/if}
		</div>
		<button
			type="button"
			class="secondary tools-open"
			aria-haspopup="dialog"
			aria-controls="feed-sheet"
			aria-label={filtersOn > 0
				? `${m.feed_tools_title()}, ${m.feed_tools_filters_on({ count: filtersOn })}`
				: m.feed_tools_title()}
			onclick={openSheet}
		>
			<svg class="icon" viewBox="0 0 20 20" aria-hidden="true">
				<path d="M3 6h9M16 6h1M3 14h2M9 14h8" />
				<circle cx="14" cy="6" r="2" />
				<circle cx="7" cy="14" r="2" />
			</svg>
			<span class="tools-text">{m.feed_tools_title()}</span>
			{#if filtersOn > 0}
				<span class="tools-badge" aria-hidden="true">{filtersOn}</span>
			{/if}
		</button>
	</div>
{/if}

<!-- Always in the page, so a screen reader announces what each search or removal did. -->
<p class="visually-hidden" role="status">{status}</p>

{#if searching || chips.length > 0 || searchedText}
	<div class="search-result" class:busy={searching} aria-busy={searching}>
		{#if searching}
			<p class="search-note" aria-hidden="true"><AiMark working />{m.feed_search_searching()}</p>
		{:else if searchedText}
			<p class="search-note">
				<span>{m.feed_search_searched({ text: searchedText })}</span>
				<button
					type="button"
					class="link search-edit"
					aria-label={m.feed_search_edit_label()}
					onclick={editSearch}
				>
					{m.feed_search_edit()}
				</button>
				{#if !searchFound}
					<span>· {m.feed_search_nothing()}</span>
				{:else}
					{#if unused.length > 0}
						<span>· {m.feed_search_unused({ text: joinList(unused) })}</span>
					{/if}
					{#if guessText}
						<span>· {guessText}</span>
					{/if}
					{#if wordsUnmatched}
						<span>· {m.feed_search_words_unmatched()}</span>
					{:else if wordsNone}
						<span>· {m.feed_search_words_none({ words: joinList(query.words) })}</span>
					{:else if provenance(searchBy) && (searchBy !== 'off' || unused.length > 0)}
						<!-- With AI switched off for good, the rules are only worth a word
						     when they left something unread. -->
						<span>· {provenance(searchBy)}</span>
					{/if}
				{/if}
			</p>
		{/if}
		{#if chips.length > 0}
			<div class="search-row">
				{#if searchBy === 'ai' && hasQuery(query)}
					<span class="stamp status"><AiMark />{m.feed_search_by_ai()}</span>
				{/if}
				<ul class="search-chips" aria-label={m.feed_search_filters()} bind:this={chipList}>
					{#each chips as chip (chip)}
						{@const label = labelFor(chip)}
						{@const inactive = chip === 'words' && (wordsUnmatched || wordsNone)}
						<li>
							{#if editing === chip}
								<span class="search-chip editing">
									<input
										class="chip-input"
										type="text"
										inputmode="decimal"
										aria-label={chipValueLabel(chip)}
										bind:value={editValue}
										bind:this={editInput}
										onkeydown={(event) => {
											if (event.key === 'Enter') {
												event.preventDefault();
												void endEdit(true, true);
											} else if (event.key === 'Escape') {
												event.preventDefault();
												void endEdit(false, true);
											}
										}}
										onblur={() => endEdit(true, false)}
										aria-invalid={editError ? 'true' : undefined}
										aria-describedby={editError ? 'chip-edit-error' : undefined}
									/>
									<span class="chip-unit" aria-hidden="true">{chipUnit(chip)}</span>
								</span>
								{#if editError}
									<span class="chip-error" id="chip-edit-error">{editError}</span>
								{/if}
							{:else if editable(chip)}
								<span class="search-chip">
									<button
										type="button"
										class="chip-label"
										data-chip-edit={chip}
										aria-label={m.feed_search_change_value({ filter: label })}
										onclick={() => startEdit(chip)}
									>
										{@render figures(label)}
									</button>
									<button
										type="button"
										class="chip-remove"
										data-chip-remove
										aria-label={m.feed_search_remove({ filter: label })}
										onclick={() => removeChip(chip)}
									>
										{@render chipX()}
									</button>
								</span>
							{:else}
								<button
									type="button"
									class="search-chip"
									class:inactive
									data-chip-remove
									aria-label={inactive
										? m.feed_search_remove_inactive({ filter: label })
										: m.feed_search_remove({ filter: label })}
									onclick={() => removeChip(chip)}
								>
									<span class="chip-text">{@render figures(label)}</span>
									{@render chipX()}
								</button>
							{/if}
						</li>
					{/each}
					{#if visible.length > 0}
						<!-- With nothing left, the empty card below offers it instead. -->
						<li>
							<button type="button" class="link search-clear" onclick={clearFilters}>
								{m.feed_search_clear()}
							</button>
						</li>
					{/if}
				</ul>
			</div>
		{/if}
	</div>
{/if}

<dialog
	id="feed-sheet"
	class="sheet"
	class:tall={sheetTall}
	bind:this={sheet}
	{@attach toolsSheet}
	onclose={() => (sheetTall = false)}
	aria-labelledby="feed-sheet-title"
	onclick={(event) => {
		// A tap beside the sheet closes it.
		if (event.target === sheet) sheet?.close();
	}}
>
	<div class="sheet-head" data-sheet-handle>
		<h2 id="feed-sheet-title">{m.feed_tools_title()}</h2>
		<button type="button" class="link" data-sheet-close onclick={() => sheet?.close()}>
			{m.feed_sheet_done()}
		</button>
		<!-- Last, so that the sheet opens with focus on its own button. -->
		<Grip
			tall={sheetTall}
			label={lowScreen.current ? undefined : m.feed_sheet_tall()}
			ontoggle={() => (sheetTall = !sheetTall && !lowScreen.current)}
		/>
	</div>
	<section class="sheet-section" aria-labelledby="filters-title">
		<h3 id="filters-title">{m.feed_filters_title()}</h3>
		<div class="filters">
			<label>
				{m.feed_filter_source()}
				<select bind:value={filters.source}>
					<option value="">{m.feed_filter_all()}</option>
					{#each Object.entries(sourceLabel) as [value, label] (value)}
						<option {value}>{label()}</option>
					{/each}
				</select>
			</label>
			<label>
				{m.feed_filter_type()}
				<select bind:value={filters.type} onchange={typeChosen}>
					<option value="">{m.feed_filter_all()}</option>
					{#each Object.entries(typeLabel) as [value, label] (value)}
						<option {value}>{label()}</option>
					{/each}
				</select>
			</label>
			{#each LIMITS as { key, label, example } (key)}
				<label>
					{label()}
					<input
						type="text"
						inputmode={key === 'rooms' ? 'decimal' : 'numeric'}
						autocomplete="off"
						value={limitErrors[key] ?? limitText(key)}
						onchange={(event) => limitTyped(key, event.currentTarget)}
						aria-invalid={limitErrors[key] !== undefined ? 'true' : undefined}
						aria-describedby={limitErrors[key] !== undefined ? `limit-error-${key}` : undefined}
					/>
					{#if limitErrors[key] !== undefined}
						<span class="error small" id="limit-error-{key}" role="alert">
							{m.feed_filter_invalid({ example: formatNumber(example) })}
						</span>
					{/if}
				</label>
			{/each}
			<!-- Only once there is furniture to try, or the filter is on from the address. -->
			{#if data.hasFurniture || filters.furniture}
				<label class="checkbox">
					<input
						type="checkbox"
						bind:checked={filters.furniture}
						aria-describedby="furniture-filter-hint"
					/>
					{m.room_filter()}
				</label>
				<p class="muted small checkbox-hint" id="furniture-filter-hint">
					{m.room_filter_hint()}
				</p>
			{/if}
			{#if filtering}
				<button
					type="button"
					class="secondary"
					onclick={() => {
						// Close first: the search field it focuses is behind the sheet.
						sheet?.close();
						void clearFilters();
					}}
				>
					{m.feed_clear_filters()}
				</button>
			{/if}
		</div>
	</section>
	<section class="sheet-section" aria-labelledby="weights-title">
		<h3 id="weights-title">
			{m.weights_title()}
			{#if changedWeights(weights) > 0}
				<span class="weights-changed">
					· {m.feed_tools_weights_changed({ count: changedWeights(weights) })}
				</span>
			{/if}
		</h3>
		<p class="muted">{m.weights_intro()}</p>
		{#if query.sort !== 'score'}
			<p class="weights-sorted small">{m.feed_weights_sorted({ order: sortLabel(query) })}</p>
		{/if}
		<form
			method="POST"
			action="?/weights"
			use:enhance={weightsSave.submit}
			{@attach weightsSave.form}
		>
			{#each WEIGHT_GROUPS as group (group.label)}
				<fieldset class="weight-group">
					<legend>{group.label()}</legend>
					{#each group.factors as factor (factor)}
						{@const field = WEIGHT_FIELDS[FACTORS.indexOf(factor)]}
						<label class="slider">
							<span class="slider-head">
								<span>
									{factorLabel[factor]()}
									<span class="muted">· {factorHint[factor]()}</span>
								</span>
								<output class="carbon">{weights[field]}</output>
							</span>
							<input
								type="range"
								name={field}
								min="0"
								max="10"
								step="1"
								bind:value={weights[field]}
							/>
						</label>
					{/each}
				</fieldset>
			{/each}
			<p class="muted small">{m.weights_scale()}</p>
			<details class="weights-threshold">
				<summary>{m.weights_threshold_title()}</summary>
				<p class="muted small">
					{m.weights_strong_match({ threshold: data.preferences.alert_threshold })}
				</p>
			</details>
			<SaveState save={weightsSave} invalid={m.error_generic()} />
			<noscript><button type="submit">{m.weights_save()}</button></noscript>
			{#if form?.weightsSaved}<p role="status" class="success">{m.weights_saved()}</p>{/if}
		</form>
	</section>
	{#if filters.view !== 'not_interested'}
		<section class="sheet-section" aria-labelledby="bulk-title">
			<h3 id="bulk-title">{m.feed_bulk_title()}</h3>
			<p class="muted small">{m.feed_bulk_hint()}</p>
			<form
				class="bulk-hide"
				method="POST"
				action="?/hideMany"
				use:enhance={(input) => {
					const ids = bulkIds;
					return listingChanges.submit({
						key: ids,
						change: () => setHidden(true),
						onstart: () => {
							sheet?.close();
							void closeUp('#listings .tag-slot');
							const about = new Set(ids);
							const stakes = visible.flatMap(({ listing }) => {
								const stake = about.has(listing.id) ? stakeOf(listing) : '';
								return stake
									? [{ id: listing.id, text: `${listingName(listing)} (${stake})` }]
									: [];
							});
							notice = { kind: 'bulk', ids, stakes };
						},
						onfailed: () => dropNotice(ids),
						failed: () => m.feed_bulk_hide_failed(),
						retry: true
					})(input);
				}}
			>
				<input type="hidden" name="ids" value={bulkIds.join(',')} />
				<label>
					{m.feed_bulk_label()}
					<span class="bulk-score">
						<input
							type="number"
							min="1"
							max="100"
							step="1"
							inputmode="numeric"
							bind:value={bulkBelow}
						/>
						{m.feed_bulk_points()}
					</span>
				</label>
				<button type="submit" class="secondary" disabled={bulkIds.length === 0}>
					{bulkIds.length === 1
						? m.feed_bulk_hide_one()
						: m.feed_bulk_hide({ count: bulkIds.length })}
				</button>
			</form>
			{#if bulkIds.length === 0}
				<p class="muted small">{m.feed_bulk_none()}</p>
			{/if}
		</section>
	{/if}
	{#if filters.view === 'all' && viewCounts.not_interested > 0}
		<p class="sheet-section">
			<button type="button" class="link tap" onclick={showHiddenHomes}>
				{m.feed_hidden_link({ count: viewCounts.not_interested })}
			</button>
		</p>
	{/if}
	<!-- A tall sheet's own "Done" is out of a thumb's reach. -->
	<div class="sheet-foot">
		<button type="button" onclick={() => sheet?.close()}>{m.feed_sheet_done()}</button>
	</div>
</dialog>

{#if notice}
	<!-- At the bottom of the screen, so it is seen wherever the tag was. It
	     waits while it is pointed at or focused, and u undoes it. The status line
	     above reads it out. -->
	<div
		class="undo-slip"
		role="group"
		bind:this={slip}
		bind:offsetHeight={slipHeight}
		onpointerenter={() => (noticeHeld = true)}
		onpointerleave={() => (noticeHeld = false)}
		onfocusin={(event) => {
			noticeHeld = true;
			const from = event.relatedTarget as Element | null;
			if (from && !slip?.contains(from)) cameFrom = from;
		}}
		onfocusout={() => (noticeHeld = false)}
	>
		{#if notice.kind === 'saved'}
			{@const saved = notice}
			<span class="undo-text">{noticeText}</span>
			<form
				method="POST"
				action="?/status"
				use:enhance={(input) => {
					// Kept: the slip, and what it is about, is gone once it is pressed.
					const [id, name] = [saved.id, saved.name];
					return listingChanges.submit({
						key: id,
						change: () =>
							setStatus(statusStep({ status: 'new', viewing_at: null, answer_by: null }, null)),
						onstart: () => {
							notice = null;
							status = m.feed_saved_undone();
							void keepPlace(() => titleOf(id));
						},
						failed: () => m.feed_unsave_failed({ name }),
						retry: true
					})(input);
				}}
			>
				<input type="hidden" name="id" value={saved.id} />
				<input type="hidden" name="status" value="new" />
				<button type="submit" class="link" data-undo>{m.feed_undo()}</button>
			</form>
			<a class="link" href={resolve('/(app)/ongoing')}>{m.feed_saved_notice_show()}</a>
		{:else if notice.kind === 'status'}
			{@const told = notice.told}
			<span class="undo-text">{noticeText}</span>
			<form
				method="POST"
				action="?/undoStatus"
				use:enhance={(input) => {
					// Kept: the slip, and what it is about, is gone once it is pressed.
					const undone = told;
					return undoTold(undone, () => {
						notice = null;
						status = m.feed_status_undone({ name: undone.name });
						void keepPlace(() => titleOf(undone.id));
					})(input);
				}}
			>
				<button type="submit" class="link" data-undo>{m.feed_undo()}</button>
			</form>
		{:else if notice.kind === 'hidden'}
			{@const { id: hiddenId, name: hiddenName } = notice}
			<span class="undo-text">{noticeText}</span>
			<form
				method="POST"
				action="?/unhide"
				use:enhance={(input) => {
					// Kept: the slip, and what it is about, is gone once it is pressed.
					const [id, name] = [hiddenId, hiddenName];
					return listingChanges.submit({
						key: id,
						change: () => setHidden(false),
						onstart: () => {
							notice = null;
							status = shownText(id, name);
							void keepPlace(() => titleOf(id));
						},
						failed: () => m.feed_show_failed({ name }),
						retry: true
					})(input);
				}}
			>
				<input type="hidden" name="id" value={notice.id} />
				<button type="submit" class="link" data-undo>{m.feed_undo()}</button>
			</form>
		{:else if notice.kind === 'shown'}
			{@const { id: shownId, name: shownName } = notice}
			<span class="undo-text">{noticeText}</span>
			<form
				method="POST"
				action="?/hide"
				use:enhance={(input) => {
					// Kept: the slip, and what it is about, is gone once it is pressed.
					const [id, name] = [shownId, shownName];
					return listingChanges.submit({
						key: id,
						change: () => setHidden(true),
						onstart: () => {
							notice = null;
							status = m.feed_hidden_undo({ name });
							void keepPlace(() => titleOf(id));
						},
						failed: () => m.feed_hide_failed({ name }),
						retry: true
					})(input);
				}}
			>
				<input type="hidden" name="id" value={shownId} />
				<button type="submit" class="link" data-undo>{m.feed_undo()}</button>
			</form>
		{:else if notice.kind === 'bulk'}
			{@const bulk = [...notice.ids]}
			<span class="undo-text">{noticeText}</span>
			<form
				method="POST"
				action="?/unhideMany"
				use:enhance={(input) => {
					const [count, last] = [bulk.length, bulk[bulk.length - 1]];
					return listingChanges.submit({
						key: bulk,
						change: () => setHidden(false),
						onstart: () => {
							notice = null;
							status = m.feed_bulk_shown({ count });
							void keepPlace(() => titleOf(last));
						},
						failed: () => m.feed_bulk_show_failed(),
						retry: true
					})(input);
				}}
			>
				<input type="hidden" name="ids" value={notice.ids.join(',')} />
				<button type="submit" class="link" data-undo>{m.feed_undo()}</button>
			</form>
		{:else if notice.kind === 'cleared'}
			{@const before = notice.before}
			<span class="undo-text">{noticeText}</span>
			<button type="button" class="link" data-undo onclick={() => restoreCleared(before)}>
				{m.feed_undo()}
			</button>
		{/if}
		<button type="button" class="link close" aria-label={m.feed_notice_close()} onclick={closeSlip}>
			{@render chipX()}
		</button>
		{#if (notice.kind === 'saved' || notice.kind === 'hidden') && notice.swipeHint}
			<!-- Not read out: with a screen reader on, a swipe is its own gesture. -->
			<p class="swipe-hint" aria-hidden="true">{m.feed_swipe_hint()}</p>
		{/if}
	</div>
{/if}

{#snippet coupon(item: FeedItem)}
	{@const { listing } = item}
	{@const name = listingName(listing)}
	<ListingTag
		{item}
		view={filters.view}
		{timeZone}
		{now}
		foundOn={query.sort === 'newest'}
		alertThreshold={data.preferences.alert_threshold}
		matchOnlyNew={query.sort === 'score'}
		breakdownOpen={breakdownFor === listing.id}
		ontogglebreakdown={() => (breakdownFor = breakdownFor === listing.id ? null : listing.id)}
		swing={notice?.kind === 'saved' && notice.id === listing.id}
		onsaved={(bySwipe: boolean) =>
			(notice = { kind: 'saved', id: listing.id, name, swipeHint: swipeHintDue(bySwipe) })}
		onhidden={(bySwipe: boolean) => {
			const next = homeBeside(listing.id);
			sayHidden(listing, swipeHintDue(bySwipe));
			if (!bySwipe) void keepPlace(() => next);
		}}
		onshown={() => {
			const next = homeBeside(listing.id);
			sayShown(listing);
			void keepPlace(() => next);
		}}
		onstatus={sayStatus}
		onfailed={(id) => dropNotice([id])}
		unstated={unstatedOf(listing.id)}
		swipe
	/>
{/snippet}

{#if listings.length === 0}
	<section class="card">
		<p>{m.feed_empty()}</p>
		<p><a href={resolve('/(app)/listings/new')}>{m.feed_add_listing()}</a></p>
	</section>
{:else}
	{#if !viewEmpty}
		<!-- The list's own header: new listings, the order and how many there are. -->
		<div
			class="feed-count"
			class:over-map={filters.layout === 'map'}
			class:quiet={filters.layout === 'list' && filters.view === 'all' && !narrowing}
			class:plain={newCount === 0 &&
				!filters.onlyNew &&
				closingCount === 0 &&
				!filters.onlyClosing &&
				(visible.length === 0 ||
					(!sortShown &&
						hiddenCount === 0 &&
						!(filters.view === 'saved' && endedCount > 0) &&
						unstated.length === 0 &&
						!filters.noPosition &&
						visible.length === viewCounts[filters.view]))}
		>
			{#each [{ chip: 'onlyNew', label: m.feed_new_chip(), count: newCount }, { chip: 'onlyClosing', label: m.feed_closing_chip(), count: closingCount }] as const as { chip, label, count } (chip)}
				{#if count > 0 || filters[chip]}
					<button
						type="button"
						class="chip"
						aria-pressed={filters[chip]}
						onclick={() => toggleChip(chip)}
					>
						{#if filters[chip]}
							<svg class="icon chip-check" viewBox="0 0 12 12" aria-hidden="true">
								<path d="M2.5 6.5 5 9l4.5-6" />
							</svg>
						{/if}
						{label}
						<span class="view-count">{count}</span>
					</button>
				{/if}
			{/each}
			{#if sortShown}
				<label class="chip sort">
					<span class="visually-hidden">{m.feed_sort_label()}</span>
					<select bind:value={query.sort}>
						{#each sortOptions as option (option.value)}
							<option value={option.value}>{option.label}</option>
						{/each}
					</select>
				</label>
			{/if}
			{#if visible.length > 0}
				<!-- On a phone a line of its own, and only while something narrows the list; what is
				     outside the limits is then offered after the last home instead. -->
				<span class="count-line">
					<!-- Read out when a toggle or filter changes what the list shows. -->
					<span role="status">{countText}</span>
					{#if filters.view === 'saved' && endedCount > 0}
						<span>
							{endedCount === 1
								? m.ongoing_map_ended_one()
								: m.ongoing_map_ended({ count: endedCount })}
						</span>
					{/if}
					{#if hiddenCount > 0}
						<!-- The label says what a press does; the count above says what is shown. -->
						<button
							type="button"
							class="link count-toggle"
							onclick={() => (filters.showHidden = !filters.showHidden)}
						>
							{filters.showHidden
								? m.feed_limits_hide()
								: m.feed_limits_show({ count: hiddenCount })}
						</button>
					{/if}
					{#if filters.onlyNew && newCount > 0}
						<button type="button" class="link count-toggle" onclick={markSeen}>
							{m.feed_mark_seen()}
						</button>
					{/if}
					{#if filters.noPosition}<span>{m.feed_no_position_filter()}</span>{/if}
					{#if unstated.length > 0}
						<button
							type="button"
							class="link count-toggle"
							onclick={() => (showUnstated = !showUnstated)}
						>
							{showUnstated
								? m.feed_unstated_hide({ fields: unstatedFields })
								: m.feed_unstated_toggle({ fields: unstatedFields, count: unstated.length })}
						</button>
					{/if}
					{#if filters.layout === 'list'}
						<span class="shortcuts-hint">
							<button
								type="button"
								class="link count-toggle"
								aria-expanded={keysShown}
								onclick={() => (keysShown = !keysShown)}
							>
								{m.feed_shortcuts_title()}
							</button>
							{#if keysShown}
								{#if keysOn}{m.feed_shortcuts_hint()}{/if}
								<button type="button" class="link count-toggle" onclick={toggleKeys}>
									{keysOn ? m.feed_shortcuts_off() : m.feed_shortcuts_on()}
								</button>
							{/if}
						</span>
					{/if}
				</span>
			{/if}
		</div>
	{/if}

	{#if ongoingMatches.length > 0}
		<!-- The search covers what is under way too: a home is never said to be missing. -->
		<p class="small also-ongoing" role="status">
			{ongoingMatches.length === 1
				? m.feed_in_ongoing_one()
				: m.feed_in_ongoing({ count: ongoingMatches.length })}
			{#each ongoingMatches.slice(0, 3) as listing (listing.id)}
				<a class="tap" href={resolve('/(app)/listings/[id]', { id: listing.id })}>
					{listingName(listing)}
				</a>
			{/each}
			{#if ongoingMatches.length > 3}
				<a class="tap" href={resolve('/(app)/ongoing')}>{m.ongoing_back()}</a>
			{/if}
		</p>
	{/if}

	{#if noEstimate > 0 && visible.length > 0}
		<p class="muted small" role="status">{noEstimateText}</p>
	{/if}

	{#if visible.length === 0}
		<section class="card empty">
			{#if filters.view === 'not_interested' && viewCounts.not_interested === 0}
				<p>{m.feed_not_interested_empty()}</p>
				<p>
					<button type="button" class="secondary" onclick={showAll}>
						{m.feed_show_all()}
					</button>
				</p>
			{:else}
				<p>{viewCounts.all === 0 && filters.view === 'all' ? m.feed_all_acted() : emptyText}</p>
				{#if noEstimate > 0}<p>{noEstimateText}</p>{/if}
				<!-- First what matches but is set aside, then what a filter less would bring. -->
				{#if hiddenCount > 0 || unstatedOutside > 0 || unstated.length > 0}
					<ul class="relaxations">
						{#if hiddenCount > 0 || unstatedOutside > 0}
							<li>
								<button
									type="button"
									class="secondary relax"
									onclick={() => showSetAside({ outside: true, unstated: unstatedOutside > 0 })}
								>
									{m.feed_show_outside({ count: hiddenCount || unstatedOutside })}
								</button>
							</li>
						{/if}
						{#if unstated.length > 0}
							<li>
								<button
									type="button"
									class="secondary relax"
									onclick={() => showSetAside({ unstated: true })}
								>
									{m.feed_show_unstated({ count: unstated.length, fields: unstatedFields })}
								</button>
							</li>
						{/if}
					</ul>
				{/if}
				{#if hiddenCount > 0 && !filtering && !hasQuery(query)}
					<p><a href={resolve('/(app)/search')}>{m.feed_change_wishes()}</a></p>
				{/if}
				{#if relaxations.length > 0}
					<p class="muted small">{m.feed_search_relax()}</p>
					<ul class="relaxations">
						{#each relaxations as { chip, label, count } (chip)}
							<li>
								<button type="button" class="secondary relax" onclick={() => removeChip(chip)}>
									{m.feed_search_without({ filter: label, count })}
								</button>
							</li>
						{/each}
					</ul>
				{/if}
			{/if}
			{#if filtering}
				<button type="button" class="secondary" onclick={clearFilters}>
					{m.feed_clear_filters()}
				</button>
			{/if}
			{#if filters.layout === 'map' && !filtering && data.areas.length > 0}
				<p><a href={resolve('/(app)/search/areas')}>{m.map_empty_link()}</a></p>
			{/if}
		</section>
	{:else if filters.layout === 'map'}
		<!-- MapLibre and the tiles are only fetched here, on the map. -->
		{#await import('#lib/map/MapView.svelte')}
			<p class="muted map-loading" role="status">{m.map_loading()}</p>
		{:then { default: MapView }}
			<MapView
				items={visible}
				leftOut={Math.max(0, viewCounts[filters.view] - visible.length)}
				areas={data.areas}
				places={data.places}
				radiusKm={Number(data.preferences.radius_km)}
				commute={data.preferences}
				selected={filters.selected}
				fitKey={[
					filters.view,
					filters.source,
					filters.type,
					filters.furniture,
					filters.showHidden,
					showUnstated,
					JSON.stringify(query)
				].join('|')}
				view={filters.view}
				{timeZone}
				{now}
				alertThreshold={data.preferences.alert_threshold}
				onselect={(id: string) => (filters = { ...filters, selected: id })}
				onlist={() => showLayout('list')}
				onmissing={showWithoutPosition}
				onsaved={({ listing }: FeedItem) =>
					(notice = { kind: 'saved', id: listing.id, name: listingName(listing) })}
				onhidden={({ listing }: FeedItem) => sayHidden(listing)}
				onshown={({ listing }: FeedItem) => sayShown(listing)}
				onstatus={sayStatus}
				onfailed={(id: string) => dropNotice([id])}
			/>
		{:catch}
			<p class="warning" role="status">{m.map_failed()}</p>
		{/await}
	{:else}
		<ul
			class="listings"
			class:busy={searching}
			id="listings"
			aria-busy={searching}
			data-sveltekit-preload-code="viewport"
			{@attach homesAhead}
		>
			{#each visible.slice(0, built) as item (item.listing.id)}
				{@render coupon(item)}
			{/each}
			{#if toBuild > 0}
				<li
					class="homes-to-build"
					aria-hidden="true"
					style:--homes={toBuild}
					{@attach buildMore}
				></li>
			{/if}
		</ul>
	{/if}
	{#if filters.view === 'all' && filters.layout === 'list' && !narrowing && hiddenCount > 0 && visible.length > 0}
		<p class="hidden-homes outside-homes">
			<button type="button" class="link tap" onclick={() => showSetAside({ outside: true })}>
				{m.feed_limits_show({ count: hiddenCount })}
			</button>
		</p>
	{/if}
	{#if filters.view === 'all' && viewCounts.not_interested > 0}
		<p class="hidden-homes">
			<button type="button" class="link tap" onclick={showHiddenHomes}>
				{m.feed_hidden_link({ count: viewCounts.not_interested })}
			</button>
		</p>
	{/if}
	{#if !viewEmpty && visible.length > 0 && data.lastFetchedAt}
		<p class="fetched">
			{m.feed_fetched_at({ time: formatTime(data.lastFetchedAt, timeZone) })}
		</p>
	{/if}
{/if}
