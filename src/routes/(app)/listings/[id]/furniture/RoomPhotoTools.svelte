<script lang="ts">
	import { tick } from 'svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { SIDES, type Side } from '#lib/photo-camera.ts';
	import { ringNames, type RoomPhotos } from './room-photos.svelte.ts';

	/**
	 * What goes with the photo of a room (spec 7.21), one thing at a time: which room and wall it
	 * shows, the rings, and then what the picture shows.
	 */
	let {
		photos,
		chosen = $bindable(),
		ondrawing
	}: {
		photos: RoomPhotos;
		/** The piece chosen on the photo. */
		chosen: string | null;
		/** The furniture is to be moved, which is done on the drawing. */
		ondrawing: () => void;
	} = $props();

	const WALLS: Record<Side, () => string> = {
		up: m.fit_photo_up,
		right: m.fit_photo_right,
		down: m.fit_photo_down,
		left: m.fit_photo_left
	};
	const facing = $derived.by(() => {
		if (!photos.room || !photos.side) return '';
		const wall = WALLS[photos.side]();
		return m.fit_photo_facing({
			room: photos.room.name,
			wall: wall[0].toLocaleLowerCase(getLocale()) + wall.slice(1)
		});
	});
	const seen = $derived(photos.standing.filter(({ shown }) => shown));
	const outside = $derived(photos.standing.filter(({ shown }) => !shown));

	/** Which ring is in turn, or chosen, and what to do with it. */
	const turn = $derived.by(() => {
		const { ring, next, rings } = photos;
		if (ring === null) {
			return rings[4] && rings[5] ? m.fit_photo_ready() : m.fit_photo_edges();
		}
		const name = ringNames()[ring];
		if (rings[ring]) return m.fit_photo_ring_chosen({ ring: name });
		if (ring > 3 || next === null) return m.fit_photo_ring_edge({ ring: name });
		return m.fit_photo_ring_next({
			ring: name,
			n: rings.slice(0, 4).filter((at) => at !== null).length + 1
		});
	});
	const height = $derived(
		photos.fit?.camera.ceiling.toLocaleString(getLocale(), {
			minimumFractionDigits: 1,
			maximumFractionDigits: 1
		})
	);

	/** The drawing with the photo's room and wall on it: its doors and windows tell the walls apart. */
	const map = $derived.by(() => {
		const { rooms, room, ratio, side } = photos;
		if (!ratio || rooms.length === 0) return null;
		const high = 100 / ratio;
		const boxes = rooms.map((area) => ({
			x: area.x1 * 100,
			y: area.y1 * high,
			w: (area.x2 - area.x1) * 100,
			h: (area.y2 - area.y1) * high,
			here: area === room
		}));
		const x = Math.min(...boxes.map((box) => box.x)) - 4;
		const y = Math.min(...boxes.map((box) => box.y)) - 4;
		const wide = Math.max(...boxes.map((box) => box.x + box.w)) + 4 - x;
		const tall = Math.max(...boxes.map((box) => box.y + box.h)) + 4 - y;
		const at = boxes.find(({ here }) => here);
		const [l, r, t, b] = at ? [at.x, at.x + at.w, at.y, at.y + at.h] : [0, 0, 0, 0];
		const walls = { up: [l, t, r, t], right: [r, t, r, b], down: [l, b, r, b], left: [l, t, l, b] };
		return {
			size: `${x} ${y} ${wide} ${tall}`,
			high,
			boxes,
			wall: at && side ? walls[side] : null,
			arrow: `translate(${(l + r) / 2} ${(t + b) / 2}) rotate(${side ? SIDES.indexOf(side) * 90 : 0})`
		};
	});

	let title = $state<HTMLElement>();
	let showButton = $state<HTMLButtonElement>();
	let changeButton = $state<HTMLButtonElement>();
	/** The room or the wall was not answered when it was asked for. */
	let unanswered = $state(false);
	/** What was pressed goes away with the step it was in. */
	const land = (node: () => HTMLElement | undefined) =>
		void tick().then(() => node()?.focus({ preventScroll: true }));
	function mark() {
		unanswered = !photos.room || !photos.side;
		if (unanswered) return;
		photos.mark();
		land(() => title);
	}
	function show() {
		if (photos.show()) land(() => changeButton);
	}
	function back(step: 'where' | 'rings') {
		chosen = null;
		photos.step = step;
		land(() => title);
	}
	function undo() {
		photos.undo();
		if (!photos.undoable) land(() => showButton);
	}
	function skip() {
		photos.skip();
		land(() => showButton);
	}
