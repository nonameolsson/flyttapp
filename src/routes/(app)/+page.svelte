<script lang="ts">
	import { untrack } from 'svelte';
	import { resolve } from '$app/paths';
	import { m } from '#lib/paraglide/messages.js';
	import {
		factorHint,
		factorLabel,
		formatDate,
		formatDateTime,
		formatNumber,
		listingName,
		sourceLabel,
		statusLabel,
		typeLabel
	} from '#lib/listings/labels.ts';
	import { STATUSES } from '#lib/listings/status.ts';
	import { WEIGHT_FIELDS, type Weights } from '#lib/preferences.ts';
	import { FACTORS, scoreListing } from '#lib/scoring.ts';
	import type {
		ListingSourceName,
		ListingStatusName,
		ListingType
	} from '#lib/supabase/database.types.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	// The sliders start from the saved weights; moving one re-ranks at once,
	// and "Save" keeps the new weights for next time.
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
	let weightsChanged = $derived(
		WEIGHT_FIELDS.some((field) => weights[field] !== data.preferences[field])
	);

	let sourceFilter = $state<'' | ListingSourceName>('');
	let typeFilter = $state<'' | ListingType>('');
	let statusFilter = $state<'' | ListingStatusName>('');
	let showHidden = $state(false);
	let showNotInterested = $state(false);

	const now = new Date();

	let scored = $derived(
		data.listings
			.map((listing) => ({
				listing,
				result: scoreListing(listing, { ...data.preferences, ...weights }, data.areas, now)
			}))
			.sort((a, b) => b.result.score - a.result.score)
	);

	let filtered = $derived(
		scored.filter(
			({ listing }) =>
				(!sourceFilter || listing.sources.some((s) => s.source === sourceFilter)) &&
				(!typeFilter || listing.type === typeFilter) &&
				(!statusFilter || listing.status === statusFilter)
		)
	);
	let notInterestedCount = $derived(filtered.filter(({ listing }) => listing.notInterested).length);
	let interesting = $derived(
		filtered.filter(({ listing }) => showNotInterested || !listing.notInterested)
	);
	let visible = $derived(interesting.filter(({ result }) => showHidden || !result.hidden));
	let hiddenCount = $derived(interesting.filter(({ result }) => result.hidden).length);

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
	<a class="button" href={resolve('/(app)/listings/new')}>{m.feed_add_listing()}</a>
</div>

