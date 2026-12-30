<script lang="ts">
	import { tick } from 'svelte';
	import { enhance } from '$app/forms';
	import { formatTime } from '#lib/listings/labels.ts';
	import { kept } from '#lib/optimistic/optimistic.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { Room } from '#lib/furniture.ts';
	import { SUN_DAYS, SUN_TIME_ZONE } from '#lib/sun.ts';
	import { facingLabel, monthLabel } from '#lib/surroundings/labels.ts';
	import type { HomeSun } from './home-sun.svelte.ts';

	/** Under the home in 3D: when the sun reaches each room, and where north is (spec 7.21). */
	let {
		sun,
		rooms,
		plan,
		picture,
		windows,
		saved,
		readNorth,
		mapUrl
	}: {
		sun: HomeSun;
		rooms: Room[];
		plan: string;
		picture: string;
		/** Whether the drawing's windows are known: not read, being read, none found or found. */
		windows: 'unread' | 'busy' | 'none' | 'found';
		/** North is set by a member. */
		saved: boolean;
		/** AI found north on the drawing, so a member's own can be let go of. */
		readNorth: boolean;
		mapUrl: string | null;
	} = $props();

	/** Degrees; lower sun than this comes in on the walls more than on the floor. */
	const LOW = 15;

	let change = $state<HTMLButtonElement>();
	const setting = $derived(sun.turning !== null || !sun.north);
	const clock = (time: number) => formatTime(new Date(time).toISOString(), SUN_TIME_ZONE);
	const facesText = $derived.by(() => {
		const way = facingLabel[sun.faces.way]().toLowerCase();
		return sun.faces.balcony ? m.sun_way_balcony({ way }) : m.sun_way_up({ way });
	});
	const closed = $derived(sun.rooms.filter(({ open }) => !open).map(({ room }) => rooms[room]));

	function done() {
		sun.turning = null;
		void tick().then(() => change?.focus({ preventScroll: true }));
	}
	const save = kept({
		reset: false,
		navigate: false,
		after: (type) => {
			if (type === 'success') done();
		}
	});
</script>

