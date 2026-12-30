<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { enhance } from '$app/forms';
	import { kept } from '#lib/optimistic/optimistic.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import {
		FIRST_COLOUR,
		FLOOR_KINDS,
		WALL_KINDS,
		type FloorKind,
		type WallKind
	} from '#lib/plan-materials.ts';
	import type { RoomLooks } from './room-looks.svelte.ts';

	/** What the home in 3D is made of, under the picture: where it comes from, and its correction. */
	let {
		looks,
		plan,
		where,
		failed,
		onvisit
	}: {
		looks: RoomLooks;
		plan: string;
		/** The room the member stands in; null from above. */
		where: number | null;
		/** The last save did not go through. */
		failed: boolean;
		onvisit: (room: number) => void;
	} = $props();

	onMount(() => looks.open());

	const floorNames: Record<FloorKind, () => string> = {
		wood: m.fit_look_wood,
		tiles: m.fit_look_floor_tiles,
		plain: m.fit_look_plain
	};
	const wallNames: Record<WallKind, () => string> = {
		paint: m.fit_look_paint,
		tiles: m.fit_look_tiles
	};
	const look = $derived(looks.draft?.looks[looks.room] ?? null);
	const others = $derived(looks.choices.filter(({ i }) => i !== looks.room));
	let other = $state('');
	/** Said for those who do not see the picture change. */
	let swapped = $state('');

	let opener = $state<HTMLButtonElement>();
	let title = $state<HTMLElement>();
	function start() {
		swapped = other = '';
		looks.correct(where);
		void tick().then(() => title?.focus({ preventScroll: true }));
	}
	function stop() {
		looks.draft = null;
		void tick().then(() => opener?.focus({ preventScroll: true }));
	}
	function cancel() {
		if (looks.unsaved && !confirm(m.fit_look_discard())) return;
		stop();
	}
	function choose(room: number) {
		looks.room = room;
		swapped = other = '';
		// Inside another room its colours would change out of sight.
		if (where !== null) onvisit(room);
	}
	function swap() {
		const to = others.find(({ i }) => String(i) === other);
		if (!to) return;
		looks.swapWith(to.i);
		swapped = m.fit_look_swapped({ room: to.name });
		other = '';
	}
	const save = kept({
		reset: false,
		navigate: false,
		after: (type) => {
			if (type === 'success') stop();
		}
	});
</script>

