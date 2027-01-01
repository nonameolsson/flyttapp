<script lang="ts">
	import { enhance } from '$app/forms';
	import { kept } from '#lib/optimistic/optimistic.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { HomeSun } from './home-sun.svelte.ts';
	import PlanInput from './PlanInput.svelte';

	/** Under the drawing with the arrow: north is turned and saved, or left as it was (spec 7.21). */
	let {
		sun,
		plan,
		mapUrl,
		ondone
	}: {
		sun: HomeSun;
		plan: string;
		mapUrl: string | null;
		ondone: () => void;
	} = $props();

	let failed = $state(false);
	/** A swipe up the page that starts on the slider moves it before the page takes the swipe over. */
	let before = 0;
	const save = kept({
		reset: false,
		navigate: false,
		after: (type) => {
			if (type === 'success') ondone();
			failed = type === 'failure';
		}
	});
</script>

<form method="POST" action="?/north" use:enhance={save} onsubmitcapture={() => (failed = false)}>
	<label>
		{m.sun_north_slider()}
		<input
			type="range"
			min="0"
			max="355"
			step="5"
			value={sun.turning ?? 0}
			onpointerdowncapture={(event) => (before = Number(event.currentTarget.value))}
			onpointercancel={() => (sun.turning = before)}
			oninput={(event) => (sun.turning = Number(event.currentTarget.value))}
			aria-valuetext={sun.facesText}
		/>
	</label>
	<p class="faces">{sun.facesText}</p>
	{#if failed}<p class="error" role="alert">{m.sun_north_failed()}</p>{/if}
	<PlanInput {plan} />
	<input type="hidden" name="north" value={sun.turning ?? 0} />
	<div class="bar buttons">
		<button type="submit">{m.sun_north_save()}</button>
		<button type="button" class="secondary" onclick={ondone}>{m.fit_cancel()}</button>
	</div>
	{#if mapUrl}
		<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- an outside site -->
		<a class="tap" href={mapUrl} target="_blank" rel="noopener noreferrer">
			{m.sun_north_map()} ↗
		</a>
	{/if}
</form>

<style>
	/* Its parts lie among the tools, so that its bar follows from the picture down. */
	form {
		display: contents;
	}

	label {
		max-width: none;
	}

	input[type='range'] {
		width: 100%;
		min-height: 2.75rem;
	}

	.faces {
		font-weight: 700;
	}

	form > .bar.buttons {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem 0.75rem;
	}

	/* A very low screen has no room for both the slider and the bar. */
	@media (max-height: 36rem) {
		form > .bar.buttons {
			position: static;
		}
	}
</style>
