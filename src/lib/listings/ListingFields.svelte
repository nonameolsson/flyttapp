<script lang="ts">
	// The fields of a home entered by hand (spec 5): the same when it is added
	// (/listings/new) and when it is corrected (/listings/[id]/edit).
	import type { Snippet } from 'svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { contractLabel, typeLabel } from '#lib/listings/labels.ts';
	import type { ListingFormErrors, ListingFormField } from '#lib/listings/form.ts';
	import { listingErrorText } from '#lib/listings/form-errors.ts';
	import type { StandingPosition } from '#lib/listings/position.svelte.ts';

	type Props = {
		/** What a field starts with, or the fallback. Set as defaults, so drawing again never overwrites what is typed. */
		value: (name: string, fallback?: string) => string;
		/** What the server refused. */
		errors: ListingFormErrors;
		/** The same, with the dates checked against each other as they stand. */
		shownErrors?: ListingFormErrors;
		/** Key facts nobody has given, marked where they are filled in. */
		missing?: ListingFormField[];
		/** The contract is a guess from the text. */
		contractAssumed?: boolean;
		/** Sent along as hidden fields. */
		position: StandingPosition;
		exampleArea?: string | null;
		moreOpen?: boolean;
		/** What stands under the address: the position's button. */
		place?: Snippet;
	};

	let {
		value,
		errors,
		shownErrors = errors,
		missing = [],
		contractAssumed = false,
		position,
		exampleArea = null,
		moreOpen = $bindable(false),
		place
	}: Props = $props();

	// An address or a heading is enough, so together they are one thing to fix.
	let needsEither = $derived(
		errors.address?.reason === 'required' && errors.title?.reason === 'required'
	);
</script>

