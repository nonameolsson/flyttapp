<script lang="ts">
	// About the area (spec 7.18): first what could decide it, then when the sun
	// can reach the balcony, what is close to the home and what may be noisy
	// nearby. The sun needs only the position, so it shows without map data.
	import { enhance } from '$app/forms';
	import { Autosave } from '#lib/autosave/autosave.svelte.ts';
	import SaveState from '#lib/autosave/SaveState.svelte';
	import { formatTime } from '#lib/listings/labels.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { FACINGS, possibleSun, SUN_TIME_ZONE, type Facing } from '#lib/sun.ts';
	import {
		CLOSE_BY_LINES,
		CLOSE_BY_RADIUS_M,
		highlights,
		NOISE_RADIUS_M,
		type AreaProfile,
		type Nearest
	} from '#lib/surroundings.ts';
	import {
		distanceText,
		facingLabel,
		highlightTexts,
		kindLabel,
		lineLabel,
		monthLabel,
		nameText,
		sunText
	} from './labels.ts';

	type Props = {
		lat: number;
		lng: number;
		/** The way the household has picked, and the way the listing's text says. */
		saved: Facing | null;
		detected: Facing | null;
		/** Null when the map data could not be had. */
		profile: Promise<AreaProfile | null>;
	};

	let { lat, lng, saved, detected, profile }: Props = $props();

	const NOISE_SERVICE = 'https://www.trafikverket.se/buller-fastighet';

	const save = new Autosave({ refresh: false });
	let facing = $derived<Facing | ''>(saved ?? '');
	// Not picked: what the listing says counts.
	let wall = $derived(facing || detected);
	let sun = $derived(wall ? possibleSun(lat, lng, wall) : null);

	/** Undefined while it loads. */
	let area = $state.raw<AreaProfile | null | undefined>(undefined);
	$effect(() => {
		let current = true;
		area = undefined;
		profile.then(
			(answer) => current && (area = answer),
			() => current && (area = null)
		);
		return () => (current = false);
	});

	let top = $derived(area ? highlightTexts(highlights(area)) : []);
	let found = $derived(area ? area.closeBy.flatMap(({ nearest }) => nearest ?? []) : []);
	let missing = $derived(
		area ? area.closeBy.flatMap(({ kinds, nearest }) => (nearest ? [] : lineLabel(kinds))) : []
	);
	/** "Apotek, park eller strand" */
	let missingText = $derived(
		missing.map((label, i) => (i === 0 ? label : label.toLowerCase())).join(', ')
	);
</script>

