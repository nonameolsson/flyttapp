<script lang="ts">
	import { enhance, type SubmitFunction } from '$app/forms';
	import { confirmed, kept, Optimistic, refocus } from '#lib/optimistic/optimistic.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import {
		DEFAULT_ARRIVE_BY,
		MATRIX_MODES,
		OWN_CATEGORIES,
		TRAVEL_MODES,
		type CommuteErrors
	} from '#lib/places.ts';
	import PlaceArrival from '#lib/places/PlaceArrival.svelte';
	import { placeCategoryLabel, travelModeLabel } from '#lib/places/labels.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	// Removing or hiding a place shows at the tap; showing one again computes
	// its travel times on the server, which takes a while.
	const changes = new Optimistic<{ removed: boolean; hidden: boolean }>();
	let ownPlaces = $derived(
		data.ownPlaces.filter(
			(place) => !changes.over(place.id, { removed: false, hidden: false }).removed
		)
	);
	let defaultPlaces = $derived(
		data.defaultPlaces.map((place) => ({
			...place,
			hidden: changes.over(place.id, { removed: false, hidden: place.hidden }).hidden
		}))
	);
	let removed = $state(false);
	$effect(() => {
		void form;
		removed = false;
	});

	// The area's default places, grouped under the area's name.
	let areaGroups = $derived(
		data.areas
			.map((area) => ({
				area,
				places: defaultPlaces.filter((place) => place.search_area_id === area.id)
			}))
			.filter((group) => group.places.length > 0)
	);

	let values = $derived(
		form && 'values' in form && form.values
			? form.values
			: { name: '', category: 'work', location: '', arrive_by: DEFAULT_ARRIVE_BY }
	);
	let errors = $derived((form && 'addErrors' in form && form.addErrors) || {});
	let full = $derived(ownPlaces.length >= data.maxPlaces);

	/**
	 * A form that waits for the server: the page and what is typed stay without
	 * reception, and focus goes back to the button, which the wait and the
	 * answer take it from.
	 */
	function waiting(
		setBusy: (busy: boolean) => void,
		options?: Parameters<typeof kept>[0]
	): SubmitFunction {
		return async (input) => {
			setBusy(true);
			const answer = await kept(options)(input);
			return async (outcome) => {
				await answer?.(outcome);
				setBusy(false);
				await refocus(() => input.submitter);
			};
		};
	}

	/** What a post without JavaScript answered about a place's arrival time. */
	function postedArrival(id: string): 'saved' | 'rejected' | undefined {
		if (form && 'arriveSaved' in form && form.arriveSaved === id) return 'saved';
		if (form && 'arriveError' in form && form.arriveError === id) return 'rejected';
	}

	/** True while a place is being added; looking up the address takes a moment. */
	let adding = $state(false);
	const addPlace = waiting((busy) => (adding = busy));

	// The places a member can count their commute to: every visible place.
	let commutePlaces = $derived([...ownPlaces, ...defaultPlaces.filter((place) => !place.hidden)]);
	let commuteErrors = $derived<CommuteErrors>(
		(form && 'commuteErrors' in form && form.commuteErrors) || {}
	);
	let savingCommute = $state(false);
	const saveCommute = waiting((busy) => (savingCommute = busy), { reset: false });

	const removePlace = (id: string) =>
		confirmed(
			() => m.place_remove_confirm(),
			changes.submit({
				key: id,
				change: () => (place) => ({ ...place, removed: true }),
				onstart: () => (removed = true),
				onfailed: () => (removed = false)
			})
		);

	const hidePlace = (id: string, hidden: boolean) =>
		changes.submit({
			key: id,
			change: () => (place) => ({ ...place, hidden }),
			onstart: () => (removed = false)
		});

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