<div class="materials">
	{#if looks.draft}
		<h3 tabindex="-1" bind:this={title}>{m.fit_look_title()}</h3>
		<form method="POST" action="?/materials" use:enhance={save}>
			<input type="hidden" name="plan" value={plan} />
			<input type="hidden" name="materials" value={looks.sent} />
			<label>
				{m.fit_look_room()}
				<select
					value={String(looks.room)}
					onchange={(event) => choose(Number(event.currentTarget.value))}
				>
					{#each looks.choices as { i, name } (i)}
						<option value={String(i)}>{name}</option>
					{/each}
				</select>
			</label>
			<div class="pair">
				<label>
					{m.fit_look_floor()}
					<select
						value={look?.floor?.kind ?? ''}
						onchange={(event) => {
							const kind = FLOOR_KINDS.find((one) => one === event.currentTarget.value);
							looks.set({ floor: kind ? { kind, colour: FIRST_COLOUR.floor[kind] } : null });
						}}
					>
						<option value="">{m.fit_look_unknown()}</option>
						{#each FLOOR_KINDS as kind (kind)}
							<option value={kind}>{floorNames[kind]()}</option>
						{/each}
					</select>
				</label>
				{#if look?.floor}
					{@const { kind, colour } = look.floor}
					<label>
						{m.fit_look_floor_colour()}
						<input
							type="color"
							value={colour}
							oninput={(event) => looks.set({ floor: { kind, colour: event.currentTarget.value } })}
						/>
					</label>
				{/if}
			</div>
			<div class="pair">
				<label>
					{m.fit_look_walls()}
					<select
						value={look?.wall?.kind ?? ''}
						onchange={(event) => {
							const kind = WALL_KINDS.find((one) => one === event.currentTarget.value);
							looks.set({ wall: kind ? { kind, colour: FIRST_COLOUR.wall[kind] } : null });
						}}
					>
						<option value="">{m.fit_look_unknown()}</option>
						{#each WALL_KINDS as kind (kind)}
							<option value={kind}>{wallNames[kind]()}</option>
						{/each}
					</select>
				</label>
				{#if look?.wall}
					{@const { kind, colour } = look.wall}
					<label>
						{m.fit_look_wall_colour()}
						<input
							type="color"
							value={colour}
							oninput={(event) => looks.set({ wall: { kind, colour: event.currentTarget.value } })}
						/>
					</label>
				{/if}
			</div>
			{#if looks.hasKitchen && looks.draft.kitchen}
				<label class="switch">
					<input type="checkbox" bind:checked={looks.showsKitchen} />
					{m.fit_look_kitchen()}
				</label>
				{#if looks.showsKitchen}
					<div class="pair">
						<label>
							{m.fit_look_fronts()}
							<input type="color" bind:value={looks.draft.kitchen.fronts} />
						</label>
						<label>
							{m.fit_look_worktop()}
							<input type="color" bind:value={looks.draft.kitchen.top} />
						</label>
					</div>
				{/if}
			{/if}
			{#if others.length > 0}
				<div class="pair swap">
					<label>
						{m.fit_look_swap()}
						<select bind:value={other} aria-describedby="fit-look-swap">
							<option value="">{m.fit_look_swap_choose()}</option>
							{#each others as { i, name } (i)}
								<option value={String(i)}>{name}</option>
							{/each}
						</select>
					</label>
					<button type="button" class="secondary" disabled={other === ''} onclick={swap}>
						{m.fit_look_swap_do()}
					</button>
				</div>
				<p class="muted small" id="fit-look-swap">{m.fit_look_swap_why()}</p>
			{/if}
			<p class="muted small" role="status">{swapped}</p>
			{#if failed}<p class="error" role="alert">{m.error_generic()}</p>{/if}
			<div class="buttons">
				<button type="submit">{m.fit_look_save()}</button>
				<button type="button" class="secondary" onclick={cancel}>{m.fit_cancel()}</button>
			</div>
		</form>
	{:else}
		<!-- Always here, so that a screen reader hears when AI is done. -->
		<div role="status">
			{#if looks.corrected}
				<p class="muted small">{m.fit_look_yours()}</p>
			{:else if looks.read.status === 'busy'}
				<p class="muted small">{m.fit_look_busy()}</p>
			{:else if looks.read.status === 'done' && looks.unseen.length < looks.choices.length}
				<p class="muted small">
					{m.fit_look_ai()}
					{#if looks.unseen.length > 0}
						{m.fit_look_unseen({ rooms: looks.unseen.map(({ name }) => name).join(', ') })}
					{/if}
				</p>
			{:else if looks.read.status === 'done'}
				<p class="muted small">{m.fit_look_none()}</p>
			{:else if looks.read.status === 'failed' && looks.ai}
				<p class="muted small">{m.fit_look_failed()}</p>
			{:else if !looks.hasPhotos}
				<p class="muted small">{m.fit_look_no_photos()}</p>
			{/if}
		</div>
		{#if !looks.corrected && looks.ai && looks.read.status === 'failed' && looks.read.again}
			<button type="button" class="link tap" onclick={() => looks.ask()}>
				{m.fit_look_again()}
			</button>
		{/if}
		{#if looks.choices.length > 0 && looks.read.status !== 'busy'}
			<button type="button" class="link tap" bind:this={opener} onclick={start}>
				{m.fit_look_title()}
			</button>
		{/if}
	{/if}
</div>

<style>
	.materials,
	form {
		display: grid;
		gap: 0.75rem;
		margin: 0;
	}

	h3 {
		margin: 0;
	}

	form > label:not(.switch) {
		max-width: 20rem;
	}

	/* The kind and its colour stand together, also on a phone. */
	.pair {
		display: grid;
		grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
		align-items: end;
		gap: 0.75rem;
		max-width: 26rem;
	}

	input[type='color'] {
		height: 2.75rem;
		padding: 0.25rem;
		cursor: pointer;
	}

	.swap button {
		justify-self: start;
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
		gap: 0.5rem 0.75rem;
	}

	.link.tap {
		justify-self: start;
		margin-block: 0;
	}

	p:empty,
	div[role='status']:not(:has(*)) {
		position: absolute;
	}
</style>
