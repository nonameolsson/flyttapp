<script lang="ts">
	import { tick } from 'svelte';
	import type { PlanToCompare, ScaledPlan } from '#lib/listings/compare-plans.ts';
	import { m } from '#lib/paraglide/messages.js';
	import PlanDrawing from './PlanDrawing.svelte';

	/**
	 * The drawings over the whole screen, still at one scale (spec 7.21). They are moved sideways
	 * on a phone; pages do not zoom in the installed app, but this may.
	 */
	let {
		drawings,
		frame
	}: {
		drawings: {
			key: string;
			home: string;
			title: string;
			plan: PlanToCompare;
			scaled: ScaledPlan;
		}[];
		frame: { widthCm: number; heightCm: number };
	} = $props();

	let dialog = $state<HTMLDialogElement>();
	let scroller = $state<HTMLElement>();
	let opened = $state(false);

	/** Begins at the drawing whose button was pressed, and at its middle. */
	export async function open(key: string) {
		opened = true;
		dialog?.showModal();
		await tick();
		if (!scroller) return;
		const at = scroller.querySelector<HTMLElement>(`[data-drawing="${CSS.escape(key)}"]`);
		scroller.scrollTop = at?.offsetTop ?? 0;
		scroller.scrollLeft = (scroller.scrollWidth - scroller.clientWidth) / 2;
		scroller.focus({ preventScroll: true });
	}
</script>

<dialog
	bind:this={dialog}
	data-zoomable
	aria-label={m.compare_plans_large()}
	onclose={() => (opened = false)}
>
	{#if opened}
		<!-- The arrow keys move what is larger than the screen. -->
		<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
		<div
			class="room"
			tabindex="0"
			role="group"
			aria-label={m.compare_plans_large()}
			bind:this={scroller}
		>
			{#each drawings as { key, home, title, plan, scaled } (key)}
				<section data-drawing={key}>
					<h2><span>{title}</span></h2>
					<PlanDrawing
						{home}
						name={m.compare_plans_drawing_of({ name: title })}
						{plan}
						{scaled}
						likely={null}
						{frame}
						large
						onratio={() => {}}
						onfailed={() => {}}
					/>
				</section>
			{/each}
		</div>
	{/if}
	<button type="button" class="secondary" onclick={() => dialog?.close()}>
		{m.fit_photo_large_close()}
	</button>
</dialog>

<style>
	dialog {
		width: 100%;
		max-width: none;
		height: 100%;
		max-height: none;
		padding: 0;
		border: 0;
		background: var(--color-bg);
		color: var(--color-text);
	}

	.room {
		position: relative;
		box-sizing: border-box;
		width: 100%;
		height: 100%;
		padding: calc(env(safe-area-inset-top) + 0.75rem) 0.75rem
			calc(env(safe-area-inset-bottom) + 0.75rem);
		overflow: auto;
		overscroll-behavior: contain;
	}

	/* At least twice as wide as on a phone's page. */
	section {
		width: max(100%, 46rem);
		max-width: 90rem;
		margin-inline: auto;
	}

	section + section {
		margin-top: 1.5rem;
	}

	/* Stays in sight beside the button when the drawing is moved sideways. */
	h2 {
		display: flex;
		min-height: 2.75rem;
		align-items: center;
		margin: 0 0 0.5rem;
	}

	h2 span {
		position: sticky;
		left: 0;
		max-width: calc(100vw - 9rem);
		overflow-wrap: anywhere;
	}

	button {
		position: fixed;
		top: calc(env(safe-area-inset-top) + 0.75rem);
		right: calc(env(safe-area-inset-right) + 0.75rem);
		background: var(--color-surface);
	}
</style>