</script>

{#snippet other()}
	<button type="button" class="link tap" onclick={() => photos.choose(null)}>
		{m.fit_photo_other()}
	</button>
{/snippet}

{#if photos.photo && !photos.unsupported}
	{#if photos.missing || !photos.shape}
		<div class="buttons">{@render other()}</div>
	{:else if photos.step === 'where'}
		<h3 tabindex="-1" bind:this={title}>{m.fit_photo_where()}</h3>
		<label class="which">
			{m.fit_photo_room()}
			<select bind:value={photos.roomIndex} required>
				<option value={-1} disabled>{m.fit_photo_room_choose()}</option>
				{#each photos.rooms as area, i (i)}<option value={i}>{area.name}</option>{/each}
			</select>
		</label>
		<fieldset aria-describedby="fit-photo-wall-how">
			<legend>{m.fit_photo_wall()}</legend>
			<p class="muted small" id="fit-photo-wall-how">{m.fit_photo_wall_how()}</p>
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
						<image
							href={photos.picture}
							width="100"
							height={map.high}
							preserveAspectRatio="none"
							transform={photos.mirrored ? 'matrix(-1 0 0 1 100 0)' : undefined}
						/>
						{#each map.boxes as { x, y, w, h, here }, i (i)}
							{#if here}<rect {x} {y} width={w} height={h} />{/if}
						{/each}
						{#if map.wall}
							<line x1={map.wall[0]} y1={map.wall[1]} x2={map.wall[2]} y2={map.wall[3]} />
							<path transform={map.arrow} d="M0 8V-7M-5 -2L0 -8L5 -2" />
						{/if}
					</svg>
				{/if}
			</div>
		</fieldset>
		<div role="status">
			{#if unanswered && (!photos.room || !photos.side)}
				<p class="error">{m.fit_photo_unanswered()}</p>
			{/if}
		</div>
		<div class="buttons">
			<button type="button" onclick={mark}>{m.fit_photo_mark()}</button>
			{@render other()}
		</div>
	{:else if photos.step === 'rings'}
		<h3 tabindex="-1" bind:this={title}>{m.fit_photo_marks()}</h3>
		<!-- As high whatever it says, so that nothing under it moves while a ring is dragged. -->
		<div class="said" role="status" aria-busy={photos.dragging}>
			{#key photos.refused}
				{#if photos.marks && !photos.fit}
					<p class="error">{photos.ordered ? m.fit_photo_unlikely() : m.fit_photo_order()}</p>
				{:else}
					{#if photos.refused > 0}<p class="error">{m.fit_photo_untouched()}</p>{/if}
					{#if photos.fit}
						<p><strong>{m.fit_photo_check({ height: height ?? '' })}</strong></p>
					{/if}
					{#if photos.fit?.unlikely}
						<p class="error">{m.fit_photo_unlikely()}</p>
					{:else}
						<p>{turn}</p>
					{/if}
				{/if}
			{/key}
		</div>
		<div class="buttons">
			<button type="button" bind:this={showButton} onclick={show}>{m.fit_photo_show()}</button>
			{#if photos.undoable}
				<button type="button" class="link tap" onclick={undo}>{m.fit_photo_undo()}</button>
			{/if}
			{#if photos.skippable}
				<button type="button" class="link tap" onclick={skip}>{m.fit_photo_skip()}</button>
			{/if}
		</div>
		<p class="muted small">{facing}</p>
		<div class="buttons">
			<button type="button" class="link tap" onclick={() => back('where')}>
				{m.fit_photo_where_change()}
			</button>
			{@render other()}
		</div>
		<p class="muted small">{m.fit_photo_kept()}</p>
	{:else}
		<div role="status">
			{#if photos.lost}
				<p>{m.fit_photo_lost()}</p>
			{:else if photos.standing.length === 0}
				<p>{m.fit_photo_empty({ room: photos.room?.name ?? '' })}</p>
			{/if}
			{#if photos.fit?.unlikely}<p class="error">{m.fit_photo_unlikely()}</p>{/if}
		</div>
		{#if seen.length > 0}
			<div class="buttons seen" role="group" aria-label={m.fit_photo_seen()}>
				<span aria-hidden="true">{m.fit_photo_seen()}:</span>
				{#each seen as { piece } (piece.id)}
					<button
						type="button"
						class="secondary"
						aria-pressed={piece.id === chosen}
						onclick={() => (chosen = piece.id === chosen ? null : piece.id)}
					>
						{piece.name}
					</button>
				{/each}
			</div>
		{/if}
		{#if outside.length > 0}
			<p>{m.fit_photo_outside({ names: outside.map(({ piece }) => piece.name).join(', ') })}</p>
		{/if}
		{#if photos.standing.length > 0}
			<div>
				<p role="status">{facing}</p>
				<p>
					{m.fit_photo_turned()}
					<button type="button" class="link tap" onclick={() => photos.turnRound()}>
						{m.fit_photo_turn()}
					</button>
				</p>
			</div>
		{/if}
		<div class="buttons">
			<button type="button" class="secondary" onclick={ondrawing}>
				{photos.standing.length > 0 ? m.fit_photo_move() : m.fit_photo_open_drawing()}
			</button>
			<button
				type="button"
				class="secondary"
				bind:this={changeButton}
				onclick={() => back('rings')}
			>
				{m.fit_photo_change()}
			</button>
			{@render other()}
		</div>
		{#if photos.standing.length > 0}<p class="muted small">{m.fit_photo_note()}</p>{/if}
		<p class="muted small">{m.fit_photo_kept()}</p>
	{/if}
{/if}

<style>
	@media (min-width: 40rem) {
		.which {
			max-width: 20rem;
		}
	}

	fieldset {
		min-width: 0;
		margin: 0;
		padding: 0;
		border: 0;
		gap: 0.25rem;
	}

	/* Looks like the question above it, which is a label. */
	legend {
		padding: 0;
		font-size: 1rem;
		letter-spacing: 0.02em;
		text-transform: none;
	}

	.walls {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem;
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
		flex: 0 1 11rem;
		min-width: 0;
		max-height: 11rem;
		border-radius: var(--radius);
		background: var(--color-drawing);
	}

	rect {
		fill: color-mix(in srgb, var(--color-drawing-room) 25%, transparent);
	}

	path,
	line {
		fill: none;
		stroke: var(--color-drawing-room-text);
	}

	path {
		stroke-width: 2;
	}

	line {
		stroke-width: 4;
	}

	div[role='status'] {
		display: grid;
		gap: 0.5rem;
	}

	/* Said when it fills; until then it takes no row, but is there for screen readers. */
	div[role='status']:not(:has(*)) {
		position: absolute;
	}

	.said {
		align-content: start;
		min-height: 8rem;
	}

	.buttons {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem 1rem;
	}

	.buttons .link.tap {
		margin-block: 0;
	}

	.seen [aria-pressed='true'] {
		border-width: 2px;
		background: color-mix(in srgb, var(--color-keyline) 15%, transparent);
	}
</style>
