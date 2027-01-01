<script lang="ts">
	import { deserialize, enhance, type SubmitFunction } from '$app/forms';
	import { resolve } from '$app/paths';
	import { onDestroy, tick } from 'svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import { Autosave } from '#lib/autosave/autosave.svelte.ts';
	import { saveOnLeaving } from '#lib/autosave/leaving.ts';
	import SaveState from '#lib/autosave/SaveState.svelte';
	import { fresh } from '#lib/optimistic/fresh.ts';
	import { kept, Optimistic, refocus } from '#lib/optimistic/optimistic.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import {
		MATRIX_MODES,
		OWN_CATEGORIES,
		TRAVEL_MODES,
		placeLocation,
		type CommuteErrors,
		type OwnCategory,
		type PlaceFormErrors
	} from '#lib/places.ts';
	import PlaceArrival from '#lib/places/PlaceArrival.svelte';
	import { placeCategoryLabel, travelModeLabel } from '#lib/places/labels.ts';
	import type { TravelMode } from '#lib/supabase/database.types.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	// Hiding a place shows at the tap; showing one again computes its travel
	// times on the server, which takes a while.
	const changes = new Optimistic<{ hidden: boolean }>();

	// A removed place leaves the list at once and the server when its undo has
	// passed, since its travel times and the commute's choice go with it.
	const goneIds = new SvelteSet<string>();
	let removal = $state.raw<{ id: string; name: string } | null>(null);
	let removalHeld = $state(false);
	let removeFailed = $state('');
	let ownPlaces = $derived(data.ownPlaces.filter((place) => !goneIds.has(place.id)));
	const placesUrl = resolve('/(app)/search/places');

	$effect(() => {
		if (!removal || removalHeld) return;
		const timer = setTimeout(() => void settleRemoval(), 10_000);
		return () => clearTimeout(timer);
	});
	onDestroy(() => void settleRemoval());

	/** Sends the removal that waits for its undo, if there is one. */
	async function settleRemoval() {
		const gone = removal;
		if (!gone) return;
		removal = null;
		removalHeld = false;
		const body = new FormData();
		body.set('id', gone.id);
		let removed = false;
		try {
			const response = await fetch(`${placesUrl}?/remove`, {
				method: 'POST',
				body,
				headers: { accept: 'application/json', 'x-sveltekit-action': 'true' },
				// The page may be on its way out: the undo was never used.
				keepalive: true
			});
			removed = deserialize(await response.text()).type === 'success';
		} catch {
			// No reception: the place is still there.
		}
		if (removed) await fresh(() => goneIds.delete(gone.id));
		else {
			goneIds.delete(gone.id);
			removeFailed = gone.name;
		}
	}

	let ownTitle = $state<HTMLElement>();

	const removePlace =
		(place: { id: string; name: string }): SubmitFunction =>
		({ cancel }) => {
			cancel();
			void settleRemoval();
			removeFailed = '';
			goneIds.add(place.id);
			removal = { id: place.id, name: place.name };
			// The button goes with its row.
			ownTitle?.focus({ preventScroll: true });
		};

	function undoRemoval() {
		if (!removal) return;
		goneIds.delete(removal.id);
		removal = null;
		removalHeld = false;
		ownTitle?.focus({ preventScroll: true });
	}

	let defaultPlaces = $derived(
		data.defaultPlaces.map((place) => ({
			...place,
			hidden: changes.over(place.id, { hidden: place.hidden }).hidden
		}))
	);
	// The area's default places, grouped under the area's name.
	let areaGroups = $derived(
		data.areas
			.map((area) => ({
				area,
				places: defaultPlaces.filter((place) => place.search_area_id === area.id)
			}))
			.filter((group) => group.places.length > 0)
	);

	/** A name to begin with: what kind of place it is, unless there is one called that already. */
	function nameFor(category: OwnCategory): string {
		const name = placeCategoryLabel[category]();
		return category === 'other' || ownPlaces.some((place) => place.name === name) ? '' : name;
	}
	/** The name follows the kind until it has been changed by hand. */
	function suggestName({ currentTarget }: Event & { currentTarget: HTMLSelectElement }) {
		const name = currentTarget.form?.elements.namedItem('name');
		if (!(name instanceof HTMLInputElement) || editing) return;
		const suggested = OWN_CATEGORIES.map((category) => placeCategoryLabel[category]());
		if (name.value !== '' && !suggested.includes(name.value)) return;
		name.value = nameFor(currentTarget.value as OwnCategory);
	}

	let values = $derived(
		form && 'values' in form && form.values
			? form.values
			: { name: nameFor('work'), category: 'work', location: '' }
	);
	let errors = $derived((form && 'addErrors' in form && form.addErrors) || {});
	let full = $derived(ownPlaces.length >= data.maxPlaces);

	/**
	 * A form that waits for the server: the page and what is typed stay without
	 * reception, and focus goes back to the button, which the wait and the
	 * answer take it from.
	 */
	function waiting(setBusy: (busy: boolean) => void, onsaved?: () => void): SubmitFunction {
		return async (input) => {
			setBusy(true);
			// A removal waiting for its undo still takes up one of the places.
			await settleRemoval();
			// The address says which home to go back to.
			const answer = await kept({ navigate: false })(input);
			corrected = '';
			return async (outcome) => {
				await answer?.(outcome);
				setBusy(false);
				if (onsaved && outcome.result.type === 'success') onsaved();
				else await refocus(() => input.submitter);
			};
		};
	}

	/** What a post without JavaScript answered about a place's arrival time. */
	function postedArrival(id: string): 'saved' | 'rejected' | undefined {
		if (form && 'arriveSaved' in form && form.arriveSaved === id) return 'saved';
		if (form && 'arriveError' in form && form.arriveError === id) return 'rejected';
	}

	/** The form whose address has been typed in since the answer: what was wrong with it is being corrected. */
	let corrected = $state('');

	/** True while a place is being added; looking up the address takes a moment. */
	let adding = $state(false);
	/** The form is folded once there are places; one sent with something wrong in it stays open. */
	let addOpen = $state<boolean>();
	let addFailed = $derived(Boolean(form && 'values' in form));
	const addPlace = waiting(
		(busy) => (adding = busy),
		() => {
			addOpen = false;
			ownTitle?.focus({ preventScroll: true });
		}
	);

	// One own place at a time is changed in its row.
	let editing = $state('');
	let savingEdit = $state(false);
	function openEdit(id: string) {
		editing = id;
	}
	async function closeEdit() {
		const id = editing;
		editing = '';
		await tick();
		document.getElementById(`edit-${id}`)?.focus({ preventScroll: true });
	}
	const editPlace = waiting(
		(busy) => (savingEdit = busy),
		() => void closeEdit()
	);
	const focusFirst = (node: HTMLInputElement) => node.focus();
	/** What the server said about the place being changed. */
	let edit = $derived(form && 'editId' in form && form.editId === editing ? form : null);
	let editErrors = $derived<PlaceFormErrors>(
		(edit && 'editErrors' in edit && edit.editErrors) || {}
	);
	let editLookup = $derived((edit && 'editLookup' in edit && edit.editLookup) || '');

	// The member's commute saves itself, like the arrival times above it.
	const commuteSave = new Autosave({ slip: true });
	let pickedMode = $state<TravelMode>();
	let pickedWeight = $state<number>();
	// What a field holds that the server would refuse is asked about there, by its own error.
	saveOnLeaving(commuteSave, () => commuteSave.status === 'invalid');
	let commuteMode = $derived(pickedMode ?? data.commute?.commute_mode ?? 'walking');
	// Until the travel time counts for the member, only whether it should is asked. Once it
	// has, its settings stay on the page, also with the slider back at 0.
	const FIRST_WEIGHT = 5;
	let weightSlider = $state<HTMLInputElement>();
	let opened = $state(false);
	let weight = $derived(pickedWeight ?? data.commute?.weight_commute ?? 0);
	let counts = $derived(opened || weight > 0);
	/** Every own place counts, and the last one is gone: nothing is left to count. */
	let noneLeft = $derived(
		weight > 0 && ownPlaces.length === 0 && data.commute?.commute_place_ids.length === 0
	);

	async function countCommute(event: MouseEvent) {
		if (!weightSlider) return;
		// The button goes with the question, and would take its own submit with it.
		event.preventDefault();
		weightSlider.value = String(FIRST_WEIGHT);
		pickedWeight = FIRST_WEIGHT;
		opened = true;
		// The slider is sent only once it is on.
		await tick();
		commuteSave.save();
		weightSlider.focus({ preventScroll: true });
	}

	// The places a commute can count: every visible one, by bus and train only the own.
	let commuteChoices = $derived([
		...ownPlaces,
		...(commuteMode === 'transit' ? [] : defaultPlaces.filter((place) => !place.hidden))
	]);
	let commuteErrors = $derived.by<CommuteErrors>(() => {
		const answer = commuteSave.answer === undefined ? form : commuteSave.answer;
		return (answer && 'commuteErrors' in answer && (answer.commuteErrors as CommuteErrors)) || {};
	});

	/** Before the form saves: keep what depends on the changed field in step. */
	function commuteChanged({ target, currentTarget }: Event & { currentTarget: HTMLFormElement }) {
		if (target instanceof HTMLSelectElement) pickedMode = target.value as TravelMode;
		if (!(target instanceof HTMLInputElement)) return;
		if (target.name !== 'commute_which' || target.value !== 'some') return;
		// Choosing starts from what counted until now: every own place.
		const boxes = [
			...currentTarget.querySelectorAll<HTMLInputElement>('input[name="commute_place"]')
		];
		if (boxes.some((box) => box.checked)) return;
		for (const box of boxes) box.checked = ownPlaces.some((place) => place.id === box.value);
	}

	const hidePlace = (id: string, hidden: boolean) =>
		changes.submit({
			key: id,
			change: () => (place) => ({ ...place, hidden })
		});

	function lookupText(reason: string): string {
		return reason === 'not_found' ? m.place_error_not_found() : m.place_error_unavailable();
	}

	function addErrorText(code: string): string {
		if (code === 'too_many_places') return m.error_too_many_places();
		return m.error_generic();
	}