<div class="sun">
	<label class="switch">
		<input type="checkbox" bind:checked={sun.on} />
		{m.sun_show()}
	</label>
	{#if sun.on}
		{#if setting}
			<form method="POST" action="?/north" use:enhance={save}>
				<h3>{m.sun_north_title()}</h3>
				<p>{m.sun_north_how()}</p>
				<div class="plan">
					<img src={picture} alt="" />
					<svg
						viewBox="-50 -50 100 100"
						aria-hidden="true"
						style:transform="rotate({sun.turning ?? 0}deg)"
					>
						<path d="M0 44V-30" />
						<path class="head" d="M0 -46L11 -22H-11Z" />
					</svg>
				</div>
				<label>
					{m.sun_north_slider()}
					<input
						type="range"
						min="0"
						max="355"
						step="5"
						value={sun.turning ?? 0}
						oninput={(event) => (sun.turning = Number(event.currentTarget.value))}
						aria-valuetext={facesText}
					/>
				</label>
				<p class="faces">{facesText}</p>
				{#if mapUrl}
					<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- an outside site -->
					<a class="tap" href={mapUrl} target="_blank" rel="noopener noreferrer">
						{m.sun_north_map()} ↗
					</a>
				{/if}
				<input type="hidden" name="plan" value={plan} />
				<input type="hidden" name="north" value={sun.turning ?? 0} />
				<div class="buttons">
					<button type="submit">{m.sun_north_save()}</button>
					{#if sun.turning !== null}
						<button type="button" class="secondary" onclick={done}>{m.fit_cancel()}</button>
					{/if}
				</div>
			</form>
		{:else}
			<div class="buttons" role="group" aria-label={m.area_sun_col_month()}>
				{#each SUN_DAYS as { month } (month)}
					<button
						type="button"
						class="secondary month"
						aria-pressed={sun.month === month}
						onclick={() => (sun.month = month)}
					>
						{monthLabel[month]()}
					</button>
				{/each}
			</div>
			{#if sun.daylight && sun.time !== null}
				<label>
					<span>{m.sun_time()} <strong>{clock(sun.time)}</strong></span>
					<input
						type="range"
						min={sun.daylight.from}
						max={sun.daylight.to}
						step={15 * 60_000}
						value={sun.time}
						oninput={(event) => (sun.picked = Number(event.currentTarget.value))}
						aria-valuetext={clock(sun.time)}
					/>
				</label>
			{:else}
				<p>{m.sun_never_up()}</p>
			{/if}
			{#if sun.light && sun.light.elevation < LOW && sun.lit.length > 0}
				<p class="muted small">{m.sun_low()}</p>
			{/if}
			<div role="status">
				{#if windows === 'busy'}
					<p class="muted">{m.sun_windows_busy()}</p>
				{:else if windows === 'unread'}
					<p class="muted">{m.sun_windows_unread()}</p>
				{:else if windows === 'none'}
					<p class="muted">{m.sun_windows_none()}</p>
				{/if}
			</div>
			<ul>
				{#each sun.rooms as { room, open, windows: times } (room)}
					{#if open}
						<li class:lit={sun.lit.includes(room)}>
							<span>
								{rooms[room].name}
								{#if sun.lit.includes(room)}<span class="badge">{m.sun_now()}</span>{/if}
							</span>
							<span class:muted={times.length === 0}>
								{times.length === 0
									? m.area_sun_none()
									: times
											.map(({ from, to }) => `${clock(Date.parse(from))}–${clock(Date.parse(to))}`)
											.join(', ')}
							</span>
						</li>
					{/if}
				{/each}
			</ul>
			{#if windows === 'found' && closed.length > 0}
				<p class="muted small">
					{m.sun_no_window({ rooms: closed.map(({ name }) => name).join(', ') })}
				</p>
			{/if}
			<p class="small">
				{sun.north?.by === 'member'
					? m.sun_north_yours()
					: sun.north?.by === 'drawing'
						? m.sun_north_drawing()
						: m.sun_north_balcony()}
				{facesText}
			</p>
			{#if sun.disagrees}
				<p class="check">
					{m.sun_disagrees({ way: facingLabel[sun.disagrees]().toLowerCase() })}
				</p>
			{/if}
			<div class="buttons">
				<button
					type="button"
					class="link tap"
					bind:this={change}
					onclick={() => (sun.turning = (Math.round((sun.north?.at ?? 0) / 5) * 5) % 360)}
				>
					{m.sun_north_change()}
				</button>
				{#if saved && readNorth}
					<form method="POST" action="?/north" use:enhance={save}>
						<input type="hidden" name="plan" value={plan} />
						<input type="hidden" name="north" value="" />
						<button type="submit" class="link tap">{m.sun_north_ai()}</button>
					</form>
				{/if}
			</div>
			<p class="muted small">
				{m.sun_note()}
				{#if !sun.positionKnown}{m.sun_position_missing()}{/if}
			</p>
		{/if}
	{/if}
</div>

<style>
	.sun,
	form {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 0.75rem;
		margin: 0;
	}

	.sun {
		padding-block: 0.25rem;
		border-block: 1px dashed var(--color-keyline);
	}

	.sun > :last-child:not(.switch) {
		margin-bottom: 0.5rem;
	}

	h3 {
		margin: 0;
	}

	.switch {
		display: flex;
		align-items: center;
		gap: 0.6rem;
		min-height: 2.75rem;
	}

	.switch input {
		flex: none;
		width: 1.15em;
		height: 1.15em;
		margin: 0;
	}

	.buttons {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem 0.75rem;
	}

	.buttons .link.tap {
		margin-block: 0;
	}

	.month[aria-pressed='true'] {
		border-width: 2px;
		background: color-mix(in srgb, var(--color-keyline) 15%, transparent);
	}

	input[type='range'] {
		width: 100%;
		min-height: 2.75rem;
	}

	.plan {
		position: relative;
		display: grid;
		place-items: center;
		justify-self: start;
		max-width: 100%;
		background: var(--color-drawing);
	}

	.plan img {
		display: block;
		max-width: 100%;
		max-height: 16rem;
		opacity: 0.6;
	}

	.plan svg {
		position: absolute;
		width: 7rem;
		height: 7rem;
		fill: none;
		stroke: var(--color-drawing-line);
		stroke-width: 6;
	}

	.plan .head {
		fill: var(--color-drawing-line);
		stroke: none;
	}

	.faces,
	.check {
		font-weight: 700;
	}

	div[role='status']:not(:has(*)) {
		display: none;
	}

	ul {
		margin: 0;
		padding: 0;
		list-style: none;
	}

	li {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		gap: 0 0.75rem;
		margin: 0;
		padding: 0.5rem 0;
		font-variant-numeric: tabular-nums;
	}

	li + li {
		border-top: 1px dashed var(--color-keyline);
	}

	li > :last-child {
		text-align: end;
	}

	.lit {
		font-weight: 700;
	}
</style>
