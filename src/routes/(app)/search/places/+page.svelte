<script lang="ts">
	import { enhance, type SubmitFunction } from '$app/forms';
	import { m } from '#lib/paraglide/messages.js';
	import { OWN_CATEGORIES } from '#lib/places.ts';
	import { placeCategoryLabel } from '#lib/places/labels.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	// The area's default places, grouped under the area's name.
	let areaGroups = $derived(
		data.areas
			.map((area) => ({
				area,
				places: data.defaultPlaces.filter((place) => place.search_area_id === area.id)
			}))
			.filter((group) => group.places.length > 0)
	);

	let values = $derived(
		form && 'values' in form && form.values
			? form.values
			: { name: '', category: 'work', location: '' }
	);
	let errors = $derived((form && 'addErrors' in form && form.addErrors) || {});
	let full = $derived(data.ownPlaces.length >= data.maxPlaces);

	/** True while a place is being added; looking up the address takes a moment. */
	let adding = $state(false);
	const addPlace: SubmitFunction = () => {
		adding = true;
		return async ({ result, update }) => {
			await update({ reset: result.type === 'success' });
			adding = false;
		};
	};

	function confirmRemove(event: SubmitEvent) {
		if (!confirm(m.place_remove_confirm())) event.preventDefault();
	}

	function lookupText(reason: string): string {
		return reason === 'not_found' ? m.place_error_not_found() : m.place_error_unavailable();
	}

	function addErrorText(code: string): string {
		if (code === 'too_many_places') return m.error_too_many_places();
		return m.error_generic();
	}
</script>

<svelte:head>
	<title>{m.places_title()} · {m.search_title()} · {m.app_name()}</title>
</svelte:head>

