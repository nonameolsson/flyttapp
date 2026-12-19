<script lang="ts">
	import { untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import {
		formatCoordinates,
		suggestQasaArea,
		type AreaErrors,
		type SearchArea
	} from '#lib/area.ts';
	import { inMunicipality, isFetched, landlordsFor, type Landlord } from '#lib/landlords.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { Town } from '#lib/towns.ts';
	import TownPicker from './TownPicker.svelte';

	/**
	 * Adds or edits a search area (spec 7.10). Picking a town fills in its
	 * center and Qasa area and turns on the catalog's landlords in its
	 * municipality; every field can still be changed by hand.
	 */
	let {
		area,
		town,
		catalog,
		values,
		errors,
		formError,
		saved
	}: {
		/** The saved area, or null for a new one. */
		area: SearchArea | null;
		/** The town the area was picked from, when it was. */
		town: Town | null;
		catalog: Landlord[];
		/** What was sent when the form came back with errors. */
		values: Record<string, string | string[]> | null;
		errors: AreaErrors;
		formError: string | null;
		saved: boolean;
	} = $props();

	// The form's own copy of the fields, so a picked town can fill them in.
	// It starts from the sent values, else the saved area; the parent remounts
	// the new-area form once an area is added.
	const start = untrack(() => ({
		name: values ? String(values.name ?? '') : (area?.name ?? ''),
		center: values ? String(values.center ?? '') : area ? formatCoordinates(area.center) : '',
		qasa: values ? values.qasa === 'on' : area ? area.qasaArea !== null : true,
		qasaArea: values ? String(values.qasa_area ?? '') : (area?.qasaArea ?? ''),
		landlords: values
			? Array.isArray(values.landlords)
				? values.landlords
				: []
			: (area?.landlords ?? []),
		town
	}));
	let name = $state(start.name);
	let center = $state(start.center);
	let qasa = $state(start.qasa);
	let qasaArea = $state(start.qasaArea);
	let landlords = $state<string[]>(start.landlords);
	let picked = $state<Town | null>(start.town);

	const key = $derived(area?.id ?? 'new');
	/** Landlords in the picked town's municipality come first, else those matching the name. */
	const ordered = $derived(landlordsFor(catalog, picked?.municipality ?? name));

	function onpick(next: Town) {
		// A Qasa area that was typed by hand is kept; an empty or suggested one follows the town.
		const suggested = suggestQasaArea(picked?.name ?? name) ?? '';
		if (qasaArea === '' || qasaArea === suggested) qasaArea = suggestQasaArea(next.name) ?? '';
		picked = next;
		center = formatCoordinates(next.center);
		const local = catalog.filter((l) => inMunicipality(l, next.municipality)).map((l) => l.id);
		landlords = [...new Set([...landlords, ...local])];
	}

	function ontype() {
		// A changed name is no longer the picked town, though its center stays.
		if (picked && name !== picked.name) picked = null;
	}
</script>

<form method="POST" action={area ? '?/saveArea' : '?/addArea'} use:enhance>
	{#if area}<input type="hidden" name="id" value={area.id} />{/if}
	<input type="hidden" name="town_id" value={picked?.id ?? ''} />
	<label for="area-name-{key}">{m.area_name_label()}</label>
	<TownPicker
		id="area-name-{key}"
		bind:value={name}
		invalid={errors.name}
		describedby="name-hint-{key}"
		{onpick}
		{ontype}
	/>
	<p class="muted small" id="name-hint-{key}">
		{#if picked}
			{m.area_town_picked({ municipality: picked.municipality, county: picked.county })}
		{:else}
			{m.area_name_hint()}
		{/if}
	</p>
	{#if errors.name}<p class="error" role="alert">{m.area_error_name()}</p>{/if}
	<label>
		{m.area_center_label()}
		<input
			name="center"
			bind:value={center}
			inputmode="decimal"
			placeholder="55.5565, 14.3532"
			required
			aria-invalid={errors.center}
			aria-describedby="center-hint-{key}"
		/>
	</label>
	<p class="muted small" id="center-hint-{key}">
		{picked ? m.area_center_from_town() : m.area_center_hint()}
	</p>
	{#if errors.center}<p class="error" role="alert">{m.area_error_center()}</p>{/if}
	<label class="checkbox">
		<input type="checkbox" name="qasa" bind:checked={qasa} />
		{m.area_qasa_label()}
	</label>
	<label>
		{m.area_qasa_area_label()}
		<input
			name="qasa_area"
			bind:value={qasaArea}
			maxlength="103"
			placeholder="se/…"
			autocapitalize="off"
			spellcheck="false"
			aria-invalid={errors.qasa_area}
			aria-describedby="qasa-hint-{key}"
		/>
	</label>
	<p class="muted small" id="qasa-hint-{key}">{m.area_qasa_area_hint()}</p>
	{#if errors.qasa_area}<p class="error" role="alert">{m.area_error_qasa_area()}</p>{/if}
	<fieldset>
		<legend>{m.area_landlords_label()}</legend>
		{#each ordered as landlord (landlord.id)}
			<label class="checkbox">
				<input type="checkbox" name="landlords" value={landlord.id} bind:group={landlords} />
				<span>
					{m.area_landlord_option({
						landlord: landlord.name,
						municipality: landlord.municipality
					})}
					<span class="muted small">
						· {isFetched(landlord.id) ? m.landlord_fetched() : m.landlord_listed()}
					</span>
				</span>
			</label>
		{:else}
			<p class="muted small">{m.area_landlords_none()}</p>
		{/each}
		<p class="muted small">
			{m.area_landlords_missing()} <a href="#suggest-landlord">{m.landlord_suggest_link()}</a>
		</p>
	</fieldset>
	{#if formError}<p class="error" role="alert">{formError}</p>{/if}
	<button type="submit">{area ? m.area_save() : m.area_add()}</button>
	{#if saved}<p role="status" class="success">{m.area_saved()}</p>{/if}
	<p class="muted small attribution">
		{m.town_attribution_prefix()}
		<a href="https://www.geonames.org" rel="external noopener" target="_blank">GeoNames</a>
		(CC BY 4.0)
	</p>
</form>

<style>
	.attribution {
		margin-top: 0.75rem;
	}
</style>
