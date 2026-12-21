<script lang="ts">
	import { onMount, untrack } from 'svelte';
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
		compareFeedItems,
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
	let filtering = $derived(hasFilters(filters));
	$effect(() => {
		const next = filtersToUrl(
			untrack(() => page.url.searchParams),
			filters
		).toString();
		// Nothing but the filters is read here: a replace gives the page a new
		// URL and state, and reading those would run this again and again.
		untrack(() => {
			if (next === page.url.searchParams.toString()) return;
			const url = `${resolve('/(app)')}${next ? `?${next}` : ''}`;
			// Only the query changes; the path above comes from resolve().
			// eslint-disable-next-line svelte/no-navigation-without-resolve
			void replaceState(url, page.state);
		});
	});

	// "New": listings from the alert that opened the feed, and listings first
	// seen since this device last opened the feed, at least a day back. The
	// baseline is kept for the browser tab, so the marks survive opening a
	// listing and coming back.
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
						(listing.status === 'new' &&
							baseline !== null &&
							Date.parse(listing.first_seen_at) > Date.parse(baseline))
				};
			})
			.sort(compareFeedItems(filters.sort, alertIds))
	);

	let filtered = $derived(
		scored.filter(
			({ listing }) =>
				(!filters.source || listing.sources.some((s) => s.source === filters.source)) &&
				(!filters.type || listing.type === filters.type) &&
				(!filters.noPosition || !listingHasPosition(listing))
		)
	);

	// How many listings each view holds, whatever the source and type filters.
	let viewCounts = $derived({
		all: data.listings.filter((listing) => !listing.notInterested).length,
		saved: data.listings.filter((listing) => listingView(listing) === 'saved').length,
		not_interested: data.listings.filter((listing) => listing.notInterested).length
	});

	let inViewAll = $derived(
		filtered.filter(({ listing }) =>
			filters.view === 'all' ? !listing.notInterested : listingView(listing) === filters.view
		)
	);
	// Listings outside a hard filter stay out of sight in the "all" view only.
	// "Only new" is applied last, so the count on its toggle stays the same
	// whether it is on or off.
	let withinLimits = $derived(
		inViewAll.filter(({ hidden }) => filters.view !== 'all' || filters.showHidden || !hidden)
	);
	let inView = $derived(filters.onlyNew ? inViewAll.filter(({ isNew }) => isNew) : inViewAll);
	let visible = $derived(
		filters.onlyNew ? withinLimits.filter(({ isNew }) => isNew) : withinLimits
	);
	let hiddenCount = $derived(
		filters.view === 'all' ? inView.filter(({ hidden }) => hidden).length : 0
	);
	let newCount = $derived(withinLimits.filter(({ isNew }) => isNew).length);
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
				<select bind:value={filters.type}>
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
		<!-- Read out when a toggle or filter changes what the list shows. -->
		<span role="status">{m.feed_count({ shown: visible.length, total: inView.length })}</span>
		{#if newCount > 0 || filters.onlyNew}
			<button
				type="button"
				class="count-toggle count-new"
				aria-pressed={filters.onlyNew}
				onclick={() => (filters.onlyNew = !filters.onlyNew)}
			>
				{m.feed_new_toggle({ count: newCount })}
			</button>
		{/if}
		{#if filters.layout === 'list' && filters.view !== 'saved'}
			<button
				type="button"
				class="count-toggle"
				aria-pressed={filters.sort === 'newest'}
				onclick={() => (filters.sort = filters.sort === 'newest' ? 'score' : 'newest')}
			>
				{m.feed_sort_newest()}
			</button>
		{/if}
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
				fitKey={[filters.view, filters.source, filters.type, filters.showHidden].join('|')}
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
