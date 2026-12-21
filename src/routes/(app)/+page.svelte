<script lang="ts">
	import { onMount, tick, untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import { replaceState } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { m } from '#lib/paraglide/messages.js';
	import {
		factorHint,
		factorLabel,
		formatTime,
		listingName,
		sourceLabel,
		sourceText,
		typeLabel
	} from '#lib/listings/labels.ts';
	import {
		autoHidden,
		filtersFromUrl,
		filtersToUrl,
		groupSaved,
		hasFilters,
		listingView,
		newSince,
		NO_FILTERS,
		parseNewIds,
		verdict,
		type FeedFilters,
		type FeedItem,
		type FeedLayout,
		type FeedView,
		type SavedGroup
	} from '#lib/listings/feed.ts';
	import ListingTag from '#lib/listings/ListingTag.svelte';
	import {
		EMPTY_QUERY,
		hasQuery,
		matchesQuery,
		MAX_SEARCH_CHARS,
		queryChips,
		queryFromUrl,
		queryToUrl,
		ruleQuery,
		searchText,
		sortItems,
		withoutChip,
		type FeedQuery,
		type QueryChip
	} from '#lib/listings/feed-search.ts';
	import { chipLabel } from '#lib/listings/search-chips.ts';
	import { Autosave } from '#lib/autosave/autosave.svelte.ts';
	import SaveState from '#lib/autosave/SaveState.svelte';
	import { WEIGHT_FIELDS, type Weights } from '#lib/preferences.ts';
	import { FACTORS, scoreListing } from '#lib/scoring.ts';
	import { monthlyCost, rentCheck } from '#lib/costs.ts';
	import { listingHasPosition } from '#lib/map/pins.ts';
	import { areasNeedFetch } from '#lib/area.ts';
	import { areaRefresh } from '#lib/listings/area-refresh.svelte.ts';
	import { COMPARE_MAX, togglePicked } from '#lib/listings/compare.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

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

	// Filters live in the URL, so a reload or the way back from a listing keeps them.
	let filters = $state<FeedFilters>(untrack(() => filtersFromUrl(page.url.searchParams)));

	// The search in plain words (issue #155): its text, the filters it gave and
	// what it could not use. The filters live in the URL like the others.
	let query = $state<FeedQuery>(untrack(() => queryFromUrl(page.url.searchParams)));
	let searchInput = $state(untrack(() => searchText(page.url.searchParams)));
	let searchedText = $state(untrack(() => searchText(page.url.searchParams)));
	let unused = $state<string[]>([]);
	let searchBy = $state<'ai' | 'off' | 'failed' | null>(null);
	let searching = $state(false);
	let chips = $derived(queryChips(query));

	let filtering = $derived(hasFilters(filters) || hasQuery(query));
	$effect(() => {
		const next = queryToUrl(
			filtersToUrl(
				untrack(() => page.url.searchParams),
				filters
			),
			query,
			searchedText
		);
		// Nothing but the filters is read here: a replace gives the page a new
		// URL and state, and reading those would run this again and again.
		untrack(() => {
			const search = next.toString();
			if (search === page.url.searchParams.toString()) return;
			const url = `${resolve('/(app)')}${search ? `?${search}` : ''}`;
			// Only the query changes; the path above comes from resolve().
			// eslint-disable-next-line svelte/no-navigation-without-resolve
			void replaceState(url, page.state);
		});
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

	async function search(event: SubmitEvent) {
		event.preventDefault();
		const text = searchInput.trim().slice(0, MAX_SEARCH_CHARS);
		if (!text) {
			clearSearch();
			return;
		}
		searching = true;
		let answer: {
			query: FeedQuery;
			unused: string[];
			by: 'ai' | 'off' | 'failed';
			wordMatches?: string[] | null;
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
		searchedText = text;
		query = answer.query;
		unused = answer.unused;
		searchBy = answer.by;
		searchMatches = answer.wordMatches
			? { key: answer.query.words.join(' '), ids: new Set(answer.wordMatches) }
			: null;
		// One type filter at a time: the search's type replaces the panel's.
		if (answer.query.types.length > 0) filters = { ...filters, type: '' };
	}

	let chipList = $state<HTMLUListElement>();

	/**
	 * Removes a chip and keeps keyboard focus in the search: on the chip that
	 * took its place, or in the field once the last one is gone.
	 */
	async function removeChip(chip: QueryChip) {
		const index = chips.indexOf(chip);
		query = withoutChip(query, chip);
		if (!hasQuery(query)) clearSearch();
		await tick();
		const left = chipList?.querySelectorAll<HTMLButtonElement>('.search-chip') ?? [];
		(left[Math.min(index, left.length - 1)] ?? searchField)?.focus();
	}

	let searchField = $state<HTMLInputElement>();

	/** The panel's type replaces the search's, so the two never contradict. */
	function typeChosen() {
		if (filters.type && query.types.length > 0) {
			query = withoutChip(query, 'types');
			if (!hasQuery(query)) clearSearch();
		}
	}

	function clearSearch() {
		query = EMPTY_QUERY;
		searchInput = '';
		searchedText = '';
		unused = [];
		searchBy = null;
		searchMatches = null;
	}

	// "New": listings from the alert that opened the feed, and listings first
	// seen since this device last opened the feed. The baseline is kept for the
	// browser tab, so the marks survive opening a listing and coming back.
	const alertIds = untrack(() => parseNewIds(page.url.searchParams.get('new')));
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

	const now = new Date();
	const timeZone = untrack(() => data.preferences.time_zone);

	let scored: FeedItem[] = $derived(
		data.listings
			.map((listing) => {
				const result = scoreListing(listing, { ...data.preferences, ...weights }, data.areas, now);
				return {
					listing,
					result,
					hidden: autoHidden(listing.status, result),
					verdict: verdict(result, data.preferences.alert_threshold),
					// What the home costs each month, and whether the income meets
					// the landlord's rule (spec 7.2, 7.5).
					cost: monthlyCost(listing, data.costs),
					check: rentCheck(listing.rent_sek, data.rentLimit),
					isNew:
						alertIds.has(listing.id) ||
						(listing.status === 'new' && baseline !== null && listing.first_seen_at > baseline)
				};
			})
			.sort(
				(a, b) =>
					Number(alertIds.has(b.listing.id)) - Number(alertIds.has(a.listing.id)) ||
					b.result.score - a.result.score
			)
	);

	let filtered = $derived(
		sortItems(
			scored.filter(
				({ listing }) =>
					(!filters.source || listing.sources.some((s) => s.source === filters.source)) &&
					(!filters.type || listing.type === filters.type) &&
					(!filters.noPosition || !listingHasPosition(listing)) &&
					matchesQuery(listing, query, wordMatches)
			),
			query.sort
		)
	);

	// How many listings each view holds, whatever the source and type filters.
	let viewCounts = $derived({
		all: data.listings.filter((listing) => !listing.notInterested).length,
		saved: data.listings.filter((listing) => listingView(listing) === 'saved').length,
		not_interested: data.listings.filter((listing) => listing.notInterested).length
	});

	let inView = $derived(
		filtered.filter(({ listing }) =>
			filters.view === 'all' ? !listing.notInterested : listingView(listing) === filters.view
		)
	);
	// Listings outside a hard filter stay out of sight in the "all" view only.
	let visible = $derived(
		inView.filter(({ hidden }) => filters.view !== 'all' || filters.showHidden || !hidden)
	);
	let hiddenCount = $derived(
		filters.view === 'all' ? inView.filter(({ hidden }) => hidden).length : 0
	);
	let newCount = $derived(visible.filter(({ isNew }) => isNew).length);
	let savedGroups = $derived(filters.view === 'saved' ? groupSaved(visible) : []);

	const views: { view: FeedView; label: () => string }[] = [
		{ view: 'all', label: () => m.feed_view_all() },
		{ view: 'saved', label: () => m.feed_view_saved() },
		{ view: 'not_interested', label: () => m.feed_view_not_interested() }
	];

	const groupLabel: Record<SavedGroup, () => string> = {
		offered: () => m.feed_group_offered(),
		viewing: () => m.feed_group_viewing(),
		applied: () => m.feed_group_applied(),
		saved: () => m.feed_group_saved(),
		closed: () => m.feed_group_closed()
	};

	function showView(view: FeedView) {
		filters = { ...filters, view };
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
	// The listing just saved or hidden: a slip says where it went, with undo for a hide.
	let notice = $state<{ kind: 'saved' | 'hidden'; id: string; name: string } | null>(null);

	// Saved listings picked to compare side by side (two or three).
	let picked = $state<string[]>([]);
	// Only what is still saved can be compared.
	let pickedInView = $derived(
		picked.filter((id) => data.listings.some((l) => l.id === id && listingView(l) === 'saved'))
	);

	function clearFilters() {
		filters = { ...filters, ...NO_FILTERS };
		clearSearch();
	}
</script>

<svelte:head>
	<title>{m.feed_title()} · {m.app_name()}</title>
</svelte:head>

<div class="feed-header">
	<h1>{m.feed_title()}</h1>
	<div class="feed-actions">
		{#if data.askAvailable}
			<a class="button secondary" href={resolve('/(app)/listings/ask')}>{m.ask_link()}</a>
		{/if}
		<a class="button secondary" href={resolve('/(app)/listings/new')}>{m.feed_add_listing()}</a>
	</div>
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

<div class="feed-bar">
	<div class="feed-views" role="group" aria-label={m.feed_views_label()}>
		{#each views as { view, label } (view)}
			<button type="button" aria-pressed={filters.view === view} onclick={() => showView(view)}>
				{label()}
				<span class="view-count">{viewCounts[view]}</span>
			</button>
		{/each}
	</div>
	<div class="feed-views feed-layouts" role="group" aria-label={m.feed_layout_label()}>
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
</div>

<form class="feed-search" method="GET" role="search" onsubmit={search}>
	<label for="feed-search" class="visually-hidden">{m.feed_search_label()}</label>
	<input
		id="feed-search"
		type="search"
		name="q"
		autocomplete="off"
		enterkeyhint="search"
		maxlength={MAX_SEARCH_CHARS}
		placeholder={m.feed_search_placeholder()}
		bind:value={searchInput}
		bind:this={searchField}
	/>
	<button type="submit" disabled={searching}>{m.feed_search_submit()}</button>
</form>

<!-- Always in the page, so a screen reader announces each change of the search. -->
<p class="visually-hidden" role="status">
	{#if searching}
		{m.feed_search_searching()}
	{:else if hasQuery(query)}
		{m.feed_search_done({ count: visible.length })}
	{/if}
</p>

{#if searching || chips.length > 0 || unused.length > 0 || (searchBy && searchedText)}
	<div class="search-result">
		{#if searching}
			<p class="muted small" aria-hidden="true">{m.feed_search_searching()}</p>
		{:else}
			{#if chips.length > 0}
				<ul class="search-chips" aria-label={m.feed_search_filters()} bind:this={chipList}>
					{#each chips as chip (chip)}
						{@const label = chipLabel(query, chip)}
						<li>
							<button
								type="button"
								class="search-chip"
								aria-label={m.feed_search_remove({ filter: label })}
								onclick={() => removeChip(chip)}
							>
								<span>{label}</span>
								<svg class="search-chip-x" viewBox="0 0 12 12" aria-hidden="true">
									<path d="M3 3l6 6M9 3l-6 6" />
								</svg>
							</button>
						</li>
					{/each}
					<li>
						<button type="button" class="link search-clear" onclick={clearSearch}>
							{m.feed_search_clear()}
						</button>
					</li>
				</ul>
			{:else if searchBy}
				<p class="muted small">{m.feed_search_nothing()}</p>
			{/if}
			{#each unused as text (text)}
				<p class="muted small">{m.feed_search_unused({ text })}</p>
			{/each}
			{#if wordsUnmatched}
				<p class="muted small">{m.feed_search_words_unmatched()}</p>
			{/if}
			{#if searchBy && chips.length > 0}
				<p class="muted small">
					{searchBy === 'ai'
						? m.feed_search_by_ai()
						: searchBy === 'off'
							? m.feed_search_by_rules()
							: m.feed_search_by_failed()}
				</p>
			{/if}
		{/if}
	</div>
{/if}

<div class="controls">
	<details class="card weights">
		<summary>{m.weights_title()}</summary>
		<div class="panel">
			<p class="muted">{m.weights_intro()}</p>
			<p class="muted small">
				{m.weights_strong_match({ threshold: data.preferences.alert_threshold })}
			</p>
			<form
				method="POST"
				action="?/weights"
				use:enhance={weightsSave.submit}
				{@attach weightsSave.form}
			>
				{#each FACTORS as factor, i (factor)}
					{@const field = WEIGHT_FIELDS[i]}
					<label class="slider">
						<span>
							{factorLabel[factor]()}
							<span class="muted">· {factorHint[factor]()}</span>
						</span>
						<span class="slider-row">
							<input
								type="range"
								name={field}
								min="0"
								max="10"
								step="1"
								bind:value={weights[field]}
							/>
							<output>{weights[field]}</output>
						</span>
					</label>
				{/each}
				<p class="muted small">{m.weights_scale()}</p>
				<SaveState save={weightsSave} invalid={m.error_generic()} />
				<noscript><button type="submit">{m.weights_save()}</button></noscript>
				{#if form?.weightsSaved}<p role="status" class="success">{m.weights_saved()}</p>{/if}
			</form>
		</div>
	</details>

	<details class="card filters-panel" open={Boolean(filters.source || filters.type) || undefined}>
		<summary>{m.feed_filters_title()}</summary>
		<div class="panel filters">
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
			{#if filtering}
				<button type="button" class="secondary" onclick={clearFilters}>
					{m.feed_clear_filters()}
				</button>
			{/if}
		</div>
	</details>
</div>

{#if notice}
	<div class="undo-slip" role="status">
		{#if notice.kind === 'saved'}
			<span>{m.feed_saved_notice({ name: notice.name })}</span>
			{#if filters.view !== 'saved'}
				<button type="button" class="link" onclick={() => ((notice = null), showView('saved'))}>
					{m.feed_saved_notice_show()}
				</button>
			{/if}
		{:else}
			<span>{m.feed_hidden_undo({ name: notice.name })}</span>
			<form
				method="POST"
				action="?/unhide"
				use:enhance={() =>
					async ({ result, update }) => {
						await update();
						if (result.type === 'success') notice = null;
					}}
			>
				<input type="hidden" name="id" value={notice.id} />
				<button type="submit" class="link">{m.feed_undo()}</button>
			</form>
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
		alertThreshold={data.preferences.alert_threshold}
		incomeMultiple={data.costs.incomeMultiple}
		headingLevel={filters.view === 'saved' ? 'h3' : 'h2'}
		breakdownOpen={breakdownFor === listing.id}
		ontogglebreakdown={() => (breakdownFor = breakdownFor === listing.id ? null : listing.id)}
		swing={notice?.kind === 'saved' && notice.id === listing.id}
		compare={{
			picked: pickedInView.includes(listing.id),
			full: pickedInView.length >= COMPARE_MAX,
			onchange: () => (picked = togglePicked(pickedInView, listing.id))
		}}
		onsaved={() => (notice = { kind: 'saved', id: listing.id, name })}
		onhidden={() => (notice = { kind: 'hidden', id: listing.id, name })}
	/>
{/snippet}

{#if data.listings.length === 0}
	<section class="card">
		<p>{m.feed_empty()}</p>
		<p><a href={resolve('/(app)/listings/new')}>{m.feed_add_listing()}</a></p>
	</section>
{:else}
	<div class="feed-count">
		<span>{m.feed_count({ shown: visible.length, total: inView.length })}</span>
		{#if newCount > 0}<span class="count-new">{m.feed_new_count({ count: newCount })}</span>{/if}
		{#if filters.noPosition}<span>{m.feed_no_position_filter()}</span>{/if}
		{#if data.lastFetchedAt}
			<span>{m.feed_fetched_at({ time: formatTime(data.lastFetchedAt, timeZone) })}</span>
		{/if}
		{#if hiddenCount > 0}
			<button
				type="button"
				class="count-toggle"
				aria-pressed={filters.showHidden}
				onclick={() => (filters.showHidden = !filters.showHidden)}
			>
				{m.feed_hidden_toggle({ count: hiddenCount })}
			</button>
		{/if}
	</div>

	{#if visible.length === 0}
		<section class="card empty">
			{#if filters.view === 'saved' && viewCounts.saved === 0}
				<h2>{m.feed_saved_empty_title()}</h2>
				<p>{m.feed_saved_empty()}</p>
			{:else if filters.view === 'not_interested' && viewCounts.not_interested === 0}
				<p>{m.feed_not_interested_empty()}</p>
			{:else}
				<p>{m.feed_none_match()}</p>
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
				areas={data.areas}
				places={data.places}
				radiusKm={Number(data.preferences.radius_km)}
				selected={filters.selected}
				fitKey={[
					filters.view,
					filters.source,
					filters.type,
					filters.showHidden,
					JSON.stringify(query)
				].join('|')}
				view={filters.view}
				{timeZone}
				{now}
				alertThreshold={data.preferences.alert_threshold}
				incomeMultiple={data.costs.incomeMultiple}
				onselect={(id: string) => (filters = { ...filters, selected: id })}
				onlist={() => showLayout('list')}
				onmissing={showWithoutPosition}
				onsaved={({ listing }: FeedItem) =>
					(notice = { kind: 'saved', id: listing.id, name: listingName(listing) })}
				onhidden={({ listing }: FeedItem) =>
					(notice = { kind: 'hidden', id: listing.id, name: listingName(listing) })}
			/>
		{:catch}
			<p class="warning" role="status">{m.map_failed()}</p>
		{/await}
	{:else if filters.view === 'saved'}
		<div id="listings">
			{#each savedGroups as { group, items } (group)}
				<section class="saved-group" aria-labelledby="group-{group}">
					<h2 class="group-title" id="group-{group}">
						{groupLabel[group]()}
						<span class="view-count">{items.length}</span>
					</h2>
					<!-- The listing page's code arrives while the tag is on screen, so a tap
					     only waits for its data. -->
					<ul class="listings" data-sveltekit-preload-code="viewport">
						{#each items as item (item.listing.id)}
							{@render coupon(item)}
						{/each}
					</ul>
				</section>
			{/each}
		</div>
		<!-- After the list, so it sticks to the bottom of the screen and never covers the last card. -->
		{#if pickedInView.length > 0}
			<div class="compare-bar" role="status">
				<span>
					{pickedInView.length < 2
						? m.compare_pick_more()
						: m.compare_picked({ count: pickedInView.length })}
				</span>
				<button type="button" class="link" onclick={() => (picked = [])}>
					{m.compare_clear()}
				</button>
				{#if pickedInView.length >= 2}
					<a class="button" href="{resolve('/(app)/compare')}?ids={pickedInView.join(',')}">
						{m.compare_open()}
					</a>
				{/if}
			</div>
		{/if}
	{:else}
		<ul class="listings" id="listings" data-sveltekit-preload-code="viewport">
			{#each visible as item (item.listing.id)}
				{@render coupon(item)}
			{/each}
		</ul>
	{/if}
{/if}