{#snippet fieldError(field: ListingFormField)}
	{@const error = shownErrors[field]}
	<!-- Read once, as the field's description, not again as part of its label. -->
	{#if error}<span class="field-error" id="e-{field}" aria-hidden="true">
			{listingErrorText(error)}
		</span>{/if}
{/snippet}

<!-- A key fact the text did not give is marked where it is filled in. -->
{#snippet fieldName(field: ListingFormField, label: string)}
	<span>
		{label}
		{#if missing.includes(field)}<span class="badge muted missing-mark">
				{m.listing_missing()}
			</span>{/if}
	</span>
{/snippet}

<fieldset>
	<legend>{m.new_listing_basics()}</legend>
	<label>
		{m.new_listing_url()}
		<input
			type="url"
			name="url"
			defaultValue={value('url')}
			maxlength="2000"
			placeholder="https://"
			id="f-url"
			aria-invalid={errors.url ? 'true' : undefined}
			aria-describedby={errors.url ? 'e-url' : undefined}
		/>
		<span class="muted small">{m.new_listing_url_hint()}</span>
		{@render fieldError('url')}
	</label>
	<label>
		{@render fieldName('address', m.new_listing_address())}
		<input
			name="address"
			defaultValue={value('address')}
			maxlength="300"
			id="f-address"
			aria-invalid={errors.address ? 'true' : undefined}
			aria-describedby={errors.address ? 'e-address' : undefined}
		/>
		<!-- The error says the same thing. -->
		{#if !needsEither}<span class="muted small">{m.new_listing_address_hint()}</span>{/if}
		{@render fieldError('address')}
	</label>
	{#if position.here}
		<input type="hidden" name="lat" value={position.here.lat} />
		<input type="hidden" name="lng" value={position.here.lng} />
	{/if}
	{@render place?.()}
	<label>
		{@render fieldName('area', m.new_listing_area())}
		<input
			name="area"
			defaultValue={value('area')}
			maxlength="200"
			placeholder={exampleArea ?? undefined}
			id="f-area"
			aria-invalid={errors.area ? 'true' : undefined}
			aria-describedby={errors.area ? 'e-area' : undefined}
		/>
		{@render fieldError('area')}
	</label>
	<label>
		{m.new_listing_heading()}
		<input
			name="title"
			defaultValue={value('title')}
			maxlength="300"
			id="f-title"
			aria-invalid={errors.title ? 'true' : undefined}
			aria-describedby={errors.title ? (needsEither ? 'e-address' : 'e-title') : undefined}
		/>
		<span class="muted small">{m.new_listing_heading_hint()}</span>
		<!-- Either one is enough: said once, at the address. -->
		{#if !needsEither}{@render fieldError('title')}{/if}
	</label>
	<div class="row">
		<label>
			{@render fieldName('type', m.listing_field_type())}
			<select
				name="type"
				value={value('type')}
				id="f-type"
				aria-invalid={errors.type ? 'true' : undefined}
				aria-describedby={errors.type ? 'e-type' : undefined}
			>
				<option value="">{m.listing_unknown()}</option>
				{#each Object.entries(typeLabel) as [key, label] (key)}
					<option value={key}>{label()}</option>
				{/each}
			</select>
			{@render fieldError('type')}
		</label>
		<label>
			{@render fieldName('contract_type', m.listing_field_contract())}
			<select
				name="contract_type"
				value={value('contract_type', 'unknown')}
				id="f-contract_type"
				aria-invalid={errors.contract_type ? 'true' : undefined}
				aria-describedby={errors.contract_type
					? 'e-contract_type'
					: contractAssumed
						? 'contract-assumed'
						: undefined}
			>
				{#each Object.entries(contractLabel) as [key, label] (key)}
					<option value={key}>{label()}</option>
				{/each}
			</select>
			{#if contractAssumed}<span class="muted small" id="contract-assumed" aria-hidden="true">
					{m.new_listing_contract_assumed()}
				</span>{/if}
			{@render fieldError('contract_type')}
		</label>
	</div>
</fieldset>

<fieldset>
	<legend>{m.new_listing_size_and_rent()}</legend>
	<div class="row">
		<label>
			{@render fieldName('rent_sek', m.new_listing_rent())}
			<input
				inputmode="numeric"
				name="rent_sek"
				class="figure"
				defaultValue={value('rent_sek')}
				id="f-rent_sek"
				aria-invalid={errors.rent_sek ? 'true' : undefined}
				aria-describedby={errors.rent_sek ? 'e-rent_sek' : undefined}
			/>
			{@render fieldError('rent_sek')}
		</label>
		<label>
			{m.new_listing_utilities()}
			<input
				inputmode="numeric"
				name="utilities_sek"
				class="figure"
				defaultValue={value('utilities_sek')}
				id="f-utilities_sek"
				aria-invalid={errors.utilities_sek ? 'true' : undefined}
				aria-describedby={errors.utilities_sek ? 'e-utilities_sek' : undefined}
			/>
			{@render fieldError('utilities_sek')}
		</label>
	</div>
	<div class="row">
		<label>
			{@render fieldName('rooms', m.listing_field_rooms())}
			<input
				inputmode="decimal"
				name="rooms"
				class="figure"
				defaultValue={value('rooms')}
				id="f-rooms"
				aria-invalid={errors.rooms ? 'true' : undefined}
				aria-describedby={errors.rooms ? 'e-rooms' : undefined}
			/>
			{@render fieldError('rooms')}
		</label>
		<label>
			{@render fieldName('size_m2', m.new_listing_size())}
			<input
				inputmode="decimal"
				name="size_m2"
				class="figure"
				defaultValue={value('size_m2')}
				id="f-size_m2"
				aria-invalid={errors.size_m2 ? 'true' : undefined}
				aria-describedby={errors.size_m2 ? 'e-size_m2' : undefined}
			/>
			{@render fieldError('size_m2')}
		</label>
	</div>
</fieldset>

<details class="more" open={moreOpen} ontoggle={(event) => (moreOpen = event.currentTarget.open)}>
	<summary>{m.new_listing_details()}</summary>
	<fieldset aria-label={m.new_listing_details()}>
		<div class="row">
			{#each [['balcony', m.listing_field_balcony()], ['garden', m.listing_field_garden()], ['furnished', m.listing_field_furnished()]] as [name, label] (name)}
				<label>
					{label}
					<select {name} value={value(name)} id="f-{name}">
						<option value="">{m.listing_unknown()}</option>
						<option value="yes">{m.listing_yes()}</option>
						<option value="no">{m.listing_no()}</option>
					</select>
				</label>
			{/each}
		</div>
		<div class="row">
			<label>
				{m.listing_field_build_year()}
				<input
					inputmode="numeric"
					name="build_year"
					class="figure"
					defaultValue={value('build_year')}
					id="f-build_year"
					aria-invalid={errors.build_year ? 'true' : undefined}
					aria-describedby={errors.build_year ? 'e-build_year' : undefined}
				/>
				{@render fieldError('build_year')}
			</label>
			<label>
				{m.listing_field_renovation_year()}
				<input
					inputmode="numeric"
					name="renovation_year"
					class="figure"
					defaultValue={value('renovation_year')}
					id="f-renovation_year"
					aria-invalid={errors.renovation_year ? 'true' : undefined}
					aria-describedby={errors.renovation_year ? 'e-renovation_year' : undefined}
				/>
				{@render fieldError('renovation_year')}
			</label>
		</div>
		<div class="row">
			<label>
				{@render fieldName('available_from', m.listing_field_available_from())}
				<input
					type="date"
					name="available_from"
					defaultValue={value('available_from')}
					id="f-available_from"
					aria-invalid={errors.available_from ? 'true' : undefined}
					aria-describedby={errors.available_from ? 'e-available_from' : undefined}
				/>
				{@render fieldError('available_from')}
			</label>
			<label>
				{m.new_listing_available_to()}
				<input
					type="date"
					name="available_to"
					defaultValue={value('available_to')}
					id="f-available_to"
					aria-invalid={shownErrors.available_to ? 'true' : undefined}
					aria-describedby={shownErrors.available_to ? 'e-available_to' : undefined}
				/>
				{@render fieldError('available_to')}
			</label>
			<label>
				{m.listing_field_closes_at()}
				<input
					type="date"
					name="closes_at"
					defaultValue={value('closes_at')}
					id="f-closes_at"
					aria-invalid={errors.closes_at ? 'true' : undefined}
					aria-describedby={errors.closes_at ? 'e-closes_at' : undefined}
				/>
				{@render fieldError('closes_at')}
			</label>
		</div>
		<label>
			{m.listing_description_title()}
			<textarea
				name="description"
				rows="8"
				maxlength="20000"
				defaultValue={value('description')}
				id="f-description"
				aria-invalid={errors.description ? 'true' : undefined}
				aria-describedby={errors.description ? 'e-description' : undefined}></textarea>
			{@render fieldError('description')}
		</label>
	</fieldset>
</details>

<style>
	summary {
		min-height: 2.75rem;
	}

	/* Fields shrink with the screen when the text is enlarged. */
	fieldset {
		margin-block: 0 1rem;
		grid-template-columns: minmax(0, 1fr);
		min-width: 0;
	}

	fieldset label {
		grid-template-columns: minmax(0, 1fr);
	}

	/* Jumped to from a list of fields: the label clears the pinned header. */
	fieldset :is(input, select, textarea) {
		scroll-margin-top: calc(var(--app-tabs-height) + 3.5rem);
		/* And the save bar below. */
		scroll-margin-bottom: 6rem;
	}

	/* The mark comes and goes while typing, without moving the field. */
	.missing-mark {
		margin-block: -0.2rem;
		font-size: 0.75rem;
		line-height: 1.2;
	}
</style>