<h1>{m.places_title()}</h1>
<p class="intro">{m.places_intro()}</p>
{#if !data.travelTimes}
	<p class="warning" role="status">{m.places_off()}</p>
{/if}

{#if form && 'removed' in form && form.removed}
	<p class="success" role="status">{m.place_removed()}</p>
{/if}
{#if form && 'actionError' in form && form.actionError}
	<p class="error" role="alert">{m.error_generic()}</p>
{/if}

<section class="card" aria-labelledby="own-title">
	<div class="section-head">
		<h2 id="own-title">{m.places_own_title()}</h2>
		<p class="feed-count">
			{m.places_count({ count: data.ownPlaces.length, max: data.maxPlaces })}
		</p>
	</div>
	<ul class="place-list">
		{#each data.ownPlaces as place (place.id)}
			<li>
				<span class="place-main">
					<span class="place-name">{place.name}</span>
					<span class="place-kind">{placeCategoryLabel[place.category]()}</span>
				</span>
				{#if place.address}
					<span class="place-address">{place.address}</span>
				{/if}
				<form method="POST" action="?/remove" use:enhance onsubmit={confirmRemove}>
					<input type="hidden" name="id" value={place.id} />
					<button type="submit" class="link">{m.place_remove()}</button>
				</form>
			</li>
		{:else}
			<li class="place-empty">{m.places_own_none()}</li>
		{/each}
	</ul>

	{#if form && 'added' in form && form.added}
		<p class="success" role="status">{m.place_added({ name: form.added })}</p>
	{/if}

	{#if !full}
		<h3>{m.place_add_title()}</h3>
		<form method="POST" action="?/add" class="add-form" use:enhance={addPlace}>
			<div class="add-row">
				<label class="grow">
					{m.place_name_label()}
					<input
						name="name"
						value={values.name}
						maxlength="100"
						required
						autocomplete="off"
						aria-invalid={errors.name ? true : undefined}
						aria-describedby={errors.name ? 'name-error' : undefined}
					/>
				</label>
				<label>
					{m.place_category_label()}
					<select name="category" value={values.category}>
						{#each OWN_CATEGORIES as category (category)}
							<option value={category}>{placeCategoryLabel[category]()}</option>
						{/each}
					</select>
				</label>
			</div>
			{#if errors.name}
				<p class="error" role="alert" id="name-error">{m.place_error_name()}</p>
			{/if}
			{#if errors.category}
				<p class="error" role="alert">{m.place_error_category()}</p>
			{/if}
			<label>
				{m.place_location_label()}
				<input
					name="location"
					value={values.location}
					maxlength="300"
					required
					autocomplete="street-address"
					aria-invalid={errors.location || (form && 'lookup' in form) ? true : undefined}
					aria-describedby="location-hint"
				/>
			</label>
			<p class="muted small hint" id="location-hint">
				{data.travelTimes ? m.place_location_hint() : m.place_location_hint_off()}
			</p>
			{#if errors.location}
				<p class="error" role="alert">{m.place_error_location()}</p>
			{/if}
			{#if form && 'lookup' in form && form.lookup}
				<p class="error" role="alert">{lookupText(form.lookup)}</p>
			{/if}
			{#if form && 'addError' in form && form.addError}
				<p class="error" role="alert">{addErrorText(form.addError)}</p>
			{/if}
			<button type="submit" disabled={adding}>
				{adding ? m.place_adding() : m.place_add()}
			</button>
		</form>
	{:else}
		<p class="muted">{m.error_too_many_places()}</p>
	{/if}
</section>

<section class="card" aria-labelledby="defaults-title">
	<h2 id="defaults-title">{m.places_defaults_title()}</h2>
	{#each areaGroups as { area, places } (area.id)}
		<h3 class="area-name">{area.name}</h3>
		<ul class="place-list">
			{#each places as place (place.id)}
				<li class:hidden-place={place.hidden}>
					<span class="place-main">
						<span class="place-name">{place.name}</span>
						<span class="place-kind">{placeCategoryLabel[place.category]()}</span>
						{#if place.hidden}<span class="badge muted">{m.place_hidden()}</span>{/if}
					</span>
					<form method="POST" action="?/hide" use:enhance>
						<input type="hidden" name="id" value={place.id} />
						<input type="hidden" name="hidden" value={place.hidden ? 'false' : 'true'} />
						<button
							type="submit"
							class="link"
							aria-label={place.hidden
								? m.place_show_label({ name: place.name })
								: m.place_hide_label({ name: place.name })}
						>
							{place.hidden ? m.place_show() : m.place_hide()}
						</button>
					</form>
				</li>
			{/each}
		</ul>
	{:else}
		<p class="muted">{m.places_defaults_none()}</p>
	{/each}
	<p class="muted small">{m.places_osm_credit()}</p>
</section>

<style>
	.intro {
		margin: 0 0 1rem;
		max-width: 40rem;
	}

	.section-head {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		flex-wrap: wrap;
		gap: 0 1rem;
	}

	.section-head .feed-count {
		margin: 0;
	}

	.place-list {
		list-style: none;
		margin: 0 0 1rem;
		padding: 0;
	}

	.place-list li {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		grid-template-areas: 'main action' 'address action';
		align-items: center;
		gap: 0.1rem 0.75rem;
		min-height: 3rem;
		margin: 0;
		padding: 0.5rem 0;
	}

	.place-list li + li {
		border-top: 1px dashed var(--color-keyline);
	}

	.place-main {
		grid-area: main;
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 0 0.6rem;
		min-width: 0;
	}

	.place-name {
		font-weight: 700;
		overflow-wrap: anywhere;
	}

	.place-kind,
	.place-address {
		font-size: 0.875rem;
		color: var(--color-muted);
	}

	.place-address {
		grid-area: address;
		overflow-wrap: anywhere;
	}

	.place-list form {
		grid-area: action;
		margin: 0;
	}

	.hidden-place .place-name {
		color: var(--color-muted);
		font-weight: normal;
	}

	.place-list .place-empty {
		display: block;
		color: var(--color-muted);
	}

	.area-name {
		margin: 1rem 0 0.25rem;
		font-size: 1rem;
	}

	.add-form {
		display: grid;
		gap: 0.5rem;
		max-width: 36rem;
	}

	.add-row {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem 0.75rem;
	}

	.add-row .grow {
		flex: 1 1 14rem;
	}

	.hint {
		margin: -0.25rem 0 0;
	}

	.add-form button {
		justify-self: start;
	}
</style>
