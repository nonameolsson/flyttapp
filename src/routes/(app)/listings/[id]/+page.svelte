<script lang="ts">
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import { m } from '#lib/paraglide/messages.js';
	import { SIMRISHAMN } from '#lib/area.ts';
	import {
		contractLabel,
		factorHint,
		factorLabel,
		formatDate,
		formatNumber,
		formatRent,
		listingName,
		sourceLabel,
		typeLabel
	} from '#lib/listings/labels.ts';
	import { scoreListing } from '#lib/scoring.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	let listing = $derived(data.listing);
	let result = $derived(scoreListing(listing, data.preferences, SIMRISHAMN));

	function yesNo(value: boolean | null): string {
		return value === null ? m.listing_unknown() : value ? m.listing_yes() : m.listing_no();
	}

	function confirmDelete(event: SubmitEvent) {
		if (!confirm(m.listing_delete_confirm())) event.preventDefault();
	}
</script>

<svelte:head>
	<title>{listingName(listing)} · {m.app_name()}</title>
</svelte:head>

<p><a href={resolve('/(app)')}>← {m.listing_back()}</a></p>

<h1>{listingName(listing)}</h1>
{#if listing.title && listing.address}<p class="muted">{listing.title}</p>{/if}
{#if listing.area}<p class="muted">{listing.area}</p>{/if}

{#if listing.removed_at}
	<p class="warning" role="status">
		{m.listing_removed_at_source({ date: formatDate(listing.removed_at) })}
	</p>
{/if}

{#if listing.images.length > 0}
	<div class="gallery">
		{#each listing.images as image (image)}
			<img src={image} alt="" loading="lazy" referrerpolicy="no-referrer" />
		{/each}
	</div>
{/if}

<section class="card">
	<div class="listing-top">
		<h2>{m.listing_score_title()}</h2>
		<span class="score big">{result.score}</span>
	</div>
	{#if result.hidden === 'over_budget'}
		<p class="warning">{m.listing_hidden_over_budget_long()}</p>
	{:else if result.overBudget}
		<p class="warning">{m.listing_over_budget_long()}</p>
	{/if}
	{#if result.hidden === 'too_far'}<p class="warning">{m.listing_hidden_too_far_long()}</p>{/if}
	<table class="breakdown">
		<thead>
			<tr>
				<th scope="col">{m.listing_factor()}</th>
				<th scope="col">{m.listing_factor_value()}</th>
				<th scope="col">{m.listing_factor_weight()}</th>
			</tr>
		</thead>
		<tbody>
			{#each result.factors as factor (factor.factor)}
				<tr class:muted={factor.weight === 0}>
					<th scope="row">
						{factorLabel[factor.factor]()}
						<span class="muted small">{factorHint[factor.factor]()}</span>
					</th>
					<td>
						<meter min="0" max="1" value={factor.value}></meter>
						{Math.round(factor.value * 100)}
						{#if factor.missing}<span class="badge muted">{m.listing_missing()}</span>{/if}
					</td>
					<td>{factor.weight}</td>
				</tr>
			{/each}
		</tbody>
	</table>
	<p class="muted small">{m.listing_score_explained()}</p>
</section>

<section class="card">
	<h2>{m.listing_facts_title()}</h2>
	<dl class="facts-list">
		<dt>{m.listing_field_rent()}</dt>
		<dd>{listing.rent_sek === null ? m.listing_unknown() : formatRent(listing.rent_sek)}</dd>
		{#if listing.utilities_sek !== null}
			<dt>{m.listing_field_utilities()}</dt>
			<dd>{formatRent(listing.utilities_sek)}</dd>
		{/if}
		<dt>{m.listing_field_type()}</dt>
		<dd>{typeLabel[listing.type]()}</dd>
		<dt>{m.listing_field_rooms()}</dt>
		<dd>{listing.rooms === null ? m.listing_unknown() : formatNumber(listing.rooms)}</dd>
		<dt>{m.listing_field_size()}</dt>
		<dd>
			{listing.size_m2 === null
				? m.listing_unknown()
				: m.listing_size({ size: formatNumber(listing.size_m2) })}
		</dd>
		<dt>{m.listing_field_contract()}</dt>
		<dd>{contractLabel[listing.contract_type]()}</dd>
		<dt>{m.listing_field_furnished()}</dt>
		<dd>{yesNo(listing.furnished)}</dd>
		<dt>{m.listing_field_balcony()}</dt>
		<dd>{yesNo(listing.balcony)}</dd>
		<dt>{m.listing_field_garden()}</dt>
		<dd>{yesNo(listing.garden)}</dd>
		<dt>{m.listing_field_build_year()}</dt>
		<dd>{listing.build_year ?? m.listing_unknown()}</dd>
		{#if listing.renovation_year}
			<dt>{m.listing_field_renovation_year()}</dt>
			<dd>{listing.renovation_year}</dd>
		{/if}
		<dt>{m.listing_field_available_from()}</dt>
		<dd>
			{listing.available_from ? formatDate(listing.available_from) : m.listing_unknown()}
			{#if listing.available_to}– {formatDate(listing.available_to)}{/if}
		</dd>
		{#if listing.closes_at}
			<dt>{m.listing_field_closes_at()}</dt>
			<dd>{formatDate(listing.closes_at)}</dd>
		{/if}
		{#if result.distanceKm !== null}
			<dt>{m.listing_field_distance()}</dt>
			<dd>{m.listing_distance({ km: formatNumber(result.distanceKm) })}</dd>
		{/if}
		<dt>{m.listing_field_first_seen()}</dt>
		<dd>{formatDate(listing.first_seen_at)}</dd>
	</dl>
</section>

<section class="card">
	<h2>{m.listing_sources_title()}</h2>
	<ul>
		{#each listing.sources as source (source.source)}
			<li>
				{#if source.url}
					<a href={source.url} target="_blank" rel="noopener noreferrer external">
						{m.listing_open_at({ source: sourceLabel[source.source]() })}
					</a>
				{:else}
					{sourceLabel[source.source]()}
				{/if}
				{#if source.posted_at}
					<span class="muted">· {m.listing_posted({ date: formatDate(source.posted_at) })}</span>
				{/if}
			</li>
		{/each}
	</ul>
</section>

{#if listing.description}
	<section class="card">
		<h2>{m.listing_description_title()}</h2>
		<p class="description">{listing.description}</p>
	</section>
{/if}

{#if listing.created_by}
	<form method="POST" action="?/delete" use:enhance onsubmit={confirmDelete}>
		<button type="submit" class="danger">{m.listing_delete()}</button>
		{#if form?.deleteError}<p class="error" role="alert">{m.error_generic()}</p>{/if}
	</form>
{/if}
