<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { PUBLIC_IOS_SHORTCUT_URL } from '$app/env/public';
	import { resolve } from '$app/paths';
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import { m } from '#lib/paraglide/messages.js';
	import { install } from '#lib/install/state.svelte.ts';
	import { contractLabel, typeLabel } from '#lib/listings/labels.ts';
	import {
		LISTING_FORM_ORDER,
		type ListingFormErrors,
		type ListingFormField
	} from '#lib/listings/form.ts';
	import { listingErrorText, listingFieldLabel } from '#lib/listings/form-errors.ts';
	import { bookmarkletHref, CURRENT_PREFIX } from '#lib/listings/paste.ts';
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
	// The values the page itself filled in from a paste or a share, as opposed
	// to what the member typed (a failed save shows those).
	let filledIn = $derived<Record<string, string>>(
		(form && 'parsed' in form && form.values) || (shared && data.shared?.values) || {}
	);
	let pasteForm = $state<HTMLFormElement>();
	let saveForm = $state<HTMLFormElement>();
	let saveButton = $state<HTMLButtonElement>();
	// Which form is on its way to the server. The buttons stay focusable while
	// busy (aria-disabled), so a keyboard or screen reader keeps its place.
	let busy = $state<'parse' | 'save' | null>(null);
	let errors = $derived<ListingFormErrors>((form && 'errors' in form && form.errors) || {});
	let invalidFields = $derived(LISTING_FORM_ORDER.filter((field) => errors[field]));

	// After a save that was not accepted, start at the first field to fix.
	$effect(() => {
		const first = invalidFields[0];
		if (first) document.getElementById(`f-${first}`)?.focus();
	});

	// What was shared is already filled in by simple rules; have the AI read it too.
	onMount(() => {
		if (shared && data.shared?.readWithAi) pasteForm?.requestSubmit();
	});

	// The iPhone help is shown only there; the server cannot tell, so after loading.
	let onIos = $state(false);
	onMount(() => (onIos = install.platform?.os === 'ios'));
	let shortcutAddress = $derived(`${page.url.origin}/listings/new?text=`);
	let addressCopied = $state(false);

	async function copyShortcutAddress() {
		try {
			await navigator.clipboard.writeText(shortcutAddress);
			addressCopied = true;
		} catch {
			// Not allowed to copy: the address is on the page to select by hand.
		}
	}

	/** The entry form's fields as they stand. */
	function formSnapshot(): Record<string, string> {
		const fields: Record<string, string> = {};
		if (!saveForm) return fields;
		for (const [name, value] of new FormData(saveForm)) {
			if (typeof value === 'string') fields[name] = value;
		}
		return fields;
	}

	/** Puts back what the member typed while the text was being read. */
	function restoreTyped(before: Record<string, string>, now: Record<string, string>) {
		const focused = document.activeElement;
		return async () => {
			await tick();
			for (const [name, value] of Object.entries(now)) {
				if (before[name] === value) continue;
				const field = saveForm?.elements.namedItem(name);
				if (
					field instanceof HTMLInputElement ||
					field instanceof HTMLTextAreaElement ||
					field instanceof HTMLSelectElement
				) {
					field.value = value;
				}
			}
			// The entry form is drawn again, so a field in it is found by its id;
			// anything else, such as the paste button, is still the same element.
			const target = focused?.id.startsWith('f-') ? document.getElementById(focused.id) : focused;
			if (target instanceof HTMLElement && target !== document.body) {
				target.focus({ preventScroll: true });
			}
		};
	}

	// Stops a reading that is under way when the member saves without waiting.
	let reading: AbortController | null = null;

	// One status line, on the page from the start, so a change in it is read out.
	let readStatus = $derived.by(() => {
		if (busy === 'parse') {
			return shared && data.shared?.readWithAi
				? m.new_listing_shared_reading()
				: m.new_listing_paste_busy();
		}
		if (form && 'parsed' in form) {
			if (form.by === 'ai') return m.new_listing_paste_done_ai();
			const done = m.new_listing_paste_done();
			return form.by === 'failed' ? `${m.new_listing_paste_ai_failed()} ${done}` : done;
		}
		return shared ? m.new_listing_shared_done() : '';
	});

	const value = (name: string, fallback = '') => values[name] ?? fallback;
</script>

