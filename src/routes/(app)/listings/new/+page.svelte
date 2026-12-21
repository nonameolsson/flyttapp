<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { m } from '#lib/paraglide/messages.js';
	import { contractLabel, typeLabel } from '#lib/listings/labels.ts';
	import { bookmarkletHref } from '#lib/listings/paste.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	// A form result wins; before one, what was shared to the app fills the form.
	let values = $derived<Record<string, string>>(
		(form && 'values' in form && form.values) || (!form && data.shared?.values) || {}
	);
	let shared = $derived(!form && data.shared !== null);
	// What is in the paste box: what was shared, or what was just read with Fyll i.
	let pastedText = $derived(
		(form && 'pasted' in form && form.pasted) || (shared && data.shared?.pasted) || ''
	);
	// A listing the household already has with this link, shown before saving.
	let duplicate = $derived(
		(form && 'duplicate' in form && form.duplicate) || (!form && data.shared?.duplicate) || null
	);
	let bookmarklet = $derived(bookmarkletHref(page.url.origin));
	let bookmarkletClicked = $state(false);
	let errors = $derived<Record<string, boolean | undefined>>(
		(form && 'errors' in form && form.errors) || {}
	);

	const value = (name: string, fallback = '') => values[name] ?? fallback;
</script>

<svelte:head>
	<title>{m.new_listing_title()} · {m.app_name()}</title>
</svelte:head>

<p><a href={resolve('/(app)')}>← {m.listing_back()}</a></p>
<h1>{m.new_listing_title()}</h1>

