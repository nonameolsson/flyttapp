<script lang="ts">
	import { untrack } from 'svelte';
	import { enhance, type SubmitFunction } from '$app/forms';
	import { resolve } from '$app/paths';
	import {
		formatCoordinates,
		suggestQasaArea,
		type AreaErrors,
		type SearchArea
	} from '#lib/area.ts';
	import {
		areaLandlords,
		fetchText,
		hasOtherLandlords,
		inMunicipality,
		searchLandlords,
		viaBoio,
		type Landlord
	} from '#lib/landlords.ts';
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
		saved,
		admin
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
		/** Set on Admin > Hushåll, where the area is another household's: whose, and how the form is sent. */
		admin?: { household: string; submit: SubmitFunction; pending: boolean };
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

	const key = $derived(area?.id ?? (admin ? `new-${admin.household}` : 'new'));
	const municipality = $derived(picked?.municipality ?? name);
	/**
	 * Landlords to tick: those in the area's municipality, plus any already
	 * ticked. Landlords elsewhere are added through the search below, so the
	 * list stays short however large the catalog grows.
	 */
	const ordered = $derived(areaLandlords(catalog, municipality, landlords));
	const shownIds = $derived(ordered.map((l) => l.id));
	let query = $state('');
	const found = $derived(searchLandlords(catalog, query, shownIds));
	const canSearch = $derived(hasOtherLandlords(catalog, shownIds));

	function add(id: string) {
		landlords = [...new Set([...landlords, id])];
	}
	/** Boio landlords in this municipality, named so members know they are covered. */
	const boioHere = $derived(
		municipality.trim() === ''
			? []
			: catalog
					.filter((l) => viaBoio(l) && inMunicipality(l, municipality))
					.map((l) => l.name)
					.sort((a, b) => a.localeCompare(b, 'sv'))
	);

	function onpick(next: Town) {
		// A Qasa area that was typed by hand is kept; an empty or suggested one follows the town.
		const suggested = suggestQasaArea(picked?.name ?? name) ?? '';
		if (qasaArea === '' || qasaArea === suggested) qasaArea = suggestQasaArea(next.name) ?? '';
		picked = next;
		center = formatCoordinates(next.center);
		const local = catalog
			.filter((l) => !viaBoio(l) && inMunicipality(l, next.municipality))
			.map((l) => l.id);
		landlords = [...new Set([...landlords, ...local])];
	}

	function ontype() {
		// A changed name is no longer the picked town, though its center stays.
		if (picked && name !== picked.name) picked = null;
	}
</script>

<form
	method="POST"
	action={area ? '?/saveArea' : '?/addArea'}
	use:enhance={admin?.submit}
	class="area-form"
