<script lang="ts">
	import { resolve } from '$app/paths';
	import { m } from '#lib/paraglide/messages.js';
	import {
		formatAmount,
		formatNumber,
		formatRent,
		formatShortDate,
		formatShortDateTime,
		listingName,
		statusLabel
	} from '#lib/listings/labels.ts';
	import ListingPhoto from '#lib/listings/ListingPhoto.svelte';
	import { bestColumns } from '#lib/listings/compare.ts';
	import { scoreListing } from '#lib/scoring.ts';
	import { monthlyCost, moveInCost } from '#lib/costs.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const now = new Date();
	let timeZone = $derived(data.preferences.time_zone);

	let columns = $derived(
		data.listings.map((listing) => ({
			listing,
			name: listingName(listing),
			result: scoreListing(listing, data.preferences, data.areas, now),
			cost: monthlyCost(listing, data.costs),
			moveIn: moveInCost(listing, data.costs)
		}))
	);

	type Row = {
		label: string;
		values: (string | null)[];
		/** Numbers behind the values, to mark the best one. */
		best?: Set<number>;
	};

	function row(
		label: string,
		numbers: (number | null | undefined)[],
		format: (value: number) => string,
		better?: 'high' | 'low'
	): Row {
		return {
			label,
			values: numbers.map((n) => (typeof n === 'number' ? format(n) : null)),
			best: better ? bestColumns(numbers, better) : undefined
		};
	}

	function date(value: string | null): string | null {
		return value ? formatShortDate(value, timeZone, now) : null;
	}

	let rows = $derived<Row[]>([
		row(
			m.listing_box_score(),
			columns.map((c) => c.result.score),
			String,
			'high'
		),
		row(
			m.listing_field_rent(),
			columns.map((c) => c.listing.rent_sek),
			formatRent,
			'low'
		),
		{
			...row(
				m.cost_title(),
				columns.map((c) => c.cost?.total),
				formatRent,
				'low'
			),
			// "at least" when part of the cost is unknown.
			values: columns.map((c) =>
				c.cost
					? c.cost.incomplete
						? m.compare_at_least({ amount: formatRent(c.cost.total) })
						: formatRent(c.cost.total)
					: null
			)
		},
		row(
			m.move_in_title(),
			columns.map((c) => c.moveIn?.total),
			formatAmount,
			'low'
		),
		row(
			m.listing_field_rooms(),
			columns.map((c) => c.listing.rooms),
			formatNumber,
			'high'
		),
		row(
			m.listing_field_size(),
			columns.map((c) => c.listing.size_m2),
			(v) => `${formatNumber(v)} m²`,
			'high'
		),
		row(
			m.listing_field_distance(),
			columns.map((c) => c.result.distanceKm),
			(km) => m.listing_distance({ km: formatNumber(km) }),
			'low'
		),
		{
			label: m.listing_field_available_from(),
			values: columns.map((c) => date(c.listing.available_from))
		},
		{
			label: m.listing_field_closes_at(),
			values: columns.map((c) => date(c.listing.closes_at))
		},
		{
			// The household's rating after a viewing (spec 7.15): the mean, then both.
			...row(
				m.rating_compare_row(),
				columns.map((c) =>
					c.listing.rating.mine !== null && c.listing.rating.other !== null
						? (c.listing.rating.mine + c.listing.rating.other) / 2
						: null
				),
				formatNumber,
				'high'
			),
			values: columns.map(({ listing: { rating } }) =>
				rating.mine !== null && rating.other !== null
					? m.rating_compare_value({
							mean: formatNumber((rating.mine + rating.other) / 2),
							a: String(rating.mine),
							b: String(rating.other)
						})
					: rating.rated === 1
						? m.rating_mark_one()
						: null
			)
		},
		{
			label: m.status_title(),
			values: columns.map((c) => statusLabel[c.listing.status]())
		},
		{
			label: m.compare_viewing(),
			values: columns.map((c) =>
				c.listing.viewingAt ? formatShortDateTime(c.listing.viewingAt, timeZone, now) : null
			)
		}
	]);
</script>

<svelte:head>
	<title>{m.compare_title()} · {m.app_name()}</title>
</svelte:head>

<p class="back">
	<a href="{resolve('/(app)')}?view=saved">{m.compare_back()}</a>
