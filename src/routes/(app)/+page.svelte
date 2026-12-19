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
		formatDay,
		formatNumber,
		formatShortDate,
		formatShortDateTime,
		formatTime,
		listingName,
		sourceLabel,
		statusLabel,
		typeLabel
	} from '#lib/listings/labels.ts';
	import {
		autoHidden,
		filtersFromUrl,
		filtersToUrl,
		hasFilters,
		newSince,
		NO_FILTERS,
		parseNewIds,
		verdict,
		type FeedFilters
	} from '#lib/listings/feed.ts';
	import { STATUSES } from '#lib/listings/status.ts';
	import { Autosave } from '#lib/autosave/autosave.svelte.ts';
	import SaveState from '#lib/autosave/SaveState.svelte';
	import { WEIGHT_FIELDS, type Weights } from '#lib/preferences.ts';
	import { FACTORS, scoreListing } from '#lib/scoring.ts';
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
		const current = untrack(() => page.url);
		const next = filtersToUrl(current.searchParams, filters).toString();
		if (next !== current.searchParams.toString()) {
			const url = `${resolve('/(app)')}${next ? `?${next}` : ''}`;
			// Only the query changes; the path above comes from resolve().
			// eslint-disable-next-line svelte/no-navigation-without-resolve
			void replaceState(url, page.state);
		}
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
				(!filters.type || listing.type === filters.type) &&
				(!filters.status || listing.status === filters.status)
		)
	);
	let notInterestedCount = $derived(filtered.filter(({ listing }) => listing.notInterested).length);
	let interesting = $derived(
		filtered.filter(({ listing }) => filters.showNotInterested || !listing.notInterested)
	);
	let visible = $derived(interesting.filter(({ hidden }) => filters.showHidden || !hidden));
	let hiddenCount = $derived(interesting.filter(({ hidden }) => hidden).length);
	let newCount = $derived(visible.filter(({ isNew }) => isNew).length);

	// One score breakdown open at a time.
	let breakdownFor = $state<string | null>(null);
	// The listing just marked "not interested", for undo.
	let undo = $state<{ id: string; name: string } | null>(null);

	function clearFilters() {
		filters = { ...NO_FILTERS };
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
			sources: data.failingSources
				.map((s) => (s in sourceLabel ? sourceLabel[s as keyof typeof sourceLabel]() : s))
				.join(', ')
		})}
	</p>
{/if}

{#if data.areas.length === 0}
	<p class="warning" role="status">
		{m.feed_no_areas()}
		<a href={resolve('/(app)/household/areas')}>{m.feed_no_areas_link()}</a>
	</p>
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

	<details
		class="card filters-panel"
		open={Boolean(filters.source || filters.type || filters.status) || undefined}
	>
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
			<label>
				{m.feed_filter_status()}
				<select bind:value={filters.status}>
					<option value="">{m.feed_filter_all()}</option>
					{#each STATUSES as status (status)}
						<option value={status}>{statusLabel[status]()}</option>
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

{#if undo}
	<div class="undo-slip" role="status">
		<span>{m.feed_hidden_undo({ name: undo.name })}</span>
		<form
			method="POST"
			action="?/unhide"
			use:enhance={() =>
				async ({ result, update }) => {
					await update();
					if (result.type === 'success') undo = null;
				}}
		>
			<input type="hidden" name="id" value={undo.id} />
			<button type="submit" class="link">{m.feed_undo()}</button>
		</form>
	</div>
{/if}

{#if data.listings.length === 0}
	<section class="card">
		<p>{m.feed_empty()}</p>
		<p><a href={resolve('/(app)/listings/new')}>{m.feed_add_listing()}</a></p>
	</section>
{:else}
	<div class="feed-count">
		<span>{m.feed_count({ shown: visible.length, total: filtered.length })}</span>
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
		{#if notInterestedCount > 0}
			<button
				type="button"
				class="count-toggle"
				aria-pressed={filters.showNotInterested}
				onclick={() => (filters.showNotInterested = !filters.showNotInterested)}
			>
				{m.feed_not_interested_toggle({ count: notInterestedCount })}
			</button>
		{/if}
	</div>

	{#if visible.length === 0}
		<section class="card empty">
			<p>{m.feed_none_match()}</p>
			{#if filtering}
				<button type="button" class="secondary" onclick={clearFilters}>
					{m.feed_clear_filters()}
				</button>
			{/if}
		</section>
	{:else}
		<ul class="listings" id="listings">
			{#each visible as { listing, result, hidden, verdict: stamp, isNew } (listing.id)}
				{@const name = listingName(listing)}
				{@const breakdownOpen = breakdownFor === listing.id}
				<li class="coupon" class:dimmed={hidden || listing.notInterested}>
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
						<h2 class="coupon-heading">
							<a class="coupon-title" href={resolve('/(app)/listings/[id]', { id: listing.id })}>
								{name}
							</a>
						</h2>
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
						{#if isNew || listing.status !== 'new' || stamp || listing.notInterested}
							<div class="stamps">
								{#if isNew}<span class="stamp new">{m.listing_new()}</span>{/if}
								{#if listing.status !== 'new'}
									<span class="stamp status">
										{listing.status === 'viewing_booked' && listing.viewingAt
											? m.status_viewing_on({
													date: formatShortDateTime(listing.viewingAt, timeZone, now)
												})
											: statusLabel[listing.status]()}
									</span>
								{/if}
								{#if stamp === 'strong_match'}
									<span
										class="stamp good"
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
								{#if listing.notInterested}
									<span class="badge muted">{m.feed_not_interested()}</span>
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
						{#if breakdownOpen}
							<ul class="breakdown" id="breakdown-{listing.id}">
								{#each result.factors as factor (factor.factor)}
									<li class:missing={factor.missing}>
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
									<span class="badge">{sourceLabel[source.source]()}</span>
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
							{#if !listing.notInterested}
								<div class="coupon-actions">
									{#if listing.status === 'new'}
										<form method="POST" action="?/save" use:enhance>
											<input type="hidden" name="id" value={listing.id} />
											<button type="submit" class="link save">{m.feed_save()}</button>
										</form>
									{/if}
									<form
										method="POST"
										action="?/hide"
										use:enhance={() =>
											async ({ result, update }) => {
												await update();
												if (result.type === 'success') undo = { id: listing.id, name };
											}}
									>
										<input type="hidden" name="id" value={listing.id} />
										<button type="submit" class="link" title={m.feed_not_interested()}>
											{m.feed_hide()}
										</button>
									</form>
								</div>
							{/if}
						</div>
					</div>
				</li>
			{/each}
		</ul>
	{/if}
{/if}