>
	{#if admin}<input type="hidden" name="household" value={admin.household} />{/if}
	{#if area}<input type="hidden" name="id" value={area.id} />{/if}
	<input type="hidden" name="town_id" value={picked?.id ?? ''} />

	<fieldset class="group">
		<legend>{m.area_group_place()}</legend>
		<div class="field">
			<label for="area-name-{key}">{m.area_name_label()}</label>
			<TownPicker
				id="area-name-{key}"
				bind:value={name}
				invalid={errors.name}
				describedby="name-hint-{key}"
				{onpick}
				{ontype}
			/>
			<p class="hint" id="name-hint-{key}">
				{#if picked}
					{m.area_town_picked({ municipality: picked.municipality, county: picked.county })}
				{:else}
					{m.area_name_hint()}
				{/if}
			</p>
			{#if errors.name}<p class="error" role="alert">{m.area_error_name()}</p>{/if}
		</div>
		<div class="field">
			<label for="area-center-{key}">{m.area_center_label()}</label>
			<input
				id="area-center-{key}"
				name="center"
				bind:value={center}
				inputmode="decimal"
				placeholder="55.5565, 14.3532"
				required
				aria-invalid={errors.center}
				aria-describedby="center-hint-{key}"
			/>
			<p class="hint" id="center-hint-{key}">
				{picked ? m.area_center_from_town() : m.area_center_hint()}
			</p>
			{#if errors.center}<p class="error" role="alert">{m.area_error_center()}</p>{/if}
		</div>
	</fieldset>

	<fieldset class="group">
		<legend>{m.area_group_sources()}</legend>
		<p class="paused" id="paused-{key}">{m.area_sources_paused()}</p>
		<div class="field">
			<label class="checkbox">
				<input type="checkbox" name="qasa" bind:checked={qasa} aria-describedby="paused-{key}" />
				{m.area_qasa_label()}
			</label>
			{#if qasa}
				<div class="field nested">
					<label for="area-qasa-{key}">{m.area_qasa_area_label()}</label>
					<input
						id="area-qasa-{key}"
						name="qasa_area"
						bind:value={qasaArea}
						maxlength="103"
						placeholder="se/…"
						autocapitalize="off"
						spellcheck="false"
						aria-invalid={errors.qasa_area}
						aria-describedby="qasa-hint-{key}"
					/>
					<p class="hint" id="qasa-hint-{key}">{m.area_qasa_area_hint()}</p>
					{#if errors.qasa_area}<p class="error" role="alert">{m.area_error_qasa_area()}</p>{/if}
				</div>
			{/if}
		</div>
		<div class="field" role="group" aria-labelledby="landlords-{key}">
			<p class="field-label" id="landlords-{key}">{m.area_landlords_label()}</p>
			{#each ordered as landlord (landlord.id)}
				<label class="checkbox">
					<input type="checkbox" name="landlords" value={landlord.id} bind:group={landlords} />
					<span>
						{m.area_landlord_option({
							landlord: landlord.name,
							municipality: landlord.municipality
						})}
						<span class="muted small">
							· {fetchText(landlord)}
						</span>
					</span>
				</label>
			{:else}
				<p class="hint">
					{municipality.trim() === ''
						? m.area_landlords_pick_town()
						: m.area_landlords_none({ municipality })}
				</p>
			{/each}
			{#if boioHere.length > 0}
				<details class="boio">
					<summary class="hint">
						{boioHere.length === 1
							? m.area_landlords_via_boio_one()
							: m.area_landlords_via_boio({ count: boioHere.length })}
					</summary>
					<p class="hint">{boioHere.join(', ')}</p>
				</details>
			{/if}
			{#if canSearch}
				<div class="search">
					<label class="small" for="landlord-search-{key}">{m.area_landlords_search_label()}</label>
					<input
						id="landlord-search-{key}"
						type="search"
						bind:value={query}
						placeholder={m.area_landlords_search_placeholder()}
						autocomplete="off"
						onkeydown={(event) => {
							// Enter here adds the first match instead of saving the form.
							if (event.key !== 'Enter') return;
							event.preventDefault();
							if (found[0]) add(found[0].id);
						}}
					/>
					{#if query.trim().length >= 2}
						<ul class="found" aria-live="polite">
							{#each found as landlord (landlord.id)}
								<li>
									<button
										type="button"
										class="link"
										aria-label={m.area_landlords_add({ landlord: landlord.name })}
										onclick={() => add(landlord.id)}
									>
										+ {m.area_landlord_option({
											landlord: landlord.name,
											municipality: landlord.municipality
										})}
									</button>
								</li>
							{:else}
								<li class="hint">
									{admin ? m.area_landlords_search_none() : m.area_landlords_search_empty()}
								</li>
							{/each}
						</ul>
					{/if}
				</div>
			{/if}
			{#if !admin}
				<p class="hint">
					{m.area_landlords_missing()}
					<a href={resolve('/(app)/search/landlords')}>{m.landlord_suggest_link()}</a>
				</p>
			{/if}
		</div>
	</fieldset>

	{#if formError}<p class="error" role="alert">{formError}</p>{/if}
	<div class="form-actions">
		<button type="submit" disabled={admin?.pending}>{area ? m.area_save() : m.area_add()}</button>
		{#if area}
			<button type="submit" class="link remove" formaction="?/removeArea" formnovalidate>
				{m.area_remove_full()}
			</button>
		{/if}
	</div>
	{#if saved}<p role="status" class="success">{m.area_saved_fetching()}</p>{/if}
</form>

<style>
	.area-form {
		gap: 0;
		margin: 0;
	}

	/* Groups are sections of one form, not boxes: a label and a perforation between them */
	.group {
		border: none;
		border-radius: 0;
		background: none;
		padding: 0 0 1rem;
		margin: 0;
		gap: 1rem;
		min-width: 0;
	}

	.group + .group {
		border-top: 1px dashed var(--color-border);
		padding-top: 0.85rem;
	}

	.group legend {
		padding: 0;
		margin: 0 0 0.25rem;
		font-size: 0.8rem;
		letter-spacing: 0.1em;
		color: var(--color-muted);
	}

	.field {
		display: grid;
		gap: 0.3rem;
		min-width: 0;
	}

	.field-label {
		margin: 0;
		font-family: var(--font-label);
		font-weight: 700;
		letter-spacing: 0.02em;
	}

	.nested {
		margin: 0.35rem 0 0 1.6rem;
	}

	.hint {
		margin: 0;
		font-size: 0.875rem;
		color: var(--color-muted);
		max-width: 38rem;
	}

	.paused {
		margin: 0;
		max-width: 38rem;
	}

	.boio summary {
		cursor: pointer;
	}

	.search {
		display: grid;
		gap: 0.3rem;
		margin-top: 0.5rem;
	}

	.found {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		gap: 0.35rem;
	}

	.found button {
		text-align: left;
	}

	.form-actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.75rem 1.5rem;
		padding-top: 1rem;
		border-top: 1px dashed var(--color-border);
	}

	.remove {
		color: var(--color-error);
	}

	.success {
		margin: 0.75rem 0 0;
	}
</style>
