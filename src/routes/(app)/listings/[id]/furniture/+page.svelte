<script lang="ts">
	import { resolve } from '$app/paths';
	import { listingName } from '#lib/listings/labels.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { HomeView } from '#lib/plan-model.ts';
	import FurniturePlan from './FurniturePlan.svelte';
	import type { PageProps, Snapshot } from './$types';

	let { data, form }: PageProps = $props();

	const listingUrl = $derived(resolve('/(app)/listings/[id]', { id: data.listing.id }));
	const plan = $derived(data.plans[data.open]);

	type At = {
		plan: string;
		shows: 'drawing' | '3d' | 'photo';
		photo: string | null;
		view: HomeView;
		pieces: boolean;
		known: string[];
	};
	let shown = $state<{ looksAt: () => At; lookAgain: (at: At) => void }>();
	/** A page that is loaded again opens on the same view and photo. */
	export const snapshot: Snapshot<At | undefined> = {
		capture: () => shown?.looksAt(),
		restore: (at) => at && shown?.lookAgain(at)
	};
</script>

<svelte:head>
	<title>{m.fit_title()} · {listingName(data.listing)} · {m.app_name()}</title>
</svelte:head>

<p class="back"><a class="tap" href={listingUrl}>← {m.viewing_back()}</a></p>
<h1>{m.fit_title()}</h1>
<!-- `fit-page` lets the page use the whole width on a computer (src/app.css). -->
<p class="home fit-page">{listingName(data.listing)}</p>

{#if plan}
	{#if data.plans.length > 1}
		<nav aria-label={m.fit_plans_label()}>
			{#each data.plans as { url }, i (url)}
				<a
					class="button secondary"
					href="{resolve('/(app)/listings/[id]/furniture', { id: data.listing.id })}?plan={i + 1}"
					data-sveltekit-noscroll
					aria-current={i === data.open ? 'page' : undefined}
				>
					{m.floor_plan_title_n({ n: i + 1 })}
				</a>
			{/each}
		</nav>
	{/if}
	<!-- Mirrored, everything on it has another place. -->
	{#key `${plan.url} ${data.mirrored}`}
		<FurniturePlan bind:this={shown} {data} {form} plan={plan.url} picture={plan.picture} />
	{/key}
{:else}
	<section class="card">
		<p>{m.fit_no_plan()}</p>
	</section>
{/if}

<style>
	.home {
		margin: 0 0 1rem;
	}

	nav {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		margin-bottom: 0.75rem;
	}

	nav a[aria-current] {
		border-width: 2px;
		background: color-mix(in srgb, var(--color-keyline) 15%, transparent);
	}
</style>
