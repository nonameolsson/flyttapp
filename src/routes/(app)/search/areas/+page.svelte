<script lang="ts">
	import { resolve } from '$app/paths';
	import { areasNeedFetch, type SearchArea } from '#lib/area.ts';
	import { areaRefresh } from '#lib/listings/area-refresh.svelte.ts';
	import { sourceLabel } from '#lib/listings/labels.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const landlordById = $derived(new Map(data.landlords.map((l) => [l.id, l])));

	/** The sources searched in an area, by name, for its row. */
	function sources(area: SearchArea): string {
		const names = [
			...(area.qasaArea ? [sourceLabel.qasa()] : []),
			...area.landlords.map((id) => landlordById.get(id)?.name ?? id)
		];
		return names.length > 0 ? names.join(' · ') : m.area_sources_none();
	}
</script>

<svelte:head>
	<title>{m.areas_title()} · {m.search_title()} · {m.app_name()}</title>
</svelte:head>

<header class="page-head">
	<h1>{m.areas_title()}</h1>
	<p class="feed-count">{m.area_count({ count: data.areas.length, max: data.maxAreas })}</p>
</header>
<p class="intro">{m.areas_intro()}</p>

{#if areaRefresh.running || areasNeedFetch(data.household)}
	<p class="fetching" role="status">{m.feed_areas_fetching()}</p>
{/if}

<!-- One stub per area; each opens the area's own page. -->
<ul class="area-list">
	{#each data.areas as area (area.id)}
		{@const town = data.areaTowns[area.id]}
		<li>
			<a class="area-row" href={resolve('/(app)/search/areas/[id]', { id: area.id })}>
				<span class="row-main">
					<span class="row-name">{area.name}</span>
					{#if town}
						<span class="row-place">
							{m.area_town_picked({ municipality: town.municipality, county: town.county })}
						</span>
					{/if}
				</span>
				<span class="row-sources">{sources(area)}</span>
				<span class="row-chevron" aria-hidden="true"></span>
			</a>
		</li>
	{:else}
		<li class="row-empty">{m.areas_none()}</li>
	{/each}
	{#if data.areas.length < data.maxAreas}
		<li>
			<a class="area-row add" href={resolve('/(app)/search/areas/[id]', { id: 'new' })}>
				<span class="plus" aria-hidden="true"></span>{m.area_add_title()}
			</a>
		</li>
	{/if}
</ul>
{#if data.areas.length >= data.maxAreas}
	<p class="muted">{m.error_too_many_areas()}</p>
{/if}

<style>
	.page-head {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		flex-wrap: wrap;
		gap: 0 1rem;
	}

	.page-head .feed-count {
		margin: 0;
	}

	.intro {
		margin: 0 0 1rem;
		max-width: 40rem;
	}

	/* The areas as one ticket, torn into a stub per area */
	.area-list {
		list-style: none;
		margin: 0;
		padding: 0;
		background: var(--color-surface);
		border: 1px solid var(--color-keyline);
		border-radius: var(--radius);
	}

	.area-list li {
		margin: 0;
	}

	.area-list li + li {
		border-top: 1px dashed var(--color-keyline);
	}

	.area-row {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		grid-template-areas: 'main chevron' 'sources chevron';
		align-items: center;
		gap: 0.15rem 0.75rem;
		min-height: 3.5rem;
		padding: 0.75rem 0.85rem;
		color: var(--color-text);
		text-decoration: none;
		transition: background-color 120ms ease-out;
	}

	@media (hover: hover) {
		.area-row:hover {
			background: color-mix(in srgb, var(--color-keyline) 6%, transparent);
		}
	}

	.row-main {
		grid-area: main;
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 0 0.6rem;
		min-width: 0;
	}

	.row-name {
		font-family: var(--font-label);
		font-weight: 700;
		font-size: 1.25rem;
		letter-spacing: 0.03em;
		text-transform: uppercase;
		overflow-wrap: anywhere;
	}

	.row-place {
		font-size: 0.875rem;
		color: var(--color-muted);
	}

	.row-sources {
		grid-area: sources;
		font-size: 0.9rem;
		color: var(--color-muted);
		overflow-wrap: anywhere;
	}

	.row-chevron {
		grid-area: chevron;
		width: 0.75rem;
		height: 0.5rem;
		background: var(--chevron) no-repeat center / contain;
		transform: rotate(-90deg);
	}

	.area-row.add {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		color: var(--color-accent);
		font-family: var(--font-label);
		font-weight: 700;
		letter-spacing: 0.08em;
		text-transform: uppercase;
	}

	.plus {
		flex: none;
		width: 0.8rem;
		height: 0.8rem;
		background:
			linear-gradient(currentColor, currentColor) center / 100% 2px no-repeat,
			linear-gradient(currentColor, currentColor) center / 2px 100% no-repeat;
	}

	.row-empty {
		padding: 0.85rem;
		color: var(--color-muted);
	}

	@media (prefers-reduced-motion: reduce) {
		.area-row {
			transition: none;
		}
	}
</style>