{#snippet fieldError(field: ListingFormField)}
	{@const error = errors[field]}
	<!-- Read once, as the field's description, not again as part of its label. -->
	{#if error}<span class="field-error" id="e-{field}" aria-hidden="true">
			{listingErrorText(error)}
		</span>{/if}
{/snippet}

<svelte:head>
	<title>{m.new_listing_title()} · {m.app_name()}</title>
</svelte:head>

<p class="back"><a href={resolve('/(app)')}>← {m.listing_back()}</a></p>
<h1>{m.new_listing_title()}</h1>

<section class="card">
	<h2>{m.new_listing_paste_title()}</h2>
	<p class="muted">{m.new_listing_paste_intro()}</p>
	<form
		method="POST"
		action="?/parse"
		bind:this={pasteForm}
		use:enhance={({ formData, cancel, controller }) => {
			if (busy) return cancel();
			busy = 'parse';
			reading = controller;
			// Send what the member typed or changed, so the text fills only the
			// other fields. Values the page filled in itself (from an earlier
			// paste) are left out, so pasting another post replaces them.
			if (saveForm) {
				for (const [name, value] of new FormData(saveForm)) {
					if (typeof value !== 'string' || value === (filledIn[name] ?? '')) continue;
					formData.set(`${CURRENT_PREFIX}${name}`, value);
				}
			}
			const before = formSnapshot();
			return async ({ update }) => {
				const restore = restoreTyped(before, formSnapshot());
				await update({ reset: false });
				await restore();
				if (busy === 'parse') busy = null;
			};
		}}
	>
		{#if shared && data.shared?.url}
			<input type="hidden" name="shared_url" value={data.shared.url} />
		{/if}
		<label>
			{m.new_listing_paste_label()}
			<textarea
				name="pasted"
				rows="6"
				maxlength="20000"
				value={pastedText}
				aria-describedby={data.ai ? 'paste-ai-note' : undefined}></textarea>
		</label>
		{#if data.ai}<p class="muted small" id="paste-ai-note">{m.new_listing_paste_ai_note()}</p>{/if}
		<button type="submit" aria-disabled={busy !== null || undefined}>
			{busy === 'parse' ? m.new_listing_paste_busy() : m.new_listing_paste_button()}
		</button>
		{#if form && 'pasteEmpty' in form}<p class="error" role="alert">
				{m.new_listing_paste_empty()}
			</p>{/if}
		<p role="status" class="read-status" class:success={busy !== 'parse'}>{readStatus}</p>
	</form>
	<details>
		<summary>{m.new_listing_quick_title()}</summary>
		{#if onIos}
			<p>{m.new_listing_ios_intro()}</p>
			{#if PUBLIC_IOS_SHORTCUT_URL}
				<!-- An iCloud link, outside the app. -->
				<!-- eslint-disable svelte/no-navigation-without-resolve -->
				<p>
					<a class="button secondary" href={PUBLIC_IOS_SHORTCUT_URL} rel="external noreferrer">
						{m.new_listing_ios_get()}
					</a>
				</p>
				<!-- eslint-enable svelte/no-navigation-without-resolve -->
			{:else}
				<ol>
					<li>{m.new_listing_ios_step_new()}</li>
					<li>{m.new_listing_ios_step_input()}</li>
					<li>{m.new_listing_ios_step_encode()}</li>
					<li>
						{m.new_listing_ios_step_open()}
						<code class="shortcut-address">{shortcutAddress}</code>
						<button type="button" class="secondary" onclick={copyShortcutAddress}>
							{addressCopied ? m.new_listing_ios_copied() : m.new_listing_ios_copy()}
						</button>
					</li>
				</ol>
			{/if}
			<p>{m.new_listing_ios_use()}</p>
		{:else}
			<p>{m.new_listing_quick_phone()}</p>
		{/if}
		<!-- Only on a device with a mouse: a phone has no bookmarks bar to drag to. -->
		<div class="bookmarklet" class:hidden={onIos}>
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
{#if invalidFields.length > 0}
	<div class="error" role="alert">
		<p>{m.new_listing_errors()}</p>
		<ul>
			{#each invalidFields as field (field)}
				<li><a href="#f-{field}">{listingFieldLabel(field)}</a></li>
			{/each}
		</ul>
	</div>
{/if}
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
	<form
		method="POST"
		action="?/save"
		class="settings"
		bind:this={saveForm}
		use:enhance={({ cancel }) => {
			// A second tap while the first is on its way would save the home twice.
			if (busy === 'save') return cancel();
			// Saved while the text is still being read: what the form shows now counts.
			reading?.abort();
			busy = 'save';
			return async ({ update }) => {
				// On success the page moves to the new listing; on a refusal the
				// form shows why. Either way the fields keep what was typed.
				await update({ reset: false });
				busy = null;
				// Refused without a field to fix: stay at the button, drawn again.
				await tick();
				if (invalidFields.length === 0) saveButton?.focus({ preventScroll: true });
			};
		}}
	>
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
					id="f-url"
					aria-invalid={errors.url ? 'true' : undefined}
					aria-describedby={errors.url ? 'e-url' : undefined}
				/>
				<span class="muted small">{m.new_listing_url_hint()}</span>
				{@render fieldError('url')}
			</label>
			<label>
				{m.new_listing_address()}
				<input
					name="address"
					value={value('address')}
					maxlength="300"
					id="f-address"
					aria-invalid={errors.address ? 'true' : undefined}
					aria-describedby={errors.address ? 'e-address' : undefined}
				/>
				<span class="muted small">{m.new_listing_address_hint()}</span>
				{@render fieldError('address')}
			</label>
			<label>
				{m.new_listing_area()}
				<input
					name="area"
					value={value('area')}
					maxlength="200"
					placeholder="Simrishamn"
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
					value={value('title')}
					maxlength="300"
					id="f-title"
					aria-invalid={errors.title ? 'true' : undefined}
					aria-describedby={errors.title ? 'e-title' : undefined}
				/>
				<span class="muted small">{m.new_listing_heading_hint()}</span>
				{@render fieldError('title')}
			</label>
			<div class="row">
				<label>
					{m.listing_field_type()}
					<select
						name="type"
						value={value('type', 'apartment')}
						id="f-type"
						aria-invalid={errors.type ? 'true' : undefined}
						aria-describedby={errors.type ? 'e-type' : undefined}
					>
						{#each Object.entries(typeLabel) as [key, label] (key)}
							<option value={key}>{label()}</option>
						{/each}
					</select>
					{@render fieldError('type')}
				</label>
				<label>
					{m.listing_field_contract()}
					<select
						name="contract_type"
						value={value('contract_type', 'unknown')}
						id="f-contract_type"
						aria-invalid={errors.contract_type ? 'true' : undefined}
						aria-describedby={errors.contract_type ? 'e-contract_type' : undefined}
					>
						{#each Object.entries(contractLabel) as [key, label] (key)}
							<option value={key}>{label()}</option>
						{/each}
					</select>
					{@render fieldError('contract_type')}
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
						value={value('utilities_sek')}
						id="f-utilities_sek"
						aria-invalid={errors.utilities_sek ? 'true' : undefined}
						aria-describedby={errors.utilities_sek ? 'e-utilities_sek' : undefined}
					/>
					{@render fieldError('utilities_sek')}
				</label>
			</div>
			<div class="row">
				<label>
					{m.listing_field_rooms()}
					<input
						inputmode="decimal"
						name="rooms"
						value={value('rooms')}
						id="f-rooms"
						aria-invalid={errors.rooms ? 'true' : undefined}
						aria-describedby={errors.rooms ? 'e-rooms' : undefined}
					/>
					{@render fieldError('rooms')}
				</label>
				<label>
					{m.new_listing_size()}
					<input
						inputmode="decimal"
						name="size_m2"
						value={value('size_m2')}
						id="f-size_m2"
						aria-invalid={errors.size_m2 ? 'true' : undefined}
						aria-describedby={errors.size_m2 ? 'e-size_m2' : undefined}
					/>
					{@render fieldError('size_m2')}
				</label>
			</div>
		</fieldset>

		<fieldset>
			<legend>{m.new_listing_details()}</legend>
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
						value={value('build_year')}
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
						value={value('renovation_year')}
						id="f-renovation_year"
						aria-invalid={errors.renovation_year ? 'true' : undefined}
						aria-describedby={errors.renovation_year ? 'e-renovation_year' : undefined}
					/>
					{@render fieldError('renovation_year')}
				</label>
			</div>
			<div class="row">
				<label>
					{m.listing_field_available_from()}
					<input
						type="date"
						name="available_from"
						value={value('available_from')}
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
						value={value('available_to')}
						id="f-available_to"
						aria-invalid={errors.available_to ? 'true' : undefined}
						aria-describedby={errors.available_to ? 'e-available_to' : undefined}
					/>
					{@render fieldError('available_to')}
				</label>
				<label>
					{m.listing_field_closes_at()}
					<input
						type="date"
						name="closes_at"
						value={value('closes_at')}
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
					value={value('description')}
					id="f-description"
					aria-invalid={errors.description ? 'true' : undefined}
					aria-describedby={errors.description ? 'e-description' : undefined}></textarea>
				{@render fieldError('description')}
			</label>
		</fieldset>

		<input type="hidden" name="token" value={data.token} />
		{#if duplicate}<input type="hidden" name="confirm_duplicate" value={duplicate.url} />{/if}
		<button type="submit" bind:this={saveButton} aria-disabled={busy === 'save' || undefined}>
			{#if busy === 'save'}{m.new_listing_saving()}{:else if duplicate}{m.new_listing_save_anyway()}{:else}{m.new_listing_save()}{/if}
		</button>
	</form>
{/key}

<style>
	/* A full-height target for a thumb, without moving the page down. */
	.back {
		margin-block: -0.5rem 0;
	}

	.back a {
		display: inline-flex;
		align-items: center;
		min-height: 2.75rem;
	}

	summary {
		min-height: 2.75rem;
	}

	/* Fields shrink with the screen when the text is enlarged. */
	fieldset {
		grid-template-columns: minmax(0, 1fr);
		min-width: 0;
	}

	fieldset label {
		grid-template-columns: minmax(0, 1fr);
	}

	.read-status:empty {
		margin: 0;
	}

	button[aria-disabled='true'] {
		border-style: dashed;
		cursor: default;
	}

	.shortcut-address {
		display: block;
		margin: 0.4rem 0;
		overflow-wrap: anywhere;
		user-select: all;
	}

	.bookmarklet.hidden {
		display: none;
	}

	@media (pointer: coarse) and (hover: none) {
		.bookmarklet {
			display: none;
		}
	}
</style>