{#if removed || (form && 'removed' in form && form.removed)}
	<p class="success" role="status">{m.place_removed()}</p>
{/if}
{#if form && 'actionError' in form && form.actionError}
	<p class="error" role="alert">{m.error_generic()}</p>
{/if}

<section class="card" aria-labelledby="own-title">
	<div class="section-head">
		<h2 id="own-title">{m.places_own_title()}</h2>
		<p class="feed-count">
			{m.places_count({ count: ownPlaces.length, max: data.maxPlaces })}
		</p>
	</div>
	<ul class="place-list">
		{#each ownPlaces as place (place.id)}
			<li>
				<span class="place-main">
					<span class="place-name">{place.name}</span>
					<span class="place-kind">{placeCategoryLabel[place.category]()}</span>
				</span>
				{#if place.address}
					<span class="place-address">{place.address}</span>
				{/if}
				<form method="POST" action="?/remove" use:enhance={removePlace(place.id)}>
					<input type="hidden" name="id" value={place.id} />
					<button
						type="submit"
						class="link"
						aria-label={m.place_remove_label({ name: place.name })}
					>
						{m.place_remove()}
					</button>
				</form>
				{#if data.transit}
					<div class="arrival">
						<PlaceArrival {place} posted={postedArrival(place.id)} />
					</div>
				{/if}
			</li>
		{:else}
			<li class="place-empty">{m.places_own_none()}</li>
		{/each}
	</ul>

	{#if data.transit && ownPlaces.length > 0}
		<p class="muted small">{m.places_transit_hint()}</p>
	{/if}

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
						defaultValue={values.name}
						maxlength="100"
						required
						autocomplete="off"
						aria-invalid={errors.name ? true : undefined}
						aria-describedby={errors.name ? 'name-error' : undefined}
					/>
				</label>
				<label>
					{m.place_category_label()}
					<select name="category">
						{#each OWN_CATEGORIES as category (category)}
							<option value={category} selected={category === values.category}>
								{placeCategoryLabel[category]()}
							</option>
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
					defaultValue={values.location}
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
			{#if data.transit}
				<label class="arrive">
					{m.place_arrive_label()}
					<input
						name="arrive_by"
						type="time"
						defaultValue={values.arrive_by || DEFAULT_ARRIVE_BY}
						required
						aria-invalid={errors.arrive_by ? true : undefined}
					/>
				</label>
				{#if errors.arrive_by}
					<p class="error" role="alert">{m.place_error_arrive()}</p>
				{/if}
			{/if}
			<button type="submit" disabled={adding}>
				{adding ? m.place_adding() : m.place_add()}
			</button>
		</form>
	{:else}
		<p class="muted">{m.error_too_many_places()}</p>
	{/if}
</section>

{#if data.commute}
	{@const commute = data.commute}
	<section class="card" aria-labelledby="commute-title">
		<h2 id="commute-title">{m.commute_title()}</h2>
		<p class="intro">{m.commute_intro()}</p>
		<p class="muted small">
			{commute.weight_commute > 0
				? m.commute_weight_on({ weight: commute.weight_commute })
				: m.commute_weight_off()}
		</p>
		{#if commutePlaces.length === 0}
			<p class="muted">{m.commute_no_places()}</p>
		{:else}
			<form method="POST" action="?/commute" class="commute-form" use:enhance={saveCommute}>
				<div class="add-row">
					<label>
						{m.commute_mode_label()}
						<select name="commute_mode">
							{#each commute.commute_mode === 'transit' || data.transit ? TRAVEL_MODES : MATRIX_MODES as mode (mode)}
								<option value={mode} selected={mode === commute.commute_mode}>
									{travelModeLabel[mode]()}
								</option>
							{/each}
						</select>
					</label>
					<label>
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
						/>
					</label>
					<label>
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
						/>
					</label>
				</div>
				{#if data.transit}
					<p class="muted small hint">{m.commute_transit_hint()}</p>
				{/if}
				{#if commuteErrors.commute_mode}
					<p class="error" role="alert">{m.commute_error_mode()}</p>
				{/if}
				{#if commuteErrors.commute_target_min}
					<p class="error" role="alert">{m.commute_error_target()}</p>
				{/if}
				{#if commuteErrors.commute_max_min}
					<p class="error" role="alert">
						{commuteErrors.commute_max_min === 'below_target'
							? m.commute_error_below()
							: m.commute_error_max()}
					</p>
				{/if}
				<fieldset class="commute-places">
					<legend>{m.commute_places_label()}</legend>
					<p class="muted small hint">{m.commute_places_hint()}</p>
					{#each commutePlaces as place (place.id)}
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
				</fieldset>
				<div class="commute-actions">
					<button type="submit" disabled={savingCommute}>{m.commute_save()}</button>
					{#if form && 'commuteSaved' in form && form.commuteSaved}
						<p class="success" role="status">{m.commute_saved()}</p>
					{/if}
					{#if form && 'commuteFailed' in form && form.commuteFailed}
						<p class="error" role="alert">{m.error_generic()}</p>
					{/if}
				</div>
			</form>
		{/if}
	</section>
{/if}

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
		grid-template-areas: 'main action' 'address action' 'arrive arrive';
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

	/* A thumb's height and width, without moving the word from the edge. */
	.place-list form > button.link {
		min-width: 2.75rem;
		min-height: 2.75rem;
		padding-inline: 0.5rem;
		margin-inline-end: -0.5rem;
	}

	.arrival {
		grid-area: arrive;
		min-width: 0;
	}

	.arrive {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0 0.5rem;
		font-size: 0.875rem;
	}

	.arrive input {
		width: auto;
		max-width: 100%;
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

	.commute-form {
		display: grid;
		gap: 0.75rem;
		max-width: 36rem;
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

	.check {
		display: flex;
		align-items: baseline;
		gap: 0.5rem;
		min-height: 2.75rem;
		padding: 0.25rem 0;
	}

	.check .place-kind {
		margin-left: 0.4rem;
	}

	.commute-actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem 1rem;
	}

	.commute-actions p {
		margin: 0;
	}
</style>
