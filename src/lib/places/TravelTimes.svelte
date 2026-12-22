<script lang="ts">
	// A listing's travel times to the household's places (spec 7.8): one row
	// per place, one column per mode, and under an own place a line with the
	// bus and train time. Used on the listing page and in the map's sheet.
	import { resolve } from '$app/paths';
	import { m } from '#lib/paraglide/messages.js';
	import { MATRIX_MODES, transitPending, travelPending, type TravelRow } from '#lib/places.ts';
	import { placeCategoryLabel, transitText, travelModeLabel, travelText } from './labels.ts';

	type Props = {
		travel: {
			enabled: boolean;
			transitEnabled: boolean;
			hasPosition: boolean;
			rows: TravelRow[];
		};
		/** Fewer words, for the map's sheet. */
		compact?: boolean;
	};

	let { travel, compact = false }: Props = $props();

	let modes = $derived(travel.enabled ? MATRIX_MODES : []);
	let pending = $derived(travel.enabled && travelPending(travel.rows));
	let waitingForTransit = $derived(travel.transitEnabled && transitPending(travel.rows));
	// Without OpenRouteService only the own places have anything to show.
	let rows = $derived(
		travel.enabled ? travel.rows : travel.rows.filter((row) => !row.place.is_default)
	);
</script>

{#if !travel.hasPosition}
	<p class="muted small">{m.travel_no_position()}</p>
{:else if travel.rows.length === 0}
	<p class="muted small">
		{m.travel_no_places()}
		<a class="tap" href={resolve('/(app)/search/places')}>{m.travel_places_link()}</a>
	</p>
{:else if travel.enabled || (travel.transitEnabled && rows.length > 0)}
	<div class="travel-scroll">
		<table class="travel-table" class:compact>
			<thead>
				<tr>
					<th scope="col" class="visually-hidden">{m.travel_place()}</th>
					{#each modes as mode (mode)}
						<th scope="col">{travelModeLabel[mode]()}</th>
					{/each}
				</tr>
			</thead>
			<tbody>
				{#each rows as row (row.place.id)}
					{@const transit = travel.transitEnabled && !row.place.is_default}
					<tr class:has-transit={transit}>
						<th scope="row">
							<span class="place-name">{row.place.name}</span>
							{#if !compact || row.place.is_default}
								<span class="place-kind">{placeCategoryLabel[row.place.category]()}</span>
							{/if}
						</th>
						{#each modes as mode (mode)}
							{@const minutes = row.minutes[mode]}
							<td class:quiet={minutes === null}>
								{#if minutes === undefined}
									<span class="badge muted">{travelText(minutes)}</span>
								{:else}
									{travelText(minutes)}
								{/if}
							</td>
						{/each}
					</tr>
					{#if transit}
						<tr>
							<td class="transit" colspan={modes.length + 1}>
								<span class="visually-hidden">{row.place.name},</span>
								<span class="transit-mode">{travelModeLabel.transit()}:</span>
								{#if row.minutes.transit === undefined}
									<span class="badge muted">{m.transit_searching()}</span>
								{:else}
									{transitText(row)}
								{/if}
							</td>
						</tr>
					{/if}
				{/each}
			</tbody>
		</table>
	</div>
	{#if pending}
		<p class="muted small">{m.travel_pending()}</p>
	{/if}
	{#if waitingForTransit}
		<p class="muted small">{m.transit_pending()}</p>
	{/if}
	{#if !compact}
		{#if travel.transitEnabled && rows.some((row) => !row.place.is_default)}
			<p class="muted small credit">{m.transit_note()}</p>
		{/if}
		{#if travel.enabled}
			<p class="muted small credit">{m.travel_credit()}</p>
		{/if}
	{/if}
{/if}

<style>
	.travel-scroll {
		position: relative;
		overflow-x: auto;
		container-type: inline-size;
	}

	.travel-table {
		width: 100%;
		border-collapse: collapse;
		font-variant-numeric: tabular-nums;
	}

	.travel-table th,
	.travel-table td {
		padding: 0.35rem 0;
		border-bottom: 1px solid var(--color-border);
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

	.travel-table .has-transit th,
	.travel-table .has-transit td {
		border-bottom: 0;
		padding-bottom: 0;
	}

	.travel-table td.transit {
		padding: 0.1rem 0 0.45rem;
		text-align: left;
		white-space: normal;
		font-size: 0.875rem;
	}

	.transit-mode {
		color: var(--color-muted);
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

	.travel-table .badge {
		font-size: 0.75rem;
		white-space: nowrap;
	}

	/* On a phone or with enlarged text the name gets a line of its own,
	   and the three times share the one under it. */
	@container (max-width: 24rem) {
		.travel-table tr {
			display: grid;
			grid-template-columns: repeat(3, minmax(0, 1fr));
			column-gap: 0.5rem;
			border-bottom: 1px solid var(--color-border);
		}

		.travel-table .has-transit {
			border-bottom: 0;
		}

		.travel-table th,
		.travel-table td,
		.travel-table thead th {
			padding-left: 0;
			border-bottom: 0;
			text-align: left;
			white-space: normal;
		}

		.travel-table tbody th,
		.travel-table td.transit {
			grid-column: 1 / -1;
		}

		.travel-table tbody th {
			padding-bottom: 0;
		}

		.place-kind {
			display: inline;
		}
	}

	.credit {
		margin: 0.5rem 0 0;
	}
</style>
