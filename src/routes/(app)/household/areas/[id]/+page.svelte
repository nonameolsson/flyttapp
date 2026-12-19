<script lang="ts">
	import { resolve } from '$app/paths';
	import { isFetched, type Landlord } from '#lib/landlords.ts';
	import { m } from '#lib/paraglide/messages.js';
	import AreaForm from '../../AreaForm.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const title = $derived(data.area ? data.area.name : m.area_add_title());

	/** The landlords turned on here that the app does not fetch: check their sites. */
	const checkYourself = $derived.by(() => {
		const byId = new Map(data.landlords.map((l) => [l.id, l]));
		return (data.area?.landlords ?? [])
			.filter((id) => !isFetched(id))
			.map((id) => byId.get(id))
			.filter((l): l is Landlord => l !== undefined);
	});

	const values = $derived(form && 'areaValues' in form && form.areaValues ? form.areaValues : null);
	const errors = $derived(form && 'areaErrors' in form && form.areaErrors ? form.areaErrors : {});
	const formError = $derived(form && 'areaError' in form && form.areaError ? form.areaError : null);
	const saved = $derived(Boolean(form && 'areaSaved' in form && form.areaSaved));
</script>

<svelte:head>
	<title>{title} · {m.areas_title()} · {m.app_name()}</title>
</svelte:head>

<a class="back" href={resolve('/(app)/household/areas')}>{m.area_back()}</a>
<h1>{title}</h1>
{#if data.town}
	<p class="place">
		{m.area_town_picked({ municipality: data.town.municipality, county: data.town.county })}
	</p>
{/if}

{#if checkYourself.length > 0}
	<p class="check">
		{m.area_check_yourself()}
		{#each checkYourself as landlord, i (landlord.id)}
			{#if i > 0},{/if}
			{#if landlord.website}
				<a href={landlord.website} target="_blank" rel="noopener noreferrer external">
					{landlord.name}
				</a>
			{:else}{landlord.name}{/if}
		{/each}
	</p>
{/if}

{#if data.full}
	<p class="muted">{m.error_too_many_areas()}</p>
{:else}
	<section class="card">
		<!-- Keyed by the area, so moving between areas starts the form afresh. -->
		{#key data.area?.id ?? 'new'}
			<AreaForm
				area={data.area}
				town={data.town}
				catalog={data.landlords}
				{values}
				{errors}
				{formError}
				{saved}
			/>
		{/key}
	</section>
	<p class="muted small attribution">
		{m.town_attribution_prefix()}
		<a href="https://www.geonames.org" rel="external noopener" target="_blank">GeoNames</a>
		(CC BY 4.0)
	</p>
{/if}

<style>
	.back {
		display: inline-flex;
		align-items: center;
		gap: 0.4rem;
		min-height: 2.75rem;
		font-family: var(--font-label);
		font-weight: 700;
		letter-spacing: 0.06em;
		text-transform: uppercase;
		text-decoration: none;
	}

	.back::before {
		content: '';
		width: 0.75rem;
		height: 0.5rem;
		background: var(--chevron) no-repeat center / contain;
		transform: rotate(90deg);
	}

	h1 {
		margin: 0;
		overflow-wrap: anywhere;
	}

	.place {
		margin: 0.1rem 0 0;
		color: var(--color-muted);
	}

	.check {
		margin: 0.75rem 0 0;
		font-size: 0.9rem;
	}

	.card {
		margin-top: 1rem;
	}

	.attribution {
		margin: 0.5rem 0 0;
	}
</style>
