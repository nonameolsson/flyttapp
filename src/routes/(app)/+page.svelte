<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { cubicOut } from 'svelte/easing';
	import { prefersReducedMotion } from 'svelte/motion';
	import { slide } from 'svelte/transition';
	import { landOnce } from '#lib/motion/land-once.ts';
	import { enhance } from '$app/forms';
	import { replaceState } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { m } from '#lib/paraglide/messages.js';
	import {
		factorHint,
		factorLabel,
		formatDay,
		formatNumber,
		formatShortDate,
		formatShortDateTime,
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
		type FeedView,
		type SavedGroup
	} from '#lib/listings/feed.ts';
	import StatusSelect from '#lib/listings/StatusSelect.svelte';
	import { Autosave } from '#lib/autosave/autosave.svelte.ts';
	import SaveState from '#lib/autosave/SaveState.svelte';
	import { WEIGHT_FIELDS, type Weights } from '#lib/preferences.ts';
	import { FACTORS, scoreListing } from '#lib/scoring.ts';
	import { monthlyCost, rentCheck } from '#lib/costs.ts';
	import RentCheckBadge from '#lib/listings/RentCheckBadge.svelte';
	import { glow } from '#lib/theme/glow.svelte.ts';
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
				weight_move_in: p.weight_move_in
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

	let scored = $derived(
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
		scored.filter(
			({ listing }) =>
				(!filters.source || listing.sources.some((s) => s.source === filters.source)) &&
				(!filters.type || listing.type === filters.type)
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
		filters = { ...NO_FILTERS, view: filters.view };
	}

	function postedAt(sources: { posted_at: string | null }[], fallback: string): string {
		return (
			sources
				.map((s) => s.posted_at)
				.filter((v): v is string => !!v)
				.sort()[0] ?? fallback
		);
	}
</script>

<svelte:head>
	<title>{m.feed_title()} · {m.app_name()}</title>
</svelte:head>

<div class="feed-header">
	<h1>{m.feed_title()}</h1>
	<a class="button secondary" href={resolve('/(app)/listings/new')}>{m.feed_add_listing()}</a>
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
		<a href={resolve('/(app)/household/areas')}>{m.feed_no_areas_link()}</a>
	</p>
{/if}

<div class="feed-views" role="group" aria-label={m.feed_views_label()}>
	{#each views as { view, label } (view)}
		<button type="button" aria-pressed={filters.view === view} onclick={() => showView(view)}>
			{label()}
			<span class="view-count">{viewCounts[view]}</span>
		</button>
	{/each}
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

{#snippet coupon({
	listing,
	result,
	hidden,
	verdict: stamp,
	isNew,
	cost,
	check
}: (typeof visible)[number])}
	{@const name = listingName(listing)}
	{@const breakdownOpen = breakdownFor === listing.id}
	<li
		class="coupon"
		class:dimmed={hidden || (listing.notInterested && filters.view === 'all')}
		class:signed={listing.status === 'signed'}
		class:swing={notice?.kind === 'saved' && notice.id === listing.id}
	>
		<button
			type="button"
			class="stub"
			aria-expanded={breakdownOpen}
			aria-controls="breakdown-{listing.id}"
			aria-label={m.feed_score_button({ score: result.score })}
			onclick={() => (breakdownFor = breakdownOpen ? null : listing.id)}
		>
			<span class="stub-label">{m.listing_box_score()}</span>
			<span class="stub-score">{result.score}</span>
			{#if listing.status === 'signed'}
				<!-- The household's own home: the tag carries its key -->
				<svg class="stub-key" viewBox="0 0 30 12" aria-hidden="true">
					<path d="M2 6 6 2.4 10 6v4.5H2zM10 7h18M24 7v3M27 7v2" />
				</svg>
				<span class="stub-label">{m.listing_your_keys()}</span>
			{/if}
		</button>
		<div class="coupon-body">
			{#if listing.image}
				<img
					class="coupon-photo"
					src={listing.image}
					alt=""
					loading="lazy"
					referrerpolicy="no-referrer"
				/>
			{/if}
			<!-- Under a group heading in the saved view, a level deeper. -->
			<svelte:element this={filters.view === 'saved' ? 'h3' : 'h2'} class="coupon-heading">
				<a class="coupon-title" href={resolve('/(app)/listings/[id]', { id: listing.id })}>
					{name}
				</a>
			</svelte:element>
			<p class="coupon-meta">
				{[
					listing.area,
					name === typeLabel[listing.type]() ? null : typeLabel[listing.type](),
					result.distanceKm !== null
						? m.listing_distance({ km: formatNumber(result.distanceKm) })
						: null
				]
					.filter(Boolean)
					.join(' · ')}
			</p>
			<p class="coupon-meta">
				{m.listing_posted({
					date: formatDay(postedAt(listing.sources, listing.first_seen_at), timeZone, now)
				})}
				{#if listing.available_from}
					· {m.listing_available_from({
						date: formatShortDate(listing.available_from, timeZone, now)
					})}
				{/if}
			</p>
			{#if isNew || (listing.status === 'viewing_booked' && listing.viewingAt) || stamp}
				<div class="stamps">
					{#if isNew}<span class="stamp new" {@attach landOnce(`${listing.id}:new`)}>
							{m.listing_new()}
						</span>{/if}
					{#if listing.status === 'viewing_booked' && listing.viewingAt}
						<span class="stamp status">
							{m.status_viewing_on({
								date: formatShortDateTime(listing.viewingAt, timeZone, now)
							})}
						</span>
					{/if}
					{#if stamp === 'strong_match'}
						<span
							class="stamp good"
							{@attach isNew && landOnce(`${listing.id}:good`)}
							title={m.listing_strong_match_hint({
								threshold: data.preferences.alert_threshold
							})}
						>
							{m.listing_strong_match()}
						</span>
					{:else if stamp === 'hidden_over_budget'}
						<span class="stamp">{m.listing_hidden_over_budget()}</span>
					{:else if stamp === 'too_far'}
						<span class="stamp">{m.listing_hidden_too_far()}</span>
					{:else if stamp === 'over_budget'}
						<span class="stamp">{m.listing_over_budget()}</span>
					{/if}
				</div>
			{/if}
			<dl class="fact-boxes">
				{#each [{ label: m.listing_box_rent(), value: listing.rent_sek }, { label: m.listing_field_rooms(), value: listing.rooms }, { label: m.listing_box_size(), value: listing.size_m2 }] as box (box.label)}
					<div class:missing={box.value === null}>
						<dt class="box-label">{box.label}</dt>
						<dd>
							{box.value === null ? m.listing_missing() : formatNumber(Number(box.value))}
						</dd>
					</div>
				{/each}
			</dl>
			{#if cost || check}
				<p class="coupon-cost">
					{#if cost}
						<span title={m.cost_card_hint()}>
							{cost.incomplete
								? m.cost_card_total_at_least({ total: formatNumber(cost.total) })
								: m.cost_card_total({ total: formatNumber(cost.total) })}
						</span>
					{/if}
					{#if check}
						<RentCheckBadge {check} multiple={data.costs.incomeMultiple} />
					{/if}
				</p>
			{/if}
			{#if breakdownOpen}
				<!-- Unfolds from the tag; its rows are typed in one after another. -->
				<ul
					class="breakdown"
					id="breakdown-{listing.id}"
					in:slide={{ duration: prefersReducedMotion.current ? 0 : 240, easing: cubicOut }}
					out:slide={{ duration: prefersReducedMotion.current ? 0 : 160, easing: cubicOut }}
				>
					{#each result.factors as factor, i (factor.factor)}
						<li class:missing={factor.missing} style:--row={i}>
							<span>{factorLabel[factor.factor]()}</span>
							<span class="breakdown-value">
								{factor.missing ? m.listing_missing() : Math.round(factor.value * 100)}
							</span>
							<span class="muted">{m.feed_breakdown_weight({ weight: factor.weight })}</span>
						</li>
					{/each}
				</ul>
			{/if}
			<div class="coupon-foot">
				<div class="badges">
					{#each listing.sources as source (source.source)}
						<span class="badge">{sourceText(source.source)}</span>
					{/each}
					{#if result.missing.length > 0}
						<button
							type="button"
							class="badge muted"
							aria-expanded={breakdownOpen}
							aria-controls="breakdown-{listing.id}"
							onclick={() => (breakdownFor = breakdownOpen ? null : listing.id)}
						>
							{m.listing_missing_data({ count: result.missing.length })}
						</button>
					{/if}
				</div>
				<div class="coupon-actions">
					{#if filters.view === 'saved' && !listing.notInterested}
						{@const isPicked = pickedInView.includes(listing.id)}
						<label class="compare-pick">
							<input
								type="checkbox"
								checked={isPicked}
								disabled={!isPicked && pickedInView.length >= COMPARE_MAX}
								aria-label={m.compare_pick_of({ name })}
								onchange={() => (picked = togglePicked(pickedInView, listing.id))}
							/>
							<span aria-hidden="true">{m.compare_pick()}</span>
						</label>
					{/if}
					{#if listing.notInterested}
						<form method="POST" action="?/unhide" use:enhance>
							<input type="hidden" name="id" value={listing.id} />
							<button type="submit" class="link save">{m.feed_show_again()}</button>
						</form>
					{:else}
						{#if listing.status === 'new'}
							<form
								method="POST"
								action="?/status"
								use:enhance={() =>
									async ({ result, update }) => {
										await update();
										if (result.type === 'success') {
											notice = { kind: 'saved', id: listing.id, name };
											glow.lightUp();
										}
									}}
							>
								<input type="hidden" name="id" value={listing.id} />
								<input type="hidden" name="status" value="saved" />
								<button type="submit" class="save-button">
									<svg viewBox="0 0 12 16" aria-hidden="true">
										<path d="M1 1h10v14l-5-4-5 4z" />
									</svg>
									{m.feed_save()}
								</button>
							</form>
						{:else}
							<form method="POST" action="?/status" use:enhance class="quick-status">
								<input type="hidden" name="id" value={listing.id} />
								<StatusSelect status={listing.status} label={m.feed_status_of({ name })} />
							</form>
						{/if}
						<form
							method="POST"
							action="?/hide"
							use:enhance={() =>
								async ({ result, update }) => {
									await update();
									if (result.type === 'success') notice = { kind: 'hidden', id: listing.id, name };
								}}
						>
							<input type="hidden" name="id" value={listing.id} />
							<button type="submit" class="link">
								{m.feed_hide()}
							</button>
						</form>
					{/if}
				</div>
			</div>
		</div>
	</li>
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
		</section>
	{:else if filters.view === 'saved'}
		<div id="listings">
			{#each savedGroups as { group, items } (group)}
				<section class="saved-group" aria-labelledby="group-{group}">
					<h2 class="group-title" id="group-{group}">
						{groupLabel[group]()}
						<span class="view-count">{items.length}</span>
					</h2>
					<ul class="listings">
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
		<ul class="listings" id="listings">
			{#each visible as item (item.listing.id)}
				{@render coupon(item)}
			{/each}
		</ul>
	{/if}
{/if}
