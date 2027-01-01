<script lang="ts">
	// A listing's travel times to the household's places (spec 7.8): one row
	// per place, one column per mode, and under an own place a line with the
	// bus and train time. A member who lets the commute count sees their own
	// way of travelling first. Used on the listing page and in the map's sheet.
	import { resolve } from '$app/paths';
	import { m } from '#lib/paraglide/messages.js';
	import {
		commutePlaces,
		MATRIX_MODES,
		transitPending,
		travelPending,
		type CommuteSettings,
		type TravelRow
	} from '#lib/places.ts';
	import {
		placeCategoryLabel,
		transitDetail,
		transitText,
		travelModeLabel,
		travelText
	} from './labels.ts';
	import PlaceSymbol from './PlaceSymbol.svelte';

	type Props = {
		travel: {
			enabled: boolean;
			transitEnabled: boolean;
			transitPaused: boolean;
			hasPosition: boolean;
			rows: TravelRow[];
		};
		/** The member's commute settings, for the way of travelling to lead with. */
		commute: CommuteSettings;
		/** Fewer words, for the map's sheet. */
		compact?: boolean;
		/** Shows a place on the map beside the table. */
		onplace?: (id: string) => void;
		/** The page around the table already offers to add a place. */
		offered?: boolean;
	};

	let { travel, commute, compact = false, offered = false, onplace }: Props = $props();

	let modes = $derived(travel.enabled ? MATRIX_MODES : []);
	let pending = $derived(travel.enabled && travelPending(travel.rows));
	let waitingForTransit = $derived(travel.transitEnabled && transitPending(travel.rows));
	// Without OpenRouteService only the own places have anything to show.
	let rows = $derived(
		travel.enabled ? travel.rows : travel.rows.filter((row) => !row.place.is_default)
	);
	let anyOwn = $derived(travel.rows.some((row) => !row.place.is_default));
	/** The member's own way of travelling, once the commute counts for them. */
	let mine = $derived(commute.weight_commute > 0 ? commute.commute_mode : null);
	let counted = $derived(
		new Set(
			mine
				? commutePlaces(
						travel.rows.map((row) => row.place),
						commute
					).map((place) => place.id)
				: []
		)
	);

	/** Whether a place that counts is further away than the member's maximum. */
	function isOver(row: TravelRow): boolean {
		const minutes = mine && row.minutes[mine];
		return (
			counted.has(row.place.id) &&
			typeof minutes === 'number' &&
			Math.round(minutes) > commute.commute_max_min
		);
	}
</script>