<!-- One element for all three states, so a screen reader hears the answer arrive. -->
<p class="top" class:muted={!area} role="status">
	{#if area === undefined}
		{m.area_loading()}
	{:else if area === null}
		{m.area_unavailable()}
	{:else if top.length > 0}
		{#each top as text, i (text)}{i > 0 ? ' ' : ''}<span>
				{i < top.length - 1 ? `${text} ·` : text}
			</span>{/each}
	{:else}
		{m.area_noise_none({ distance: distanceText(NOISE_RADIUS_M) })}
	{/if}
</p>

<div class="head">
	<h4>{m.area_sun_title()}</h4>
	<SaveState {save} idle="" />
</div>
<form method="POST" action="?/facing" use:enhance={save.submit} {@attach save.form}>
	<label>
		{m.area_sun_facing()}
		<select name="facing" bind:value={facing}>
			<option value="">
				{detected
					? m.area_sun_from_listing({ direction: facingLabel[detected]() })
					: m.area_sun_pick()}
			</option>
			{#each FACINGS as way (way)}
				<option value={way}>{facingLabel[way]()}</option>
			{/each}
		</select>
	</label>
	<noscript><button type="submit">{m.status_save()}</button></noscript>
</form>
<div aria-live="polite">
	{#if sun}
		<table>
			<thead class="visually-hidden">
				<tr>
					<th scope="col">{m.area_sun_col_month()}</th>
					<th scope="col">{m.area_sun_col_hours()}</th>
				</tr>
			</thead>
			<tbody>
				{#each sun as day (day.month)}
					<tr>
						<th scope="row">
							{monthLabel[day.month]()}
							{#if day.windows.length > 0}
								<span class="detail">
									{day.windows
										.map(
											(window) =>
												`${formatTime(window.from, SUN_TIME_ZONE)}–${formatTime(window.to, SUN_TIME_ZONE)}`
										)
										.join(', ')}
								</span>
							{/if}
						</th>
						{#if day.windows.length > 0}
							<td>{sunText(day.minutes)}</td>
						{:else}
							<td class="quiet">{m.area_sun_none()}</td>
						{/if}
					</tr>
				{/each}
			</tbody>
		</table>
	{/if}
</div>
<p class="muted small">{m.area_sun_hint()}</p>

{#snippet head()}
	<thead class="visually-hidden">
		<tr>
			<th scope="col">{m.area_col_place()}</th>
			<th scope="col">{m.area_col_distance()}</th>
		</tr>
	</thead>
{/snippet}

{#snippet row(place: Nearest)}
	{@const name = nameText(place)}
	<tr>
		<th scope="row">
			{kindLabel[place.kind]()}
			{#if name}<span class="detail">{name}</span>{/if}
		</th>
		<td>{distanceText(place.metres)}</td>
	</tr>
{/snippet}

{#if area}
	<h4>{m.area_close_title()}</h4>
	<table>
		{@render head()}
		<tbody>
			{#each found as place (place.kind)}
				{@render row(place)}
			{/each}
			{#if missingText}
				<tr>
					<th scope="row">{missingText}</th>
					<td><span class="badge muted">{m.area_none_on_map()}</span></td>
				</tr>
			{/if}
		</tbody>
	</table>
	<p class="muted small">
		{m.area_close_hint({ distance: distanceText(CLOSE_BY_RADIUS_M) })}
		<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- an outside site -->
		<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">
			{m.area_credit()}
		</a>
	</p>
{:else if area === undefined}
	<!-- Holds the rows' place, so the page does not jump when they arrive. -->
	<div class="wait" aria-hidden="true">
		<h4>{m.area_close_title()}</h4>
		<table>
			<tbody>
				{#each CLOSE_BY_LINES as kinds (kinds[0])}
					<tr>
						<th scope="row">{lineLabel(kinds)}<span class="detail">&nbsp;</span></th>
						<td></td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
{/if}

<h4>{m.area_noise_title()}</h4>
{#if area}
	{#if area.noise.length > 0}
		<table>
			{@render head()}
			<tbody>
				{#each area.noise as place (place.kind)}
					{@render row(place)}
				{/each}
			</tbody>
		</table>
	{/if}
	{#if !area.noise.some(({ kind }) => kind !== 'bar')}
		<p>{m.area_noise_none({ distance: distanceText(NOISE_RADIUS_M) })}</p>
	{/if}
	<p class="muted small">{m.area_noise_hint()}</p>
{:else if area === undefined}
	<div class="wait-noise"></div>
{/if}
<!-- Needs no map data, so it is there also when the lookup failed. -->
<p class="small">
	<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- an outside site -->
	<a class="service" href={NOISE_SERVICE} target="_blank" rel="noopener noreferrer">
		{m.area_noise_link()} ↗
	</a>
</p>

<style>
	h4 {
		margin: 1.25rem 0 0.35rem;
		font-size: 1rem;
	}

	.top {
		margin: 0;
	}

	/* On a phone the answer often takes two lines: hold their place. */
	@container (max-width: 30rem) {
		.top {
			min-height: 3em;
		}
	}

	/* The sun's heading, and where its last save stands. */
	.head {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		align-items: baseline;
		column-gap: 1rem;
	}

	.head :global(.save-status) {
		margin: 0;
	}

	.wait-noise {
		min-height: 6rem;
	}

	td .badge {
		white-space: nowrap;
	}

	/* A place and its distance stay together when they fit on a line. */
	.top span {
		display: inline-block;
	}

	table {
		width: 100%;
		border-collapse: collapse;
		font-variant-numeric: tabular-nums;
	}

	tbody th,
	tbody td {
		padding: 0.35rem 0;
		border-bottom: 1px solid var(--color-border);
		text-align: left;
		font-weight: normal;
		vertical-align: baseline;
		overflow-wrap: break-word;
	}

	tbody td {
		padding-left: 0.75rem;
		text-align: right;
	}

	tbody tr:last-child > * {
		border-bottom: none;
	}

	.quiet {
		color: var(--color-muted);
		font-size: 0.85rem;
	}

	.detail {
		display: block;
		font-size: 0.8rem;
		color: var(--color-muted);
	}

	/* With much enlarged text there is no room for two columns. */
	@container (max-width: 14rem) {
		tbody tr,
		tbody th,
		tbody td {
			display: block;
		}

		tbody th {
			padding-bottom: 0;
			border-bottom: none;
		}

		tbody td {
			padding: 0 0 0.35rem;
			text-align: left;
		}
	}

	.service {
		display: inline-flex;
		align-items: center;
		min-height: 2.75rem;
	}

	p {
		margin: 0.5rem 0 0;
	}

	label {
		max-width: 20rem;
	}

	select {
		min-height: 2.75rem;
	}

	[aria-live] {
		margin-top: 0.5rem;
	}
</style>
