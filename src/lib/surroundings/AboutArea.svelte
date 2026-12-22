<script lang="ts">
	// About the area (spec 7.18): what is close to the home, what may be noisy
	// nearby, and when the sun can reach a wall that faces a way the member
	// picks. The sun needs only the position, so it shows without map data.
	import { formatNumber, formatTime } from '#lib/listings/labels.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { FACINGS, isFacing, possibleSun, SUN_TIME_ZONE, type Facing } from '#lib/sun.ts';
	import {
		CLOSE_BY_LINES,
		CLOSE_BY_RADIUS_M,
		NOISE_RADIUS_M,
		type AreaProfile
	} from '#lib/surroundings.ts';
	import { distanceText, facingLabel, kindLabel, lineLabel, monthLabel } from './labels.ts';

	type Props = {
		listingId: string;
		lat: number;
		lng: number;
		/** Null when the map data could not be had. */
		profile: Promise<AreaProfile | null>;
	};

	let { listingId, lat, lng, profile }: Props = $props();

	const NOISE_SERVICE = 'https://www.trafikverket.se/buller-fastighet';

	// The way the balcony faces is remembered on this device, per home.
	let storageKey = $derived(`facing:${listingId}`);
	// Read after the page is up, so the server and the browser render the same first.
	// eslint-disable-next-line svelte/prefer-writable-derived -- see above
	let facing = $state<Facing | ''>('');
	$effect(() => {
		facing = readFacing(storageKey);
	});
	let sun = $derived(facing ? possibleSun(lat, lng, facing) : null);

	function readFacing(key: string): Facing | '' {
		try {
			const saved = localStorage.getItem(key);
			return isFacing(saved) ? saved : '';
		} catch {
			return '';
		}
	}

	function rememberFacing() {
		try {
			if (facing) localStorage.setItem(storageKey, facing);
			else localStorage.removeItem(storageKey);
		} catch {
			// Private browsing: the choice lasts as long as the page.
		}
	}
</script>

<h4>{m.area_sun_title()}</h4>
<label>
	{m.area_sun_facing()}
	<select bind:value={facing} onchange={rememberFacing}>
		<option value="">{m.area_sun_pick()}</option>
		{#each FACINGS as way (way)}
			<option value={way}>{facingLabel[way]()}</option>
		{/each}
	</select>
</label>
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
							<td>{m.area_sun_hours({ hours: formatNumber(day.hours) })}</td>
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

{#snippet closeBy(lines: AreaProfile['closeBy'], loading: boolean)}
	<h4>{m.area_close_title()}</h4>
	<table aria-hidden={loading}>
		<thead class="visually-hidden">
			<tr>
				<th scope="col">{m.area_col_place()}</th>
				<th scope="col">{m.area_col_distance()}</th>
			</tr>
		</thead>
		<tbody>
			{#each lines as { kinds, nearest } (kinds[0])}
				<tr>
					<th scope="row">
						{nearest ? kindLabel[nearest.kind]() : lineLabel(kinds)}
						{#if nearest?.name}
							<span class="detail">{nearest.name}</span>
						{:else if loading}
							<!-- Most lines get a name: hold its place, so the page does not jump. -->
							<span class="detail">&nbsp;</span>
						{/if}
					</th>
					<td>
						{#if nearest}
							{distanceText(nearest.metres)}
						{:else if !loading}
							<span class="badge muted">{m.area_none_on_map()}</span>
						{/if}
					</td>
				</tr>
			{/each}
		</tbody>
	</table>
{/snippet}

{#await profile}
	{@render closeBy(
		CLOSE_BY_LINES.map((kinds) => ({ kinds, nearest: null })),
		true
	)}
	<div class="wait">
		<p class="muted small" role="status">{m.area_loading()}</p>
	</div>
{:then area}
	{#if area}
		{@render closeBy(area.closeBy, false)}
		<p class="muted small">
			{m.area_close_hint({ distance: distanceText(CLOSE_BY_RADIUS_M) })}
		</p>

		<h4>{m.area_noise_title()}</h4>
		{#if area.noise.length > 0}
			<ul>
				{#each area.noise as source (source.kind)}
					<li>
						{m.area_noise_away({
							what: kindLabel[source.kind](),
							distance: distanceText(source.metres)
						})}
						{#if source.name}<span class="muted small">{source.name}</span>{/if}
					</li>
				{/each}
			</ul>
		{/if}
		{#if !area.noise.some((source) => source.kind !== 'bar')}
			<p>{m.area_noise_none({ distance: distanceText(NOISE_RADIUS_M) })}</p>
		{/if}
		<p class="muted small">{m.area_noise_hint()}</p>
		<ul class="links small">
			<li>
				<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- an outside site -->
				<a href={NOISE_SERVICE} target="_blank" rel="noopener noreferrer">
					{m.area_noise_link()} ↗
				</a>
			</li>
			<li>
				<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- an outside site -->
				<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">
					{m.area_credit()}
				</a>
			</li>
		</ul>
	{:else}
		<p class="muted small" role="status">{m.area_unavailable()}</p>
	{/if}
{:catch}
	<p class="muted small" role="status">{m.area_unavailable()}</p>
{/await}

<style>
	h4 {
		margin: 1.25rem 0 0.35rem;
		font-size: 1rem;
	}

	h4:first-child {
		margin-top: 0;
	}

	table {
		width: 100%;
		border-collapse: collapse;
		font-variant-numeric: tabular-nums;
	}

	tbody th,
	tbody td {
		padding: 0.35rem 0;
		border-bottom: 1px solid var(--color-keyline);
		text-align: left;
		font-weight: normal;
		vertical-align: baseline;
		overflow-wrap: break-word;
	}

	tbody td {
		padding-left: 0.75rem;
		text-align: right;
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

	/* About as tall as the hint and the noise lines that follow. */
	.wait {
		min-height: 15rem;
	}

	.links {
		display: flex;
		flex-wrap: wrap;
		column-gap: 1.5rem;
	}

	.links a {
		display: inline-flex;
		align-items: center;
		min-height: 2.75rem;
	}

	ul {
		margin: 0;
		padding: 0;
		list-style: none;
	}

	p {
		margin: 0.5rem 0 0;
	}

	label {
		max-width: 20rem;
	}

	[aria-live] {
		margin-top: 0.5rem;
	}
</style>
