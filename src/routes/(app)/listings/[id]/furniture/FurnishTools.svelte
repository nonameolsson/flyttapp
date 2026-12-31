<script lang="ts">
	import { tick } from 'svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import {
		MAX_PIECES,
		type Flaw,
		type Merit,
		type Standing,
		type Suggestion
	} from '#lib/furnish-room.ts';
	import type { Furnishing } from './furnishing.svelte.ts';

	/** Beside the drawing: choose a room and its furniture, and look at ways to place it (spec 7.21). */
	let {
		furnishing,
		isMeasured,
		onuse,
		onclose,
		onshow
	}: {
		furnishing: Furnishing;
		/** The room is measured in the home, so its size is not approximate. */
		isMeasured: boolean;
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
	const corners = {
		up: { left: m.furnish_corner_up_left, right: m.furnish_corner_up_right },
		down: { left: m.furnish_corner_down_left, right: m.furnish_corner_down_right }
	};
	const windows = { window: m.furnish_by_window, opposite: m.furnish_by_opposite };
	function standsBy({ name, at }: Standing) {
		if (!at) return m.furnish_by_floor({ name });
		if ('corner' in at) return corners[at.corner[0]][at.corner[1]]({ name });
		return at.by ? windows[at.by]({ name }) : sides[at.wall]({ name });
	}
	const flaws: Record<Flaw['kind'], (inputs: { name: string }) => string> = {
		chair: m.furnish_flaw_chair,
		tv: m.furnish_flaw_tv,
		sofa_front: m.furnish_flaw_sofa_front,
		nightstand: m.furnish_flaw_nightstand,
		bed_side: m.furnish_flaw_bed_side,
		shelf_front: m.furnish_flaw_shelf_front,
		bed_window: m.furnish_flaw_bed_window
	};
	/** More than two is a list to read, not something to choose by. */
	const flawsOf = (suggestion: Suggestion) =>
		listed(suggestion.flaws.slice(0, 2).map(({ kind, name }) => flaws[kind]({ name })));
	const nameOf = ({ main, apart }: Suggestion) =>
		apart
			? `${standsBy(main)}, ${'spot' in apart ? spots[apart.spot]() : standsBy(apart)}`
			: standsBy(main);
	const listed = (names: string[]) => new Intl.ListFormat(getLocale()).format(names);

	let title = $state<HTMLElement>();
	let answer = $state<HTMLElement>();

	const roomName = $derived(furnishing.rooms.find(({ i }) => i === furnishing.room)?.name ?? '');
	const names = $derived(listed(furnishing.blocked.map(({ name }) => name)));
	const { staying } = $derived(furnishing);
	/** What stays is what is in the way, and has just been named. */
	const isSaid = $derived(
		staying.length === furnishing.blocked.length &&
			staying.every(({ id }) => furnishing.blocked.some((one) => one.id === id))
	);
	const canMoveAll = $derived(furnishing.picked.length + staying.length <= MAX_PIECES);

	let list = $state<HTMLElement>();
	/** Takes the keyboard's place when what had it is gone: the suggestion that is looked at. */
	export function focus() {
		const shown = list?.querySelector<HTMLElement>('[aria-pressed="true"]');
		(shown ?? answer ?? title)?.focus({ preventScroll: true });
	}

	/** A search from an answer: the choices must not flash by before the next one. */
	let again = $state(false);
	const answering = $derived(
		furnishing.slow || furnishing.failed || !!furnishing.found || (furnishing.busy && again)
	);
	/** The button that was pressed goes away, so the keyboard's place goes to what comes instead. */
	let landing = false;
	$effect(() => {
		if (!answering || !landing) return;
		landing = false;
		answer?.focus({ preventScroll: true });
	});
	async function search(start: () => Promise<void> | void) {
		again = answering;
		landing = true;
		await start();
		if (furnishing.suggestions.length > 0) onshow();
		await tick();
		// The list that was scrolled is gone, and its answer may be above what is seen.
		answer?.scrollIntoView({ block: 'nearest' });
	}
	async function change() {
		furnishing.leave('back');
		await tick();
		title?.focus({ preventScroll: true });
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
				{:else if here && !furnishing.picked.includes(piece.id)}
					<span class="muted small">· {m.furnish_stays_here()}</span>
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

{#snippet stay()}
	{#if staying.length > 0}
		<p>
			{#if !isSaid}{m.furnish_stay_put({ names: listed(staying.map(({ name }) => name)) })}{/if}
			{#if canMoveAll}
				<button type="button" class="link tap" onclick={() => search(() => furnishing.withAll())}>
					{staying.length === 1 ? m.furnish_move_one_too() : m.furnish_move_too()}
				</button>
			{/if}
		</p>
	{/if}
{/snippet}

<div class="furnish">
	{#if answering}
		<div class="answer" tabindex="-1" role="status" bind:this={answer}>
			{#if furnishing.busy}
				<p>{m.furnish_busy({ room: roomName })}</p>
			{:else if furnishing.failed}
				<p>{m.furnish_failed()}</p>
			{:else if furnishing.suggestions.length > 0}
				<p>
					<strong>
						{furnishing.suggestions.length === 1
							? m.furnish_found_one({ room: roomName })
							: m.furnish_found({ count: furnishing.suggestions.length, room: roomName })}
					</strong>
					{m.furnish_nothing_moved()}
				</p>
			{:else if furnishing.isAllBlocked}
				<p><strong>{m.furnish_blocked_one({ room: roomName, name: names })}</strong></p>
			{:else}
				<p><strong>{m.furnish_blocked({ room: roomName })}</strong></p>
				<p>{m.furnish_blocked_by({ names })}</p>
			{/if}
		</div>
		{#if furnishing.suggestions.length > 0}
			{#if furnishing.leaving.length > 0}
				<p>{m.furnish_leaves({ names: listed(furnishing.leaving.map(({ name }) => name)) })}</p>
			{/if}
			{@render stay()}
			{#if furnishing.unknown}<p>{m.furnish_unknown()}</p>{/if}
			{#if furnishing.hasCornerSofa}<p>{m.furnish_corner_note()}</p>{/if}
			<ol bind:this={list}>
				{#each furnishing.suggestions as suggestion, i (i)}
					{@const isChanged = furnishing.isChanged(i)}
					<li>
						<button
							type="button"
							class="secondary suggestion"
							aria-pressed={furnishing.shown === i}
							aria-describedby={isChanged || suggestion.rest.length === 0
								? undefined
								: `furnish-rest-${i}`}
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
									{#each furnishing.sketches[i] ?? [] as { id, x, y, w, d, turn, path } (id)}
										<path
											class="piece"
											d={path ?? `M0 0H${w}V${d}H0Z`}
											transform="translate({x} {y}) rotate({turn}) translate({-w / 2} {-d / 2})"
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
								{#if isChanged}
									<span class="merit">{m.furnish_changed()}</span>
								{:else}
									{#if suggestion.merit}
										<span class="merit">{merits[suggestion.merit]()}</span>
									{/if}
									{#if suggestion.flaws.length > 0}
										<span class="merit">{m.furnish_but({ flaws: flawsOf(suggestion) })}</span>
									{/if}
								{/if}
							</span>
						</button>
						{#if !isChanged}
							<p class="visually-hidden" id="furnish-rest-{i}">
								{m.furnish_rest({ n: i + 1, places: suggestion.rest.map(standsBy).join('; ') })}
							</p>
						{/if}
					</li>
				{/each}
			</ol>
			<div class="bar">
				<button type="button" onclick={onuse}>
					{m.furnish_use({ n: (furnishing.shown ?? 0) + 1 })}
				</button>
			</div>
			<div class="buttons">
				{#if furnishing.shown !== null && furnishing.isChanged(furnishing.shown)}
					<button
						type="button"
						class="secondary"
						onclick={() => {
							if (furnishing.shown !== null) furnishing.reset(furnishing.shown);
							focus();
						}}
					>
						{m.furnish_reset({ n: furnishing.shown + 1 })}
					</button>
				{/if}
				<button type="button" class="secondary" onclick={change}>{m.furnish_change()}</button>
				<button type="button" class="secondary" onclick={onclose}>{m.fit_cancel()}</button>
			</div>
			<p class="muted small">
				{m.furnish_adjust()}
				{#if !isMeasured}{m.furnish_note()}{/if}
			</p>
		{:else}
			{#if furnishing.blocked.length > 0}{@render stay()}{/if}
			{#if furnishing.failed}
				<div class="bar">
					<button type="button" onclick={() => search(() => furnishing.search())}>
						{m.error_retry()}
					</button>
				</div>
			{:else if furnishing.blocked.length > 0 && !furnishing.isAllBlocked}
				<div class="bar">
					<button
						type="button"
						onclick={() => search(() => furnishing.without(furnishing.blocked.map(({ id }) => id)))}
					>
						{furnishing.blocked.length === 1
							? m.furnish_without({ name: furnishing.blocked[0].name })
							: m.furnish_without_them()}
					</button>
				</div>
			{/if}
			<div class="buttons">
				{#if !furnishing.busy}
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
		{#if furnishing.unknown}<p class="small">{m.furnish_unknown()}</p>{/if}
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
				<p class="muted">{m.furnish_none_here()}</p>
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
		<div class="bar">
			<p class="small" role="status">
				{#if furnishing.tooMany}
					{m.furnish_too_many({ max: MAX_PIECES })}
				{:else if furnishing.picked.length === 0}
					{m.furnish_pick_some()}
				{/if}
			</p>
			<button
				type="button"
				disabled={furnishing.picked.length === 0 || furnishing.tooMany}
				onclick={() => search(() => furnishing.search())}
			>
				{m.furnish_search()}
			</button>
		</div>
		<div class="buttons">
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

	/* What one came for is always in reach, over what goes by under it. */
	.bar {
		position: sticky;
		z-index: 1;
		/* Large text on a low screen leaves no room for it, and it then scrolls with the rest. */
		bottom: min(var(--dock), (100svh - 20rem) * 99);
		display: grid;
		justify-items: start;
		gap: 0.35rem;
		/* Wider than the suggestions, whose frames go by under it. */
		margin-inline: -0.3rem;
		padding: 0.5rem 0.3rem;
		background: var(--color-surface);
		box-shadow: 0 0.6rem 0 var(--color-surface);
	}

	:global(:root:has(.furnish .bar)) {
		scroll-padding-bottom: calc(var(--dock) + 5rem);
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

	rect,
	path {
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
