<script lang="ts">
	import { onMount } from 'svelte';
	import type { SharedHome } from '#lib/model-link.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { firstView, type HomeView } from '#lib/plan-model.ts';
	import type { Language } from '#lib/supabase/database.types.ts';

	/**
	 * A home in 3D as someone outside the household sees it (spec 7.21): on the page behind a
	 * link, and as the preview where the link is made. It only shows what it is given.
	 */
	let { shown, locale, ad }: { shown: SharedHome; locale: Language; ad: string | null } = $props();

	const options = $derived({ locale });
	let view = $state(firstView());
	let selected = $state<string | null>(null);
	let unsupported = $state(false);
	/** The names in view to tap; null until the picture is drawn. */
	let named = $state<number | null>(null);
	let model = $state<{ visit: (to: number | null) => void }>();
	const chosen = $derived(shown.pieces.find(({ piece }) => piece.id === selected)?.piece);
	const label = (piece: { name: string; width_cm: number; depth_cm: number }) =>
		m.fit_piece_label({ name: piece.name, width: piece.width_cm, depth: piece.depth_cm }, options);

	const how = $derived(
		view.where === null
			? m.model_how
			: !shown.hasDoors
				? m.model_how_closed
				: named
					? m.model_how_inside
					: m.model_how_turn
	);

	/** Where the reader is, for the page to keep over a reload. */
	export const keep = () => $state.snapshot(view);
	export function restore(to: HomeView) {
		// The home may have changed since.
		if (to.where === null || shown.rooms[to.where]) view = to;
	}

	// three.js is only fetched in a browser.
	let loading = $state<Promise<typeof import('./PlanModel.svelte')>>();
	let failed = $state(false);
	onMount(() => {
		loading = import('./PlanModel.svelte');
		loading.catch(() => (failed = true));
	});
	const flat = $derived(unsupported || failed);
</script>

<div class="shared-home">
	{#if flat}
		<p role="status">{(failed ? m.model_failed : m.model_unsupported)({}, options)}</p>
	{:else}
		<div class="solid">
			{#await loading}
				<p class="picture building" role="status">{m.fit_3d_loading({}, options)}</p>
			{:then module}
				{#if module}
					<module.default
						bind:this={model}
						rooms={shown.rooms}
						home={shown.home}
						sunlight={null}
						drawingCm={shown.drawingCm}
						ratio={shown.ratio}
						ceiling={shown.ceiling}
						measured={[]}
						pieces={shown.pieces}
						looks={shown.looks}
						kitchen={shown.kitchen}
						bind:selected
						bind:view
						bind:unsupported
						bind:named
						{locale}
					/>
				{:else}
					<p class="picture building">{m.fit_3d_loading({}, options)}</p>
				{/if}
			{:catch}
				<!-- Said above. -->
			{/await}
		</div>
		<div class="how">
			<!-- Keeps the longest text's space, so that nothing below moves. -->
			<p aria-hidden="true">{m.model_how_inside({}, options)}</p>
			<p role="status">
				{#if chosen}
					<strong>{label(chosen)}</strong>
				{:else if named !== null}
					{how({}, options)}
				{/if}
			</p>
		</div>
		<label class="from">
			{m.fit_3d_from({}, options)}
			<select
				disabled={!model}
				value={view.where === null ? '' : String(view.where)}
				onchange={(event) => {
					const { value } = event.currentTarget;
					model?.visit(value === '' ? null : Number(value));
				}}
			>
				<option value="">{m.fit_3d_above({}, options)}</option>
				{#each shown.rooms as { name }, i (i)}
					<option value={String(i)}>{m.fit_3d_in({ room: name }, options)}</option>
				{/each}
			</select>
		</label>
	{/if}
	<p>
		{m.model_note({}, options)}
		{#if !flat && !shown.hasDoors}{m.fit_3d_no_doors({}, options)}{/if}
	</p>
	<details open={flat || undefined}>
		<summary>{m.model_rooms({}, options)}</summary>
		<ul>
			{#each shown.rooms as { name }, i (i)}
				<li>
					<span>{name}</span>
					<span class="muted">{m.fit_room_size(shown.sizes[i], options)}</span>
				</li>
			{/each}
		</ul>
		{#if shown.pieces.length > 0}
			<p class="list-title"><strong>{m.model_furniture({}, options)}</strong></p>
			<ul>
				{#each shown.pieces as { piece } (piece.id)}
					<li>
						<span>{piece.name}</span>
						<span class="muted">{piece.width_cm} × {piece.depth_cm} cm</span>
					</li>
				{/each}
			</ul>
		{/if}
	</details>
	{#if ad}
		<p>
			<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- the ad's own address -->
			<a class="ad" href={ad} target="_blank" rel="noopener noreferrer">
				{m.shortlist_ad({}, options)}
			</a>
		</p>
	{/if}
</div>

<style>
	.shared-home {
		--high: max(16rem, 62svh);
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 0.75rem;
		overflow-wrap: anywhere;
	}

	.shared-home p {
		margin: 0;
	}

	.solid :global(.picture) {
		isolation: isolate;
		position: relative;
		overflow: hidden;
		width: 100%;
		height: min(var(--high), 110vw);
		border: 1px solid var(--color-border);
		border-radius: var(--radius);
		background: var(--color-drawing);
	}

	.building {
		display: grid;
		place-content: center;
		padding: 1rem;
		color: var(--color-drawing-room-text);
		text-align: center;
	}

	.how {
		display: grid;
	}

	.how p {
		grid-area: 1 / 1;
	}

	.how [aria-hidden] {
		visibility: hidden;
	}

	.from {
		max-width: 20rem;
	}

	summary {
		padding-block: 0.7rem;
	}

	ul {
		margin: 0;
		padding: 0;
		list-style: none;
	}

	li {
		display: flex;
		justify-content: space-between;
		gap: 0.75rem;
		margin: 0;
		padding: 0.35rem 0;
	}

	li span:last-child {
		flex: none;
	}

	.shared-home .list-title {
		margin-top: 0.75rem;
	}

	.ad {
		display: inline-flex;
		align-items: center;
		min-height: 2.75rem;
		font-weight: 700;
	}
</style>