<section class="card">
	<h2>{m.new_listing_paste_title()}</h2>
	<p class="muted">{m.new_listing_paste_intro()}</p>
	<form method="POST" action="?/parse">
		<label>
			{m.new_listing_paste_label()}
			<textarea name="pasted" rows="6" maxlength="20000" value={pastedText}></textarea>
		</label>
		<button type="submit">{m.new_listing_paste_button()}</button>
		{#if form && 'pasteEmpty' in form}<p class="error" role="alert">
				{m.new_listing_paste_empty()}
			</p>{/if}
		{#if shared}<p role="status" class="success">{m.new_listing_shared_done()}</p>{/if}
		{#if form && 'parsed' in form}<p role="status" class="success">
				{m.new_listing_paste_done()}
			</p>{/if}
	</form>
	<details>
		<summary>{m.new_listing_quick_title()}</summary>
		<p>{m.new_listing_quick_phone()}</p>
		<!-- Only on a device with a mouse: a phone has no bookmarks bar to drag to. -->
		<div class="bookmarklet">
			<p id="bookmarklet-how">{m.new_listing_quick_computer()}</p>
			<!-- A bookmarklet is a javascript: link by design; it runs only from the bookmarks bar. -->
			<!-- eslint-disable svelte/no-navigation-without-resolve -->
			<p>
				<a
					class="button secondary"
					draggable="true"
					href={bookmarklet}
					aria-describedby="bookmarklet-how"
					onclick={(event) => {
						// Clicked here it would only open this page again; say how it is used.
						event.preventDefault();
						bookmarkletClicked = true;
					}}
				>
					{m.new_listing_bookmarklet()}
				</a>
			</p>
			<!-- eslint-enable svelte/no-navigation-without-resolve -->
			<p role="status" class="muted small">
				{#if bookmarkletClicked}{m.new_listing_bookmarklet_drag()}{/if}
			</p>
		</div>
	</details>
</section>

{#if form && 'saveFailed' in form}<p class="error" role="alert">{m.error_generic()}</p>{/if}
{#if form && 'errors' in form}<p class="error" role="alert">{m.settings_invalid()}</p>{/if}
{#if duplicate}
	<p class="warning" role="alert">
		{duplicate.name
			? m.new_listing_duplicate_named({ name: duplicate.name })
			: m.new_listing_duplicate()}
		<a href={resolve('/(app)/listings/[id]', { id: duplicate.id })}>
			{m.new_listing_duplicate_open()}
		</a>
	</p>
{/if}

<!-- Keyed on the form result so the fields pick up values read from a paste. -->
{#key form}
	<form method="POST" action="?/save" class="settings">
		<fieldset>
			<legend>{m.new_listing_basics()}</legend>
			<label>
				{m.new_listing_url()}
				<input
					type="url"
					name="url"
					value={value('url')}
					maxlength="2000"
					placeholder="https://"
					aria-invalid={errors.url}
				/>
				<span class="muted small">{m.new_listing_url_hint()}</span>
			</label>
			<label>
				{m.new_listing_address()}
				<input
					name="address"
					value={value('address')}
					maxlength="300"
					aria-invalid={errors.address}
				/>
				<span class="muted small">{m.new_listing_address_hint()}</span>
			</label>
			<label>
				{m.new_listing_area()}
				<input name="area" value={value('area')} maxlength="200" placeholder="Simrishamn" />
			</label>
			<label>
				{m.new_listing_heading()}
				<input name="title" value={value('title')} maxlength="300" />
				<span class="muted small">{m.new_listing_heading_hint()}</span>
			</label>
			<div class="row">
				<label>
					{m.listing_field_type()}
					<select name="type" value={value('type', 'apartment')} aria-invalid={errors.type}>
						{#each Object.entries(typeLabel) as [key, label] (key)}
							<option value={key}>{label()}</option>
						{/each}
					</select>
				</label>
				<label>
					{m.listing_field_contract()}
					<select
						name="contract_type"
						value={value('contract_type', 'unknown')}
						aria-invalid={errors.contract_type}
					>
						{#each Object.entries(contractLabel) as [key, label] (key)}
							<option value={key}>{label()}</option>
						{/each}
					</select>
				</label>
			</div>
		</fieldset>

		<fieldset>
			<legend>{m.new_listing_size_and_rent()}</legend>
			<div class="row">
				<label>
					{m.new_listing_rent()}
					<input
						inputmode="numeric"
						name="rent_sek"
						value={value('rent_sek')}
						aria-invalid={errors.rent_sek}
					/>
				</label>
				<label>
					{m.new_listing_utilities()}
					<input
						inputmode="numeric"
						name="utilities_sek"
						value={value('utilities_sek')}
						aria-invalid={errors.utilities_sek}
					/>
				</label>
			</div>
			<div class="row">
				<label>
					{m.listing_field_rooms()}
					<input
						inputmode="decimal"
						name="rooms"
						value={value('rooms')}
						aria-invalid={errors.rooms}
					/>
				</label>
				<label>
					{m.new_listing_size()}
					<input
						inputmode="decimal"
						name="size_m2"
						value={value('size_m2')}
						aria-invalid={errors.size_m2}
					/>
				</label>
			</div>
		</fieldset>

		<fieldset>
			<legend>{m.new_listing_details()}</legend>
			<div class="row">
				{#each [['balcony', m.listing_field_balcony()], ['garden', m.listing_field_garden()], ['furnished', m.listing_field_furnished()]] as [name, label] (name)}
					<label>
						{label}
						<select {name} value={value(name)}>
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
						value={value('build_year')}
						aria-invalid={errors.build_year}
					/>
				</label>
				<label>
					{m.listing_field_renovation_year()}
					<input
						inputmode="numeric"
						name="renovation_year"
						value={value('renovation_year')}
						aria-invalid={errors.renovation_year}
					/>
				</label>
			</div>
			<div class="row">
				<label>
					{m.listing_field_available_from()}
					<input
						type="date"
						name="available_from"
						value={value('available_from')}
						aria-invalid={errors.available_from}
					/>
				</label>
				<label>
					{m.new_listing_available_to()}
					<input
						type="date"
						name="available_to"
						value={value('available_to')}
						aria-invalid={errors.available_to}
					/>
				</label>
				<label>
					{m.listing_field_closes_at()}
					<input
						type="date"
						name="closes_at"
						value={value('closes_at')}
						aria-invalid={errors.closes_at}
					/>
				</label>
			</div>
			<label>
				{m.listing_description_title()}
				<textarea
					name="description"
					rows="8"
					maxlength="20000"
					value={value('description')}
					aria-invalid={errors.description}></textarea>
			</label>
		</fieldset>

		{#if duplicate}<input type="hidden" name="confirm_duplicate" value={duplicate.url} />{/if}
		<button type="submit">
			{duplicate ? m.new_listing_save_anyway() : m.new_listing_save()}
		</button>
	</form>
{/key}

<style>
	@media (pointer: coarse) and (hover: none) {
		.bookmarklet {
			display: none;
		}
	}
</style>
