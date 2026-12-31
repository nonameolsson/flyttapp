<script lang="ts">
	import { tick } from 'svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { MAX_PIECES, type Merit, type Side, type Suggestion } from '#lib/furnish-room.ts';
	import type { Furnishing } from './furnishing.svelte.ts';

	/** Beside the drawing: choose a room and its furniture, and look at ways to place it (spec 7.21). */
	let {
		furnishing,
		onuse,
		onclose,
		onshow
	}: {
		furnishing: Furnishing;
		onuse: () => void;
		onclose: () => void;
		/** Another suggestion is on the drawing. */
		onshow: () => void;
	} = $props();

	const merits: Record<Merit, () => string> = {
		bed_sides: m.furnish_merit_bed,
		sofa_tv: m.furnish_merit_tv,
		desk_window: m.furnish_merit_desk,
		chairs: m.furnish_merit_chairs,
		wide_way: m.furnish_merit_way,
		most_floor: m.furnish_merit_floor,
		free_window: m.furnish_merit_window,
		backs: m.furnish_merit_backs,
		reach: m.furnish_merit_reach
	};
	const sides = {
		up: m.furnish_by_up,
		right: m.furnish_by_right,
		down: m.furnish_by_down,
		left: m.furnish_by_left
	};
	const spots = {
		up: m.furnish_spot_up,
		right: m.furnish_spot_right,
		down: m.furnish_spot_down,
		left: m.furnish_spot_left,
		middle: m.furnish_spot_middle
	};
	const standsBy = ({ name, side }: { name: string; side: Side | null }) =>
		side ? sides[side]({ name }) : m.furnish_by_floor({ name });
	const nameOf = ({ main, apart }: Suggestion) =>
		apart
			? `${standsBy(main)}, ${'spot' in apart ? spots[apart.spot]() : standsBy(apart)}`
			: standsBy(main);
	const listed = (names: string[]) => new Intl.ListFormat(getLocale()).format(names);

	let title = $state<HTMLElement>();
	let answer = $state<HTMLElement>();

	const roomName = $derived(furnishing.rooms.find(({ i }) => i === furnishing.room)?.name ?? '');
	const LISTED = 3;
	const names = $derived.by(() => {
		const all = furnishing.blocked.map(({ name }) => name);
		const shown = all.length > LISTED + 1 ? all.slice(0, LISTED) : all;
		if (shown.length < all.length) shown.push(m.furnish_more({ count: all.length - shown.length }));
		return listed(shown);
	});

	let list = $state<HTMLElement>();
	/** Takes the keyboard's place when what had it is gone: the suggestion that is looked at. */
	export function focus() {
		const shown = list?.querySelector<HTMLElement>('[aria-pressed="true"]');
		(shown ?? answer ?? title)?.focus({ preventScroll: true });
	}

	/** The button that was pressed is gone, so the keyboard's place goes to what came instead. */
	async function land(node: () => HTMLElement | undefined) {
		await tick();
		node()?.focus({ preventScroll: true });
	}
	async function search(start: () => Promise<void> | void) {
		const searching = start();
		void land(() => answer ?? title);
		await searching;
		if (furnishing.suggestions.length > 0) onshow();
	}
	function change() {
		furnishing.back();
		void land(() => title);
	}
</script>

