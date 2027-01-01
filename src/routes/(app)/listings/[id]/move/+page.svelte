<script lang="ts">
	import { resolve } from '$app/paths';
	import { listingName } from '#lib/listings/labels.ts';
	import type { PlanErrors } from '#lib/move-plan.ts';
	import MovePlan from '#lib/move-plan/MovePlan.svelte';
	import PlanForm from '#lib/move-plan/PlanForm.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import type { PageProps } from './$types';

	/** The moving plan of a signed home that Flytten is not about (spec 7.19). */
	let { data, form }: PageProps = $props();

	const suggested = $derived(
		data.listing.available_from && data.listing.available_from >= data.today
			? data.listing.available_from
			: null
	);
	const planErrors = $derived<PlanErrors>((form && 'planErrors' in form && form.planErrors) || {});
	const planValues = $derived(form && 'planValues' in form ? (form.planValues ?? null) : null);
	/** The signed-in member first. */
	const members = $derived(
		[...data.members]
			.sort((a, b) => Number(b.id === data.userId) - Number(a.id === data.userId))
			.map(({ id, display_name, email }) => ({ id, name: display_name || email }))
	);
</script>

<svelte:head>
	<title>{m.move_title()} · {listingName(data.listing)} · {m.app_name()}</title>
</svelte:head>

<p class="back">
	<a class="tap" href={resolve('/(app)/listings/[id]', { id: data.listing.id })}>
		← {listingName(data.listing)}
	</a>
</p>
<h1 id="move-title" tabindex="-1">{m.move_title()}</h1>

{#if form && 'actionError' in form && form.actionError}
	<p class="error" role="alert">{m.error_generic()}</p>
{/if}

{#if data.plan}
	<MovePlan data={{ ...data, plan: data.plan }} {form} />
{:else}
	{#if data.inspected}
		<p>
			<a
				class="tap"
				href={resolve('/(app)/listings/[id]/move/inspection', { id: data.listing.id })}
			>
				{m.inspection_link()} →
			</a>
		</p>
	{/if}
	{#if data.signed}
		<p class="intro">{m.move_intro()}</p>
		<section class="card" aria-label={m.move_create()}>
			<PlanForm
				listingId={data.listing.id}
				{members}
				{suggested}
				values={planValues}
				errors={planErrors}
			/>
		</section>
	{:else}
		<p class="intro">{m.move_not_signed()}</p>
	{/if}
{/if}

<style>
	.back {
		margin: 0 0 0.25rem;
		overflow-wrap: anywhere;
	}

	.back .tap {
		padding-block: 0.85rem;
		margin-block: -0.85rem;
	}

	.intro {
		margin: 0 0 1rem;
		max-width: 40rem;
	}
</style>
