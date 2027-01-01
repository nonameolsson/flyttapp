<script lang="ts">
	import { enhance } from '$app/forms';
	import { tick } from 'svelte';
	import { kept } from '#lib/optimistic/optimistic.svelte.ts';
	import { MAX_FLOOR } from '#lib/outside.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { floorText, type HomeOutside } from './home-outside.svelte.ts';

	/**
	 * The row under the home in 3D about what is outside its windows (spec 7.21): what the app
	 * needs to know to show the real houses, one question at a time, and how far to trust them.
	 */
	let {
		outside,
		inAd,
		isInside,
		onscale,
		onturn
	}: {
		outside: HomeOutside;
		/** What the ad says about the floor, in its own words. */
		inAd: string | null;
		/** The member stands in a room, where the view is seen. */
		isInside: boolean;
		/** To the scale, when north has nowhere to be kept until one is saved; null when it has. */
		onscale: (() => void) | null;
		/** North is turned in the picture's place. */
		onturn: () => void;
	} = $props();

	let changing = $state(false);
	let failed = $state(false);
	let text = $state<HTMLElement>();
	let select = $state<HTMLSelectElement>();
	/** No home that is let out is as high up as the database allows. */
	const floors = Array.from({ length: MAX_FLOOR + 1 }, (_, floor) => floor);
	const asks = $derived(outside.state === 'floor' || changing);
	const save = kept({
		reset: false,
		navigate: false,
		after: (type) => {
			failed = type === 'failure';
			if (type !== 'success') return;
			changing = false;
			// The form is gone, and what it led to is said here.
			void tick().then(() => text?.focus({ preventScroll: true }));
		}
	});
	function change() {
		changing = true;
		void tick().then(() => select?.focus());
	}
</script>

<div class="outside">
	<div role="status" tabindex="-1" bind:this={text}>
		{#if outside.state === 'place'}
			<p>{m.view_no_place()}</p>
		{:else if outside.state === 'north'}
			<p>{onscale ? m.view_no_scale() : m.view_no_north()}</p>
		{:else if outside.state === 'busy'}
			<p class="muted">{m.view_busy()}</p>
		{:else if outside.state === 'failed'}
			<p>{m.view_failed()}</p>
		{:else if outside.state === 'unplaced'}
			<p>{m.view_no_house()}</p>
		{:else if outside.state === 'done'}
			{#if !isInside}<p>{m.view_look()}</p>{/if}
			<p>
				{m.view_note()}
				{#if outside.hasGuesses}{m.view_guess()}{/if}
				{m.view_see()}
			</p>
		{/if}
	</div>
	{#if asks}
		<form
			method="POST"
			action="?/floor"
			use:enhance={save}
			onsubmitcapture={() => (failed = false)}
		>
			<label>
				{m.view_floor()}
				<select name="floor" required aria-describedby="view-floor-hint" bind:this={select}>
					<option value="">{m.view_floor_pick()}</option>
					{#each floors as floor (floor)}
						<option value={String(floor)} selected={outside.floor === floor}>
							{floorText(floor)}
						</option>
					{/each}
				</select>
			</label>
			<p class="muted small" id="view-floor-hint">
				{m.view_floor_hint()}
				{#if inAd}{m.view_floor_ad({ text: inAd })}{/if}
			</p>
			{#if failed}<p class="error" role="alert">{m.view_floor_failed()}</p>{/if}
			<div class="buttons">
				<button type="submit">{m.view_floor_save()}</button>
				{#if changing}
					<button type="button" class="secondary" onclick={() => (changing = false)}>
						{m.fit_cancel()}
					</button>
				{/if}
			</div>
		</form>
	{:else if outside.state !== 'place'}
		<div class="buttons">
			{#if outside.state === 'north'}
				<button type="button" class="secondary" onclick={onscale ?? onturn}>
					{onscale ? m.sun_north_scale_go() : m.sun_north_set()}
				</button>
			{:else}
				<button type="button" class="link tap" onclick={onturn}>{m.sun_north_change()}</button>
			{/if}
			<button type="button" class="link tap" onclick={change}>{m.view_floor_change()}</button>
		</div>
	{/if}
	{#if outside.state === 'done'}
		<p class="muted small">
			<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">
				{m.view_credit()} ↗
			</a>
		</p>
	{/if}
</div>

<style>
	.outside,
	form,
	[role='status'] {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 0.75rem;
		margin: 0;
	}

	[role='status']:not(:has(*)) {
		display: none;
	}

	p {
		margin: 0;
	}

	label {
		max-width: 16rem;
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
</style>