{#snippet option({ piece, where, placed }: (typeof furnishing.choices.here)[number], here: boolean)}
	<li>
		<label class="pick">
			<input
				type="checkbox"
				checked={furnishing.picked.includes(piece.id)}
				onchange={(event) => furnishing.tick(piece.id, event.currentTarget.checked)}
			/>
			<span>
				{piece.name}
				<span class="muted small">{piece.width_cm} × {piece.depth_cm} cm</span>
				{#if furnishing.aside.includes(piece.id)}
					<span class="muted small">· {m.furnish_aside()}</span>
				{:else if !here}
					<span class="muted small">
						· {where
							? m.furnish_stands_in({ room: where })
							: placed
								? m.furnish_no_room()
								: m.furnish_not_placed()}
					</span>
				{/if}
			</span>
		</label>
	</li>
{/snippet}

<div class="furnish">
	{#if furnishing.busy || furnishing.found}
		<div class="answer" tabindex="-1" role="status" bind:this={answer}>
			{#if furnishing.busy}
				<p>{m.furnish_busy({ room: roomName })}</p>
			{:else if furnishing.suggestions.length > 0}
				<p>
					<strong>
						{furnishing.suggestions.length === 1
							? m.furnish_found_one({ room: roomName })
							: m.furnish_found({ count: furnishing.suggestions.length, room: roomName })}
					</strong>
					{m.furnish_nothing_moved()}
				</p>
			{:else}
				<p><strong>{m.furnish_blocked({ room: roomName })}</strong></p>
				<p>{m.furnish_blocked_by({ names })}</p>
			{/if}
		</div>
		{#if furnishing.suggestions.length > 0}
			{#if furnishing.leaving.length > 0}
				<p>{m.furnish_leaves({ names: listed(furnishing.leaving.map(({ name }) => name)) })}</p>
			{/if}
			<ol bind:this={list}>
				{#each furnishing.suggestions as suggestion, i (i)}
					<li>
						<button
							type="button"
							class="secondary suggestion"
							aria-pressed={furnishing.shown === i}
							onclick={() => {
								furnishing.show(i);
								onshow();
							}}
						>
							{#if furnishing.space}
								{@const { width, depth, doors, walls, taken } = furnishing.space}
								<!-- The words beside it say what a screen reader needs. -->
								<svg viewBox="-12 -12 {width + 24} {depth + 24}" aria-hidden="true">
									<rect class="floor" {width} height={depth} />
									{#each taken as box, k (k)}
										<rect
											class="closet"
											x={box.x1}
											y={box.y1}
											width={box.x2 - box.x1}
											height={box.y2 - box.y1}
										/>
									{/each}
									{#each furnishing.staysIn(i) as { id, box } (id)}
										<rect
											class="stays"
											x={box.x1}
											y={box.y1}
											width={box.x2 - box.x1}
											height={box.y2 - box.y1}
										/>
									{/each}
									{#each furnishing.sketches[i] ?? [] as { id, x, y, w, d, turn } (id)}
										<rect
											class="piece"
											x={-w / 2}
											y={-d / 2}
											width={w}
											height={d}
											transform="translate({x} {y}) rotate({turn})"
										/>
									{/each}
									<rect class="wall" {width} height={depth} />
									{#each walls.filter(({ window }) => window) as { side, from, to }, k (k)}
										{@const across = side % 2 === 1}
										{@const edge = side === 1 ? width : side === 2 ? depth : 0}
										<line
											class="window"
											x1={across ? edge : from}
											x2={across ? edge : to}
											y1={across ? from : edge}
											y2={across ? to : edge}
										/>
									{/each}
									{#each doors as { side, box }, k (k)}
										{@const across = side % 2 === 1}
										{@const edge = side === 1 ? width : side === 2 ? depth : 0}
										<line
											class="door"
											x1={across ? edge : box.x1}
											x2={across ? edge : box.x2}
											y1={across ? box.y1 : edge}
											y2={across ? box.y2 : edge}
										/>
									{/each}
								</svg>
							{/if}
							<span class="words">
								<strong>{i + 1}. {nameOf(suggestion)}</strong>
								<span class="merit">
									{furnishing.isChanged(i) ? m.furnish_changed() : merits[suggestion.merit]()}
								</span>
							</span>
						</button>
					</li>
				{/each}
			</ol>
			<div class="buttons">
				<button type="button" onclick={onuse}>
					{m.furnish_use({ n: (furnishing.shown ?? 0) + 1 })}
				</button>
				<button type="button" class="secondary" onclick={change}>{m.furnish_change()}</button>
				<button type="button" class="secondary" onclick={onclose}>{m.fit_cancel()}</button>
			</div>
			<p class="muted small">
				{m.furnish_adjust()}
				{m.furnish_note()}
				{#if furnishing.unknown}{m.furnish_unknown()}{/if}
			</p>
		{:else}
			<div class="buttons">
				{#if !furnishing.busy}
					<button
						type="button"
						onclick={() => search(() => furnishing.without(furnishing.blocked.map(({ id }) => id)))}
					>
						{furnishing.blocked.length === 1
							? m.furnish_without({ name: furnishing.blocked[0].name })
							: m.furnish_without_them()}
					</button>
					<button type="button" class="secondary" onclick={change}>{m.furnish_change()}</button>
				{/if}
				<button type="button" class="secondary" onclick={onclose}>{m.fit_cancel()}</button>
			</div>
		{/if}
	{:else}
		<p tabindex="-1" bind:this={title}>{m.furnish_how()}</p>
		<label class="room">
			{m.furnish_room()}
			<select
				value={String(furnishing.room)}
				onchange={(event) => furnishing.choose(Number(event.currentTarget.value))}
			>
				{#each furnishing.rooms as { i, name } (i)}
					<option value={String(i)}>{name}</option>
				{/each}
			</select>
		</label>
		<fieldset>
			<legend>{m.furnish_pieces()}</legend>
			{#if furnishing.choices.here.length > 0}
				<ul>
					{#each furnishing.choices.here as choice (choice.piece.id)}
						{@render option(choice, true)}
					{/each}
				</ul>
				<p class="muted small">{m.furnish_stays()}</p>
			{:else}
				<p class="muted">{m.furnish_none_here({ room: roomName })}</p>
			{/if}
			{#if furnishing.choices.others.length > 0}
				{#key furnishing.room}
					<details open={furnishing.choices.here.length === 0}>
						<summary>{m.furnish_others({ count: furnishing.choices.others.length })}</summary>
						<ul>
							{#each furnishing.choices.others as choice (choice.piece.id)}
								{@render option(choice, false)}
							{/each}
						</ul>
					</details>
				{/key}
			{/if}
		</fieldset>
		<p class="small" role="status">
			{#if furnishing.tooMany}
				{m.furnish_too_many({ max: MAX_PIECES })}
			{:else if furnishing.picked.length === 0}
				{m.furnish_pick_some()}
			{/if}
		</p>
		<div class="buttons">
			<button
				type="button"
				disabled={furnishing.picked.length === 0 || furnishing.tooMany}
				onclick={() => search(() => furnishing.search())}
			>
				{m.furnish_search()}
			</button>
			<button type="button" class="secondary" onclick={onclose}>{m.fit_cancel()}</button>
		</div>
	{/if}
</div>

<style>
	.furnish {
		display: grid;
		gap: 0.75rem;
	}

	[tabindex='-1']:focus {
		outline: none;
	}

	.answer {
		display: grid;
		gap: 0.25rem;
	}

	.room {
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
		font-weight: 700;
	}

	ul,
	ol {
		margin: 0;
		padding: 0;
		list-style: none;
	}

	li {
		margin: 0;
	}

	ol {
		display: grid;
		gap: 0.5rem;
	}

	.pick {
		display: flex;
		align-items: center;
		gap: 0.6rem;
		min-height: 2.75rem;
		overflow-wrap: anywhere;
	}

	.pick input {
		flex: none;
		width: 1.15em;
		height: 1.15em;
		margin: 0;
	}

	summary {
		padding-block: 0.7rem;
	}

	p[role='status']:empty {
		display: none;
	}

	.buttons {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem 0.75rem;
	}

	.suggestion {
		display: flex;
		/* With large text the words go under the drawing. */
		flex-wrap: wrap;
		align-items: center;
		justify-content: start;
		gap: 0.5rem 0.75rem;
		width: 100%;
		padding: 0.5rem;
		letter-spacing: 0;
		text-align: left;
		text-transform: none;
	}

	.suggestion[aria-pressed='true'] {
		outline: 2px solid var(--color-keyline);
		outline-offset: 0;
		background: color-mix(in srgb, var(--color-keyline) 15%, transparent);
	}

	.suggestion:focus-visible {
		outline: 3px solid var(--color-accent);
		outline-offset: 3px;
	}

	.words {
		flex: 1 1 9rem;
		display: grid;
		min-width: 0;
		gap: 0.15rem;
		overflow-wrap: anywhere;
	}

	.merit {
		font-weight: 400;
	}

	svg {
		flex: none;
		width: min(88px, 100%);
		max-height: 88px;
		background: var(--color-drawing);
	}

	rect {
		fill: none;
		stroke: none;
	}

	.closet {
		fill: color-mix(in srgb, var(--color-shell) 18%, var(--color-drawing));
	}

	.stays {
		stroke: var(--color-shell);
		stroke-width: 1px;
		stroke-dasharray: 3 2;
		vector-effect: non-scaling-stroke;
	}

	.piece {
		fill: color-mix(in srgb, var(--color-shell) 40%, transparent);
		stroke: var(--color-shell);
		stroke-width: 1px;
		vector-effect: non-scaling-stroke;
	}

	.wall {
		stroke: var(--color-shell);
		stroke-width: 2px;
		vector-effect: non-scaling-stroke;
	}

	line {
		stroke-width: 4px;
		vector-effect: non-scaling-stroke;
	}

	.window {
		stroke: var(--color-drawing-room);
	}

	/* A gap in the wall. */
	.door {
		stroke: var(--color-drawing);
	}
</style>