{#snippet over()}
	<span class="over">{m.travel_over_max({ time: travelText(commute.commute_max_min) })}</span>
{/snippet}

{#snippet matrixCells(row: TravelRow)}
	{#each modes as mode (mode)}
		{@const minutes = row.minutes[mode]}
		<td class:quiet={minutes === null} class:carbon={mode === mine && typeof minutes === 'number'}>
			{#if minutes === undefined}
				<span class="badge muted">{travelText(minutes)}</span>
			{:else}
				{travelText(minutes)}
			{/if}
		</td>
	{/each}
{/snippet}

{#snippet transitLine(row: TravelRow)}
	<span class="visually-hidden">{row.place.name},</span>
	<span class="transit-mode">{travelModeLabel.transit()}:</span>
	{#if row.minutes.transit === undefined}
		<span class="badge muted">{m.transit_searching()}</span>
	{:else if mine === 'transit' && typeof row.minutes.transit === 'number' && row.transit?.changes !== null}
		<span class="carbon">{travelText(row.minutes.transit)}</span>, {transitDetail(row)}
	{:else}
		{transitText(row)}
	{/if}
{/snippet}

{#if !travel.hasPosition}
	<p class="muted small">{m.travel_no_position()}</p>
{:else if travel.rows.length === 0 && offered}
	<p class="muted small">{m.travel_none_yet()}</p>
{:else if travel.rows.length === 0}
	<p class="small">
		<a class="tap" href={resolve('/(app)/search/places')}>{m.us_places_none()}</a>
	</p>
{:else if travel.enabled || (travel.transitEnabled && rows.length > 0)}
	{#if !anyOwn && !offered}
		<p>
			<a class={compact ? 'tap' : 'button secondary'} href={resolve('/(app)/search/places')}>
				{m.us_places_none()}
			</a>
		</p>
	{/if}
	<div class="travel-scroll">
		<table class="travel-table" class:compact>
			<thead>
				<tr>
					<th scope="col" class="visually-hidden">{m.travel_place()}</th>
					{#each modes as mode (mode)}
						<th scope="col" class:mine={mode === mine}>{travelModeLabel[mode]()}</th>
					{/each}
				</tr>
			</thead>
			<tbody>
				{#each rows as row (row.place.id)}
					{@const transit = travel.transitEnabled && !row.place.is_default}
					{@const lead = transit && mine === 'transit'}
					<tr class:joined={transit}>
						<th scope="row" colspan={lead ? modes.length + 1 : undefined}>
							{#if onplace}
								<button
									type="button"
									class="link show-place"
									aria-label={m.map_place_show({ name: row.place.name })}
									onclick={() => onplace(row.place.id)}
								>
									<PlaceSymbol category={row.place.category} />
									<span class="place-name">{row.place.name}</span>
								</button>
							{:else}
								<PlaceSymbol category={row.place.category} />
								<span class="place-name">{row.place.name}</span>
							{/if}
							{#if (!compact || row.place.is_default) && row.place.name !== placeCategoryLabel[row.place.category]()}
								<span class="place-kind">{placeCategoryLabel[row.place.category]()}</span>
							{/if}
							{#if !lead && mine !== 'transit' && isOver(row)}{@render over()}{/if}
						</th>
						{#if !lead}{@render matrixCells(row)}{/if}
					</tr>
					{#if transit}
						<tr class:joined={lead && modes.length > 0}>
							<td class="transit" class:lead colspan={modes.length + 1}>
								{@render transitLine(row)}
								{#if lead && isOver(row)}{@render over()}{/if}
							</td>
						</tr>
					{/if}
					{#if lead && modes.length > 0}
						<tr class="others">
							<th scope="row">
								{m.travel_other_ways()}<span class="visually-hidden">, {row.place.name}</span>
							</th>
							{@render matrixCells(row)}
						</tr>
					{/if}
				{/each}
			</tbody>
		</table>
	</div>
	{#if waitingForTransit && travel.transitPaused}
		<p class="muted small credit">{m.transit_paused()}</p>
	{:else if waitingForTransit}
		<p class="muted small credit">{m.transit_pending()}</p>
	{/if}
	{#if pending}
		<p class="muted small credit">{m.travel_pending()}</p>
	{/if}
	{#if anyOwn}
		<p class="small credit">
			<a class="tap" href={resolve('/(app)/search/places')}>
				{m.travel_edit_link()}
			</a>
		</p>
	{/if}
	{#if !compact}
		<p class="muted small credit">
			{[
				travel.transitEnabled && rows.some((row) => !row.place.is_default)
					? m.transit_note()
					: null,
				travel.enabled ? m.travel_credit() : null
			]
				.filter(Boolean)
				.join(' ')}
		</p>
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

	.travel-table .joined th,
	.travel-table .joined td {
		border-bottom: 0;
		padding-bottom: 0;
	}

	.travel-table td.transit {
		padding: 0.1rem 0 0.45rem;
		text-align: left;
		white-space: normal;
		font-size: 0.875rem;
	}

	/* The member's own way of travelling comes first and reads first. */
	.travel-table td.lead {
		padding-block: 0.1rem;
		font-size: 1rem;
	}

	.travel-table .mine {
		color: var(--color-text);
		font-weight: 700;
	}

	.travel-table .others th,
	.travel-table .others td {
		padding-top: 0;
		color: var(--color-muted);
		font-size: 0.875rem;
	}

	.over {
		display: block;
		font-size: 0.875rem;
		font-weight: 700;
	}

	.transit-mode {
		color: var(--color-muted);
	}

	.place-name {
		overflow-wrap: anywhere;
	}

	.show-place {
		display: inline-flex;
		align-items: center;
		gap: 0.4rem;
		min-height: 2.75rem;
		/* A finger's target, without a finger's worth of air in every row. */
		margin-block: -0.6rem;
		text-align: left;
		font-size: inherit;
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

		.travel-table .joined {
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
		max-width: 65ch;
		margin: 0.5rem 0 0;
	}
</style>