</script>

<svelte:window onpagehide={settleRemoval} />

<svelte:head>
	<title>{m.places_title()} · {m.nav_us()} · {m.app_name()}</title>
</svelte:head>

{#snippet placeFields(
	key: string,
	values: { name: string; category: string; location: string },
	errors: PlaceFormErrors,
	lookup: string,
	focus = false
)}
	{@const wrong = corrected !== key && Boolean(errors.location || lookup)}
	<label>
		{data.travelTimes ? m.place_location_label() : m.place_location_label_off()}
		<input
			name="location"
			{@attach focus ? focusFirst : undefined}
			defaultValue={values.location}
			maxlength="300"
			required
			autocomplete="street-address"
			oninput={() => (corrected = key)}
			aria-invalid={wrong ? true : undefined}
			aria-describedby={wrong
				? `${key}-location-error ${key}-location-hint`
				: `${key}-location-hint`}
		/>
	</label>
	<p class="muted small hint" id="{key}-location-hint">
		{data.travelTimes ? m.place_location_hint() : m.place_location_hint_off()}
	</p>
	{#if wrong}
		<p class="error" role="alert" id="{key}-location-error">
			{lookup ? lookupText(lookup) : m.place_error_location()}
		</p>
	{/if}
	<div class="add-row">
		<label class="grow">
			{m.place_name_label()}
			<input
				name="name"
				defaultValue={values.name}
				maxlength="100"
				required
				autocomplete="off"
				aria-invalid={errors.name ? true : undefined}
				aria-describedby={errors.name ? `${key}-name-error` : undefined}
			/>
		</label>
		<label>
			{m.place_category_label()}
			<select
				name="category"
				onchange={suggestName}
				aria-invalid={errors.category ? true : undefined}
				aria-describedby={errors.category ? `${key}-category-error` : undefined}
			>
				{#each OWN_CATEGORIES as category (category)}
					<option value={category} selected={category === values.category}>
						{placeCategoryLabel[category]()}
					</option>
				{/each}
			</select>
		</label>
	</div>
	{#if errors.name}
		<p class="error" role="alert" id="{key}-name-error">{m.place_error_name()}</p>
	{/if}
	{#if errors.category}
		<p class="error" role="alert" id="{key}-category-error">{m.place_error_category()}</p>
	{/if}
{/snippet}

{#snippet addForm()}
	<form method="POST" action="?/add" class="add-form" use:enhance={addPlace}>
		{@render placeFields('add', values, errors, (form && 'lookup' in form && form.lookup) || '')}
		{#if form && 'addError' in form && form.addError}
			<p class="error" role="alert">{addErrorText(form.addError)}</p>
		{/if}
		<!-- When to arrive by bus and train begins at 08:30 and is changed on the place itself. -->
		<button type="submit" disabled={adding}>
			{adding ? m.place_adding() : m.place_add()}
		</button>
	</form>
{/snippet}

<h1>{m.places_title()}</h1>
{#if data.travelTimes || data.transit}
	<p class="intro">{ownPlaces.length > 0 ? m.places_intro_added() : m.places_intro()}</p>
{/if}
{#if !data.travelTimes}
	<p class="warning" role="status">{m.places_off()}</p>
{/if}

{#if form && 'removed' in form && form.removed}
	<p class="success" role="status">{m.place_removed_named({ name: form.removed })}</p>
{/if}
{#if removeFailed}
	<p class="error" role="alert">{m.place_remove_failed({ name: removeFailed })}</p>
{/if}
{#if form && 'actionError' in form && form.actionError}
	<p class="error" role="alert">{m.error_generic()}</p>
{/if}

<section class="card" aria-labelledby="own-title">
	<div class="section-head">
		<h2 id="own-title" tabindex="-1" bind:this={ownTitle}>{m.places_own_title()}</h2>
		<!-- Said only when there is soon no room for another. -->
		{#if ownPlaces.length >= data.maxPlaces - 5}
			<p class="feed-count">
				{m.places_count({ count: ownPlaces.length, max: data.maxPlaces })}
			</p>
		{/if}
	</div>
	{#if ownPlaces.length > 0}
		<ul class="place-list">
			{#each ownPlaces as place (place.id)}
				<li>
					<span class="place-main">
						<span class="place-name">{place.name}</span>
						{#if place.name !== placeCategoryLabel[place.category]()}
							<span class="place-kind">{placeCategoryLabel[place.category]()}</span>
						{/if}
					</span>
					<div class="place-actions">
						<button
							type="button"
							class="link"
							id="edit-{place.id}"
							aria-label={m.place_edit_label({ name: place.name })}
							aria-expanded={editing === place.id}
							onclick={() => (editing === place.id ? closeEdit() : openEdit(place.id))}
						>
							{m.place_edit()}
						</button>
						<form method="POST" action="?/remove" use:enhance={removePlace(place)}>
							<input type="hidden" name="id" value={place.id} />
							<button
								type="submit"
								class="link"
								aria-label={m.place_remove_label({ name: place.name })}
							>
								{m.place_remove()}
							</button>
						</form>
					</div>
					{#if place.address}
						<span class="place-address">{place.address}</span>
					{/if}
					{#if editing === place.id}
						{@const typed = edit && 'editValues' in edit ? edit.editValues : null}
						<form method="POST" action="?/edit" class="add-form edit-form" use:enhance={editPlace}>
							<input type="hidden" name="id" value={place.id} />
							{@render placeFields(
								`edit-${place.id}`,
								typed ?? {
									name: place.name,
									category: place.category,
									location: placeLocation(place)
								},
								editErrors,
								editLookup,
								true
							)}
							{#if edit && 'editFailed' in edit && edit.editFailed}
								<p class="error" role="alert">{m.error_generic()}</p>
							{/if}
							<div class="edit-actions">
								<button type="submit" disabled={savingEdit}>
									{savingEdit ? m.place_edit_saving() : m.place_edit_save()}
								</button>
								<button type="button" class="link" onclick={closeEdit}>
									{m.place_edit_cancel()}
								</button>
							</div>
						</form>
					{/if}
					{#if data.transit}
						<div class="arrival">
							<PlaceArrival {place} posted={postedArrival(place.id)} />
						</div>
					{/if}
				</li>
			{/each}
		</ul>
	{/if}

	{#if data.transit && ownPlaces.length > 0}
		<p class="muted small">{m.places_transit_hint()}</p>
	{/if}

	{#if form && 'edited' in form && form.edited}
		<p class="success" role="status">{m.place_edited({ name: form.edited })}</p>
	{/if}
	{#if form && 'added' in form && form.added && ownPlaces.some((place) => place.name === form.added)}
		<p class="success" role="status">
			{m.place_added({ name: form.added })}
			{#if data.home}
				<a href={resolve('/(app)/listings/[id]', { id: data.home.id })}>
					{m.place_added_home({ name: data.home.name })}
				</a>
			{:else}
				<a href="{resolve('/(app)')}?layout=map">{m.place_added_map()}</a>
			{/if}
		</p>
	{/if}

	{#if !full}
		{#if ownPlaces.length > 0}
			<details class="add-fold" bind:open={() => addOpen ?? addFailed, (open) => (addOpen = open)}>
				<summary>{m.place_add_title()}</summary>
				{@render addForm()}
			</details>
		{:else}
			{@render addForm()}
		{/if}
	{:else}
		<p class="muted">{m.error_too_many_places()}</p>
	{/if}
</section>

{#if data.commute && (ownPlaces.length > 0 || counts)}
	{@const commute = data.commute}
	<section class="card" aria-labelledby="commute-title">
		<h2 id="commute-title">{counts ? m.commute_title() : m.commute_ask()}</h2>
		<p class="intro">{counts ? m.commute_intro() : m.commute_ask_hint()}</p>
		<form
			method="POST"
			action="?/commute"
			class="commute-form"
			use:enhance={commuteSave.submit}
			{@attach commuteSave.form}
			onchangecapture={commuteChanged}
		>
			{#if noneLeft}<p>{m.commute_own_none()}</p>{/if}
			{#if counts}<SaveState save={commuteSave} />{/if}
			<div hidden={!counts}>
				<label class="slider">
					<span class="slider-head">
						<span>{m.commute_weight_label()}</span>
						<output class="carbon">{weight}</output>
					</span>
					<input
						type="range"
						name="weight_commute"
						min="0"
						max="10"
						step="1"
						defaultValue={commute.weight_commute}
						disabled={!counts}
						aria-describedby="commute-weight-hint"
						bind:this={weightSlider}
						oninput={(event) => {
							opened = true;
							pickedWeight = event.currentTarget.valueAsNumber;
						}}
					/>
				</label>
				<p class="muted small" id="commute-weight-hint">
					{weight > 0 ? m.weights_scale() : m.commute_weight_off()}
				</p>
			</div>
			<div class="add-row">
				<label>
					{m.commute_mode_label()}
					<select
						name="commute_mode"
						aria-invalid={commuteErrors.commute_mode ? true : undefined}
						aria-describedby={commuteErrors.commute_mode ? 'commute-mode-error' : undefined}
					>
						{#each commute.commute_mode === 'transit' || data.transit ? TRAVEL_MODES : MATRIX_MODES as mode (mode)}
							<option value={mode} selected={mode === commute.commute_mode}>
								{travelModeLabel[mode]()}
							</option>
						{/each}
					</select>
				</label>
				<label hidden={!counts}>
					{m.commute_target_label()}
					<input
						name="commute_target_min"
						type="number"
						inputmode="numeric"
						min="1"
						max="180"
						defaultValue={commute.commute_target_min}
						required
						aria-invalid={commuteErrors.commute_target_min ? true : undefined}
						aria-describedby={commuteErrors.commute_target_min ? 'commute-target-error' : undefined}
					/>
				</label>
				<label hidden={!counts}>
					{m.commute_max_label()}
					<input
						name="commute_max_min"
						type="number"
						inputmode="numeric"
						min="2"
						max="240"
						defaultValue={commute.commute_max_min}
						required
						aria-invalid={commuteErrors.commute_max_min ? true : undefined}
						aria-describedby={commuteErrors.commute_max_min ? 'commute-max-error' : undefined}
					/>
				</label>
			</div>
			{#if !counts}
				<button class="secondary" name="weight_commute" value={FIRST_WEIGHT} onclick={countCommute}>
					{m.commute_ask_yes()}
				</button>
			{/if}
			{#if !counts && commuteSave.status !== 'idle'}<SaveState save={commuteSave} />{/if}
			{#if commuteErrors.commute_mode}
				<p class="error" role="alert" id="commute-mode-error">{m.commute_error_mode()}</p>
			{/if}
			{#if commuteErrors.commute_target_min}
				<p class="error" role="alert" id="commute-target-error">{m.commute_error_target()}</p>
			{/if}
			{#if commuteErrors.commute_max_min}
				<p class="error" role="alert" id="commute-max-error">
					{commuteErrors.commute_max_min === 'below_target'
						? m.commute_error_below()
						: m.commute_error_max()}
				</p>
			{/if}
			{#if commuteChoices.length === 0 && counts}
				{#if !noneLeft}<p class="muted">{m.commute_transit_none()}</p>{/if}
			{:else}
				<fieldset
					class="commute-places"
					hidden={!counts}
					aria-describedby={commuteErrors.commute_place ? 'commute-place-error' : undefined}
				>
					<legend>{m.commute_places_label()}</legend>
					{#each [{ value: 'all', label: m.commute_which_all() }, { value: 'some', label: m.commute_which_some() }] as which (which.value)}
						<label class="check">
							<input
								type="radio"
								name="commute_which"
								value={which.value}
								defaultChecked={commute.commute_place_ids.length > 0 === (which.value === 'some')}
							/>
							<span>{which.label}</span>
						</label>
					{/each}
					<div class="chosen-places">
						{#each commuteChoices as place (place.id)}
							<label class="check">
								<input
									type="checkbox"
									name="commute_place"
									value={place.id}
									defaultChecked={commute.commute_place_ids.includes(place.id)}
								/>
								<span>
									{place.name}
									<span class="place-kind">{placeCategoryLabel[place.category]()}</span>
								</span>
							</label>
						{/each}
					</div>
					{#if commuteMode === 'transit'}
						<p class="muted small">{m.commute_transit_hint()}</p>
					{/if}
					{#if commuteErrors.commute_place}
						<p class="error" role="alert" id="commute-place-error">{m.commute_error_places()}</p>
					{/if}
				</fieldset>
			{/if}
			<noscript><button type="submit">{m.place_edit_save()}</button></noscript>
		</form>
	</section>
{/if}

<section class="card" aria-labelledby="defaults-title">
	<h2 id="defaults-title">{m.places_defaults_title()}</h2>
	{#if areaGroups.length > 0}<p class="intro">{m.places_defaults_intro()}</p>{/if}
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
					<form method="POST" action="?/hide" use:enhance={hidePlace(place.id, !place.hidden)}>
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

{#if removal}
	<div
		class="undo-slip"
		role="status"
		onpointerenter={() => (removalHeld = true)}
		onpointerleave={() => (removalHeld = false)}
		onfocusin={() => (removalHeld = true)}
		onfocusout={() => (removalHeld = false)}
	>
		<span class="undo-text">{m.place_removed_named({ name: removal.name })}</span>
		<button type="button" class="link" onclick={undoRemoval}>{m.feed_undo()}</button>
		<button
			type="button"
			class="link close"
			aria-label={m.feed_notice_close()}
			onclick={() => settleRemoval()}
		>
			<svg class="search-chip-x" viewBox="0 0 12 12" aria-hidden="true">
				<path d="M3 3l6 6M9 3l-6 6" />
			</svg>
		</button>
	</div>
{/if}

<style>
	.intro {
		margin: 0 0 1rem;
		max-width: 34rem;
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
		grid-template-areas: 'main action' 'address address' 'edit edit' 'arrive arrive';
		align-items: center;
		gap: 0 0.75rem;
		margin: 0;
		padding: 0.25rem 0;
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
		padding-bottom: 0.35rem;
		overflow-wrap: anywhere;
	}

	.place-list form {
		margin: 0;
	}

	.place-list li > form:not(.edit-form),
	.place-actions {
		grid-area: action;
	}

	.place-actions {
		display: flex;
		gap: 0.25rem;
	}

	.place-list .edit-form {
		grid-area: edit;
		padding: 0.25rem 0 0.75rem;
	}

	.edit-actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.25rem 1rem;
	}

	.edit-actions button.link {
		min-height: 2.75rem;
	}

	/* A thumb's height and width, without moving the word from the edge. */
	.place-list form > button.link,
	.place-actions > button.link {
		min-width: 2.75rem;
		min-height: 2.75rem;
		padding-inline: 0.5rem;
		margin-inline-end: -0.5rem;
		white-space: nowrap;
	}

	.arrival {
		grid-area: arrive;
		min-width: 0;
	}

	.hidden-place .place-name {
		color: var(--color-muted);
		font-weight: normal;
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

	.add-fold > summary {
		min-height: 2.75rem;
	}

	.add-fold[open] > summary {
		margin-bottom: 0.5rem;
	}

	.hint {
		margin: -0.25rem 0 0;
	}

	.add-form button {
		justify-self: start;
	}

	.commute-form {
		display: grid;
		gap: 0.75rem;
		max-width: 36rem;
	}

	.commute-form [hidden] {
		display: none;
	}

	.commute-form > button {
		justify-self: start;
	}

	.add-row input[type='number'] {
		width: 7rem;
	}

	.commute-places {
		margin: 0;
		padding: 0;
		border: 0;
	}

	.commute-places legend {
		font-weight: 700;
		padding: 0;
	}

	/* The boxes matter only when the places are chosen; without JavaScript too. */
	.commute-places:not(:has(input[value='some']:checked)) .chosen-places {
		display: none;
	}

	.chosen-places {
		padding-left: 1.75rem;
	}

	.check {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		min-height: 2.75rem;
		margin: 0;
	}

	.check .place-kind {
		margin-left: 0.4rem;
	}

	.check input {
		flex: none;
		width: 1.25rem;
		height: 1.25rem;
		margin: 0;
	}

	#own-title:focus:not(:focus-visible) {
		outline: none;
	}
</style>