{#if data.failingSources.length > 0}
	<p class="warning" role="status">
		{m.feed_source_failing({
			sources: data.failingSources
				.map((s) => (s in sourceLabel ? sourceLabel[s as ListingSourceName]() : s))
				.join(', ')
		})}
	</p>
{/if}

{#if data.areas.length === 0}
	<p class="warning" role="status">
		{m.feed_no_areas()}
		<a href={resolve('/(app)/household')}>{m.feed_no_areas_link()}</a>
	</p>
{/if}

<div class="controls">
	<details class="card weights" open={weightsChanged || undefined}>
		<summary>{m.weights_title()}</summary>
		<p class="muted">{m.weights_intro()}</p>
		<form method="POST" action="?/weights">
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
			<button type="submit" disabled={!weightsChanged}>{m.weights_save()}</button>
			{#if data.weightsSaved && !weightsChanged}<p role="status" class="success">
					{m.weights_saved()}
				</p>{/if}
			{#if form?.weightsError}<p class="error" role="alert">{m.error_generic()}</p>{/if}
		</form>
	</details>

	<details
		class="card filters-panel"
		open={Boolean(sourceFilter || typeFilter || statusFilter || showHidden || showNotInterested) ||
			undefined}
	>
		<summary>{m.feed_filters_title()}</summary>
		<div class="filters">
			<label>
				{m.feed_filter_source()}
				<select bind:value={sourceFilter}>
					<option value="">{m.feed_filter_all()}</option>
					{#each Object.entries(sourceLabel) as [value, label] (value)}
						<option {value}>{label()}</option>
					{/each}
				</select>
			</label>
			<label>
				{m.feed_filter_type()}
				<select bind:value={typeFilter}>
					<option value="">{m.feed_filter_all()}</option>
					{#each Object.entries(typeLabel) as [value, label] (value)}
						<option {value}>{label()}</option>
					{/each}
				</select>
			</label>
			<label>
				{m.feed_filter_status()}
				<select bind:value={statusFilter}>
					<option value="">{m.feed_filter_all()}</option>
					{#each STATUSES as status (status)}
						<option value={status}>{statusLabel[status]()}</option>
					{/each}
				</select>
			</label>
			{#if hiddenCount > 0}
				<label class="checkbox">
					<input type="checkbox" bind:checked={showHidden} />
					{m.feed_show_hidden({ count: hiddenCount })}
				</label>
			{/if}
			{#if notInterestedCount > 0}
				<label class="checkbox">
					<input type="checkbox" bind:checked={showNotInterested} />
					{m.feed_show_not_interested({ count: notInterestedCount })}
				</label>
			{/if}
		</div>
	</details>
</div>

{#if data.listings.length === 0}
	<section class="card">
		<p>{m.feed_empty()}</p>
		<p><a href={resolve('/(app)/listings/new')}>{m.feed_add_listing()}</a></p>
	</section>
{:else if visible.length === 0}
	<p class="muted">{m.feed_none_match()}</p>
{:else}
	<p class="feed-count">{m.feed_count({ count: visible.length })}</p>
	<ul class="listings">
		{#each visible as { listing, result } (listing.id)}
			<li class="coupon" class:dimmed={result.hidden || listing.notInterested}>
				<div
					class="stub"
					title={FACTORS.map(
						(f, i) => `${factorLabel[f]()}: ${Math.round(result.factors[i].value * 100)}`
					).join('\n')}
				>
					<span class="stub-label">{m.listing_box_score()}</span>
					<span class="stub-score">{result.score}</span>
				</div>
				<div class="coupon-body">
					<div class="coupon-head">
						<div class="coupon-aside">
							{#if listing.image}
								<img
									class="coupon-photo"
									src={listing.image}
									alt=""
									loading="lazy"
									referrerpolicy="no-referrer"
								/>
							{/if}
							{#if listing.status !== 'new'}
								<span class="stamp status">
									{listing.status === 'viewing_booked' && listing.viewingAt
										? m.status_viewing_on({
												date: formatDateTime(listing.viewingAt, data.preferences.time_zone)
											})
										: statusLabel[listing.status]()}
								</span>
							{/if}
							{#if listing.notInterested}
								<span class="badge muted">{m.feed_not_interested()}</span>
							{/if}
							{#if result.score >= data.preferences.alert_threshold}
								<span class="stamp good">{m.listing_strong_match()}</span>
							{/if}
							{#if result.hidden === 'over_budget'}
								<span class="stamp">{m.listing_hidden_over_budget()}</span>
							{:else if result.overBudget}
								<span class="stamp">{m.listing_over_budget()}</span>
							{/if}
							{#if result.hidden === 'too_far'}<span class="stamp">
									{m.listing_hidden_too_far()}
								</span>{/if}
						</div>
						<div>
							<a class="coupon-title" href={resolve('/(app)/listings/[id]', { id: listing.id })}>
								{listingName(listing)}
							</a>
							<p class="coupon-meta">
								{[
									listing.area,
									typeLabel[listing.type](),
									result.distanceKm !== null
										? m.listing_distance({ km: formatNumber(result.distanceKm) })
										: null
								]
									.filter(Boolean)
									.join(' · ')}
							</p>
							<p class="coupon-meta">
								{m.listing_posted({
									date: formatDate(postedAt(listing.sources, listing.first_seen_at))
								})}
								{#if listing.available_from}
									· {m.listing_available_from({ date: formatDate(listing.available_from) })}
								{/if}
							</p>
						</div>
					</div>
					<dl class="fact-boxes">
						<div>
							<dt class="box-label">{m.listing_field_rent()}</dt>
							<dd>{listing.rent_sek === null ? '–' : formatNumber(listing.rent_sek)}</dd>
						</div>
						<div>
							<dt class="box-label">{m.listing_field_rooms()}</dt>
							<dd>{listing.rooms === null ? '–' : formatNumber(listing.rooms)}</dd>
						</div>
						<div>
							<dt class="box-label">{m.listing_box_size()}</dt>
							<dd>{listing.size_m2 === null ? '–' : formatNumber(listing.size_m2)}</dd>
						</div>
					</dl>
					<div class="coupon-foot">
						{#each listing.sources as source (source.source)}
							<span class="badge">{sourceLabel[source.source]()}</span>
						{/each}
						{#if result.missing.length > 0}
							<span
								class="badge muted"
								title={result.missing.map((f) => factorLabel[f]()).join(', ')}
							>
								{m.listing_missing_data({ count: result.missing.length })}
							</span>
						{/if}
					</div>
				</div>
			</li>
		{/each}
	</ul>
{/if}