</p>
<h1>{m.compare_title()}</h1>
<p class="muted">{m.compare_intro()}</p>

<div class="compare card" role="table" aria-label={m.compare_title()} style:--cols={columns.length}>
	<div class="crow head" role="row">
		<span class="label" role="columnheader"></span>
		{#each columns as { listing, name } (listing.id)}
			<span class="cell" role="columnheader">
				{#if listing.image}
					<ListingPhoto src={listing.image} />
				{/if}
				<a href={resolve('/(app)/listings/[id]', { id: listing.id })}>{name}</a>
				{#if listing.area}<span class="muted small">{listing.area}</span>{/if}
			</span>
		{/each}
	</div>

	{#each rows as { label, values, best } (label)}
		<div class="crow" role="row">
			<span class="label box-label" role="rowheader">{label}</span>
			{#each values as value, i (i)}
				<span class="cell" role="cell" class:missing={value === null} class:best={best?.has(i)}>
					{value ?? m.listing_missing()}
					{#if best?.has(i)}<span class="visually-hidden">({m.compare_best()})</span>{/if}
				</span>
			{/each}
		</div>
	{/each}

	<div class="crow crow-notes" role="row">
		<span class="label box-label" role="rowheader">{m.compare_notes()}</span>
		{#each columns as { listing } (listing.id)}
			<span class="cell" role="cell">
				{#if listing.notes.length === 0}
					<span class="muted">{m.compare_no_notes()}</span>
				{:else}
					{#each listing.notes.slice(0, 2) as note, i (i)}
						<span class="note">
							{note.body}
							{#if note.author}<span class="muted small">· {note.author}</span>{/if}
						</span>
					{/each}
					{#if listing.notes.length > 2}
						<a class="small" href={resolve('/(app)/listings/[id]', { id: listing.id })}>
							{m.compare_more_notes({ count: listing.notes.length - 2 })}
						</a>
					{/if}
				{/if}
			</span>
		{/each}
	</div>
</div>

<style>
	.back {
		margin: 0 0 0.5rem;
	}

	.compare {
		padding: 0;
		overflow: hidden;
	}

	/* Phone: each row's label sits above its values, side by side. */
	.crow {
		display: grid;
		grid-template-columns: repeat(var(--cols), minmax(0, 1fr));
		border-top: 1px solid var(--color-border);
	}

	.crow.head {
		border-top: none;
		align-items: end;
	}

	.label {
		grid-column: 1 / -1;
		padding: 0.5rem 0.6rem 0;
	}

	.head .label {
		display: none;
	}

	.cell {
		display: flex;
		flex-direction: column;
		gap: 0.15rem;
		padding: 0.25rem 0.6rem 0.5rem;
		min-width: 0;
		overflow-wrap: anywhere;
		font-family: var(--font-carbon);
		color: var(--color-text);
	}

	.cell + .cell {
		border-left: 1px dashed var(--color-border);
	}

	.head .cell {
		padding-top: 0.6rem;
		font-family: var(--font-body);
		font-weight: 700;
		line-height: 1.25;
	}

	.head :global(img) {
		width: 100%;
		aspect-ratio: 4 / 3;
		object-fit: cover;
		border-radius: var(--radius);
		border: 1px solid var(--color-keyline);
	}

	.cell.missing {
		color: var(--color-muted);
		font-family: var(--font-body);
	}

	/* The best value of a row carries the lamp's light. */
	.cell.best {
		font-weight: 700;
		color: var(--color-carbon);
		box-shadow: inset 0 -3px 0 var(--color-light);
	}

	.crow-notes .cell {
		font-family: var(--font-body);
		gap: 0.4rem;
	}

	.note {
		white-space: pre-line;
		display: -webkit-box;
		-webkit-line-clamp: 4;
		line-clamp: 4;
		-webkit-box-orient: vertical;
		overflow: hidden;
	}

	/* Wider screens: a label column on the left. */
	@media (min-width: 40rem) {
		.crow {
			grid-template-columns: 11rem repeat(var(--cols), minmax(0, 1fr));
		}

		.label,
		.head .label {
			display: block;
			grid-column: auto;
			padding: 0.6rem;
			align-self: center;
		}

		.cell {
			padding: 0.6rem;
			border-left: 1px dashed var(--color-border);
		}
	}
</style>
