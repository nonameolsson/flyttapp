<script lang="ts">
	import { tick } from 'svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { SIDES, type Side } from '#lib/photo-camera.ts';
	import type { RoomPhotos } from './room-photos.svelte.ts';

	/** What goes with the photo of a room (spec 7.21): the room, its wall, and what the rings give. */
	let { photos }: { photos: RoomPhotos } = $props();

	const WALLS: Record<Side, () => string> = {
		up: m.fit_photo_up,
		right: m.fit_photo_right,
		down: m.fit_photo_down,
		left: m.fit_photo_left
	};
	const names = (shown: boolean) =>
		photos.standing
			.filter((one) => one.shown === shown)
			.map(({ piece }) => piece.name)
			.join(', ');

	/** The rooms as a small map, as high as it is wide at most. */
	const MAP = 100;
	const map = $derived.by(() => {
		const { rooms, room, ratio, side } = photos;
		if (!room || !ratio) return null;
		const x = Math.min(...rooms.map(({ x1 }) => x1));
		const y = Math.min(...rooms.map(({ y1 }) => y1));
		const wide = Math.max(...rooms.map(({ x2 }) => x2)) - x;
		const high = (Math.max(...rooms.map(({ y2 }) => y2)) - y) / ratio;
		const scale = MAP / Math.max(wide, high);
		const boxes = rooms.map((area) => ({
			x: (area.x1 - x) * scale,
			y: ((area.y1 - y) / ratio) * scale,
			w: (area.x2 - area.x1) * scale,
			h: ((area.y2 - area.y1) / ratio) * scale,
			here: area === room
		}));
		const at = boxes.find(({ here }) => here);
		if (!at) return null;
		const [l, r, t, b] = [at.x, at.x + at.w, at.y, at.y + at.h];
		const wall = { up: [l, t, r, t], right: [r, t, r, b], down: [l, b, r, b], left: [l, t, l, b] }[
			side
		];
		return {
			size: `-3 -3 ${wide * scale + 6} ${high * scale + 6}`,
			boxes,
			wall,
			arrow: `translate(${(l + r) / 2} ${(t + b) / 2}) rotate(${SIDES.indexOf(side) * 90})`
		};
	});
	const height = $derived(
		photos.fit?.camera.ceiling.toLocaleString(getLocale(), {
			minimumFractionDigits: 1,
			maximumFractionDigits: 1
		})
	);

	let changeButton = $state<HTMLButtonElement>();
	let title = $state<HTMLElement>();
	/** What was pressed goes away with the view it was in. */
	function show() {
		if (photos.show()) void tick().then(() => changeButton?.focus({ preventScroll: true }));
	}
	function change() {
		photos.marking = true;
		void tick().then(() => title?.focus({ preventScroll: true }));
	}
</script>

{#snippet other()}
	<button type="button" class="secondary" onclick={() => photos.choose(null)}>
		{m.fit_photo_other()}
	</button>
{/snippet}

{#if photos.photo && !photos.unsupported}
	{#if photos.missing}
		<div class="buttons">{@render other()}</div>
	{:else if photos.marking}
		<h3 tabindex="-1" bind:this={title}>{m.fit_photo_marks()}</h3>
		<p>{m.fit_photo_marks_how()}</p>
		<p class="muted small">{m.fit_photo_marks_tap()}</p>
		<div class="where">
			<label>
				{m.fit_photo_room()}
				<select bind:value={photos.roomIndex}>
					{#each photos.rooms as area, i (i)}<option value={i}>{area.name}</option>{/each}
				</select>
			</label>
			<fieldset aria-describedby="fit-photo-wall-how">
				<legend>{m.fit_photo_wall()}</legend>
				<div class="walls">
					<div>
						{#each SIDES as side (side)}
							<label class="wall">
								<input type="radio" name="photo-wall" value={side} bind:group={photos.side} />
								{WALLS[side]()}
							</label>
						{/each}
					</div>
					{#if map}
						<svg viewBox={map.size} aria-hidden="true">
							{#each map.boxes as { x, y, w, h, here }, i (i)}
								<rect {x} {y} width={w} height={h} class:here />
							{/each}
							<line x1={map.wall[0]} y1={map.wall[1]} x2={map.wall[2]} y2={map.wall[3]} />
							<path transform={map.arrow} d="M0 8V-7M-5 -2L0 -8L5 -2" />
						</svg>
					{/if}
				</div>
			</fieldset>
			<p class="muted small" id="fit-photo-wall-how">{m.fit_photo_wall_how()}</p>
		</div>
		<div role="status">
			{#if photos.hurried}
				<p class="error">{m.fit_photo_untouched()}</p>
			{:else if photos.placed && !photos.fit}
				<p class="error">{photos.ordered ? m.fit_photo_unlikely() : m.fit_photo_order()}</p>
			{:else if photos.fit}
				<p><strong>{m.fit_photo_check({ height: height ?? '' })}</strong></p>
				{#if photos.fit.unlikely}<p class="error">{m.fit_photo_unlikely()}</p>{/if}
			{/if}
		</div>
		<div class="buttons">
			<button type="button" onclick={show}>{m.fit_photo_show()}</button>
			{@render other()}
		</div>
	{:else}
		<div role="status">
			{#if photos.standing.length === 0}
				<p>{m.fit_photo_empty({ room: photos.room?.name ?? '' })}</p>
			{:else}
				{#if names(true)}<p>{m.fit_photo_seen({ names: names(true) })}</p>{/if}
				{#if names(false)}<p>{m.fit_photo_outside({ names: names(false) })}</p>{/if}
			{/if}
			{#if photos.fit?.unlikely}<p class="error">{m.fit_photo_unlikely()}</p>{/if}
		</div>
		<div class="buttons">
			<button type="button" class="secondary" bind:this={changeButton} onclick={change}>
				{m.fit_photo_change()}
			</button>
			{@render other()}
		</div>
		<p class="muted small">{m.fit_photo_note()}</p>
	{/if}
	<p class="muted small">{m.fit_photo_kept()}</p>
{/if}

<style>
	.where {
		display: grid;
		gap: 0.75rem;
	}

	label {
		max-width: 20rem;
	}

	fieldset {
		min-width: 0;
		margin: 0;
		padding: 0;
		border: 0;
	}

	legend {
		padding: 0;
	}

	.walls {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 1rem;
	}

	.wall {
		display: flex;
		align-items: center;
		gap: 0.6rem;
		min-height: 2.75rem;
	}

	.wall input {
		flex: none;
		width: 1.15em;
		height: 1.15em;
		margin: 0;
	}

	svg {
		flex: 0 1 9rem;
		min-width: 0;
		max-height: 10rem;
	}

	rect,
	path {
		fill: none;
		stroke: currentColor;
		stroke-width: 1;
	}

	rect {
		opacity: 0.5;
	}

	rect.here {
		opacity: 1;
		fill: color-mix(in srgb, var(--color-keyline) 20%, transparent);
	}

	path {
		stroke-width: 2;
	}

	line {
		stroke: currentColor;
		stroke-width: 5;
	}

	div[role='status'] {
		display: grid;
		gap: 0.5rem;
	}

	/* Said when it fills; until then it takes no row, but is there for screen readers. */
	div[role='status']:not(:has(*)) {
		position: absolute;
	}

	.buttons {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem 0.75rem;
	}
</style>
