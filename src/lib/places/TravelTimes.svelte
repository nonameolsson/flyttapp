<script lang="ts">
	// A listing's travel times to the household's places (spec 7.8): one row
	// per place, one column per mode. Used on the listing page and in the
	// map's sheet.
	import { resolve } from '$app/paths';
	import { m } from '#lib/paraglide/messages.js';
	import { TRAVEL_MODES, travelPending, type TravelRow } from '#lib/places.ts';
	import { placeCategoryLabel, travelModeLabel, travelText } from './labels.ts';

	type Props = {
		travel: { enabled: boolean; hasPosition: boolean; rows: TravelRow[] };
		/** Fewer words, for the map's sheet. */
		compact?: boolean;
	};

	let { travel, compact = false }: Props = $props();

	let pending = $derived(travel.enabled && travelPending(travel.rows));
</script>

{#if !travel.hasPosition}
	<p class="muted small">{m.travel_no_position()}</p>
{:else if travel.rows.length === 0}
	<p class="muted small">
		{m.travel_no_places()}
		<a class="tap" href={resolve('/(app)/search/places')}>{m.travel_places_link()}</a>
	</p>
{:else if travel.enabled}
	<div class="travel-scroll">
		<table class="travel-table" class:compact>
			<thead>
				<tr>
					<th scope="col" class="visually-hidden">{m.travel_place()}</th>
					{#each TRAVEL_MODES as mode (mode)}
						<th scope="col">{travelModeLabel[mode]()}</th>
					{/each}
				</tr>
			</thead>
			<tbody>
				{#each travel.rows as row (row.place.id)}
					<tr>
						<th scope="row">
							<span class="place-name">{row.place.name}</span>
							{#if !compact || row.place.is_default}
								<span class="place-kind">{placeCategoryLabel[row.place.category]()}</span>
							{/if}
						</th>
						{#each TRAVEL_MODES as mode (mode)}
							{@const minutes = row.minutes[mode]}
							<td class:quiet={minutes === undefined || minutes === null}>
								{travelText(minutes)}
							</td>
						{/each}
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
	{#if pending}
		<p class="muted small">{m.travel_pending()}</p>
	{/if}
	{#if !compact}
		<p class="muted small credit">{m.travel_credit()}</p>
	{/if}
{/if}

<style>
	.travel-scroll {
		overflow-x: auto;
	}

	.travel-table {
		width: 100%;
		border-collapse: collapse;
		font-variant-numeric: tabular-nums;
	}

	.travel-table th,
	.travel-table td {
		padding: 0.35rem 0;
		border-bottom: 1px solid var(--color-keyline);
		text-align: left;
		font-weight: normal;
		vertical-align: baseline;
	}

	.travel-table thead th {
		font-size: 0.8rem;
		color: var(--color-muted);
		text-align: right;
		padding-left: 0.75rem;
	}

	.travel-table td {
		text-align: right;
		white-space: nowrap;
		padding-left: 0.75rem;
	}

	.travel-table td.quiet {
		color: var(--color-muted);
		font-size: 0.85rem;
	}

	.place-name {
		overflow-wrap: anywhere;
	}

	.place-kind {
		display: block;
		font-size: 0.8rem;
		color: var(--color-muted);
	}

	.compact th,
	.compact td {
		padding: 0.2rem 0;
		font-size: 0.875rem;
	}

	.compact td,
	.compact thead th {
		padding-left: 0.5rem;
	}

	.credit {
		margin: 0.5rem 0 0;
	}
</style>
