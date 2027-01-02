<script lang="ts">
	import { untrack } from 'svelte';
	import { on } from 'svelte/events';
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import { Autosave } from '#lib/autosave/autosave.svelte.ts';
	import { saveOnLeaving } from '#lib/autosave/leaving.ts';
	import SaveState from '#lib/autosave/SaveState.svelte';
	import InviteAnswer from '#lib/helpers/InviteAnswer.svelte';
	import {
		changedSettings,
		parseInviteSettings,
		KEEP_CHOICES,
		SHOW_CHOICES,
		showLabel,
		showSays,
		showsToday
	} from '#lib/invite.ts';
	import { addDays } from '#lib/move-plan.ts';
	import { listingName } from '#lib/listings/labels.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import type { InviteShowFrom } from '#lib/supabase/database.types.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const locale = $derived(getLocale());

	const save = new Autosave({ slip: true });
	// Every choice is one the server takes.
	saveOnLeaving(save, () => false);
	// Read once: a save that is answered must not undo what is chosen since.
	let draft = $state(untrack(() => ({ ...data.settings })));
	/** What the other member has changed since shows here too, except what is being changed. */
	let saved = untrack(() => data.settings);
	$effect(() => {
		const now = data.settings;
		untrack(() => {
			draft = changedSettings({ ...draft }, saved, now);
			saved = now;
		});
	});
	const timesSay = $derived(showSays(draft.show_times, 'times', data.parts, data.today, locale));
	const addressesSay = $derived(
		showSays(draft.show_addresses, 'addresses', data.parts, data.today, locale)
	);
	/**
	 * A shorter time is for everyone, and can have passed already. Asked before the form
	 * hears of the change and saves it, so the listener is the field's own.
	 */
	const keepFor = (field: HTMLSelectElement) =>
		on(field, 'change', (event) => {
			const days = Number(field.value);
			const gone = addDays(data.lastDay, days) < data.today;
			if (!gone || days >= draft.keep_days || confirm(m.invite_set_keep_confirm())) {
				draft.keep_days = parseInviteSettings(new FormData(field.form!)).keep_days;
				return;
			}
			event.stopPropagation();
			field.value = String(draft.keep_days);
		});
	const capital = (text: string) => text.replace(/^./, (c) => c.toUpperCase());
	/** Friends' phones can hold it from now on. */
	const showing = (choice: InviteShowFrom) =>
		showsToday(choice, 'addresses', data.parts, data.today);
	const wasShowing = untrack(() => showing(data.settings.show_addresses));
	/** The preview: as it is today, or once everything has appeared. */
	let when = $state<'now' | 'later'>('now');
	const seen = $derived(when === 'now' ? data.now : data.later);
	/** Someone made up, who comes to all of it. */
	const coming = $derived(
		when === 'later' && data.later
			? {
					name: 'Kim',
					note: null,
					declined: false,
					named: data.later.names,
					keep_days: data.later.keep_days,
					parts: data.later.parts.map((part) => ({ ...part, was: null, stay: null }))
				}
			: null
	);
</script>

<svelte:head>
	<title>{m.invite_settings_title()} · {listingName(data.listing)} · {m.app_name()}</title>
</svelte:head>

<p class="back">
	<a class="tap" href={resolve('/(app)/listings/[id]/move/helpers', { id: data.listing.id })}>
		← {m.helpers_title()}
	</a>
</p>
<h1>{m.invite_settings_title()}</h1>
<p class="muted">
	{m.invite_settings_lede()}
	{#if !data.open}{data.beenOpen
			? m.invite_settings_closed_again()
			: m.invite_settings_closed()}{/if}
</p>

<div class="columns">
	<form class="card" method="POST" use:enhance={save.submit} {@attach save.form}>
		{#each Object.entries(data.settings) as [name, value] (name)}
			<input
				type="hidden"
				name="was_{name}"
				value={value === true ? 'yes' : value === false ? 'no' : value}
			/>
		{/each}
		<div class="field">
			<label for="show-times">{m.invite_set_times()}</label>
			<select
				id="show-times"
				name="show_times"
				bind:value={draft.show_times}
				aria-describedby="times-from"
			>
				{#each SHOW_CHOICES as choice (choice)}
					<option value={choice}>{showLabel(choice)}</option>
				{/each}
			</select>
			{#if draft.show_times === 'never'}
				<p class="muted small" id="times-from">{m.invite_set_times_never()}</p>
			{:else if timesSay}
				<p id="times-from">{capital(timesSay)}</p>
			{/if}
		</div>
		<div class="field">
			<label for="show-addresses">{m.invite_set_addresses()}</label>
			<select
				id="show-addresses"
				name="show_addresses"
				bind:value={draft.show_addresses}
				aria-describedby="addresses-from addresses-hint"
			>
				{#each SHOW_CHOICES as choice (choice)}
					<option value={choice}>{showLabel(choice)}</option>
				{/each}
			</select>
			{#if data.parts.length > 0 && !data.hasStreet}
				<p id="addresses-from">
					{m.invite_set_addresses_none()}
					<a
						class="tap"
						href={resolve('/(app)/listings/[id]/move/helpers', { id: data.listing.id })}
					>
						{m.invite_set_addresses_write()}
					</a>
				</p>
			{:else if addressesSay}
				<p id="addresses-from">{capital(addressesSay)}</p>
			{/if}
			{#if draft.show_addresses === 'never' || wasShowing || showing(draft.show_addresses)}
				<p class="muted small" id="addresses-hint">
					{#if draft.show_addresses === 'never'}{m.invite_set_addresses_never()}{/if}
					{#if wasShowing || showing(draft.show_addresses)}{m.invite_set_addresses_copy()}{/if}
				</p>
			{/if}
		</div>
		{#if draft.show_addresses === 'never'}
			<input type="hidden" name="addresses_to" value={draft.addresses_to} />
		{:else}
			<fieldset aria-describedby="to-hint">
				<legend>{m.invite_set_to()}</legend>
				<label class="choice">
					<input type="radio" name="addresses_to" value="coming" bind:group={draft.addresses_to} />
					{m.invite_set_to_coming()}
				</label>
				<label class="choice">
					<input
						type="radio"
						name="addresses_to"
						value="everyone"
						bind:group={draft.addresses_to}
					/>
					{m.invite_set_to_everyone()}
				</label>
				<p class="muted small" id="to-hint">
					{draft.addresses_to === 'coming'
						? m.invite_set_to_coming_hint()
						: m.invite_set_to_everyone_hint()}
				</p>
			</fieldset>
		{/if}
		<fieldset aria-describedby={draft.show_names ? 'names-hint' : undefined}>
			<legend>{m.invite_set_names()}</legend>
			<label class="choice">
				<input
					type="radio"
					name="show_names"
					value="no"
					checked={!draft.show_names}
					onchange={() => (draft.show_names = false)}
				/>
				{m.invite_names_no()}
			</label>
			<label class="choice">
				<input
					type="radio"
					name="show_names"
					value="yes"
					checked={draft.show_names}
					onchange={() => (draft.show_names = true)}
				/>
				{m.invite_names_yes()}
			</label>
			{#if draft.show_names}<p class="muted small" id="names-hint">
					{m.invite_set_names_hint()}
				</p>{/if}
		</fieldset>
		<fieldset id="photos" aria-describedby="photos-hint">
			<legend>{m.invite_set_photos()}</legend>
			{#each [true, false] as on (on)}
				<label class="choice">
					<input
						type="radio"
						name="photos"
						value={on ? 'yes' : 'no'}
						checked={draft.photos === on}
						onchange={() => (draft.photos = on)}
					/>
					{on ? m.invite_photos_yes() : m.invite_photos_no()}
				</label>
			{/each}
			<p class="muted small" id="photos-hint">
				{draft.photos ? m.invite_set_photos_hint() : m.invite_set_photos_off()}
			</p>
		</fieldset>
		<div class="field">
			<label for="keep-days">{m.invite_set_keep()}</label>
			<select
				id="keep-days"
				name="keep_days"
				value={draft.keep_days}
				{@attach keepFor}
				aria-describedby="keep-hint"
			>
				{#each KEEP_CHOICES as choice (choice)}
					<option value={choice}>{m.invite_set_keep_days({ days: choice })}</option>
				{/each}
			</select>
			<p class="muted small" id="keep-hint">{m.invite_set_keep_hint()}</p>
		</div>
		{#if form?.failed && save.status === 'idle'}
			<p class="error" role="alert">{m.error_generic()}</p>
		{/if}
		<SaveState {save} />
		<noscript><button type="submit">{m.settings_save()}</button></noscript>
	</form>

	<section class="card" aria-labelledby="look-title">
		<h2 id="look-title">{m.invite_look_title()}</h2>
		{#if data.parts.length > 0 && seen}
			<fieldset>
				<legend class="visually-hidden">{m.invite_look_title()}</legend>
				<label class="choice">
					<input type="radio" name="when" value="now" bind:group={when} />
					{m.invite_look_now()}
				</label>
				<label class="choice">
					<input type="radio" name="when" value="later" bind:group={when} />
					{m.invite_look_later()}
				</label>
			</fieldset>
			<div class="preview">
				{#if !coming}<p class="preview-name">{m.invite_page_title()}</p>{/if}
				<InviteAnswer
					mine={coming}
					parts={seen.parts}
					heavy={seen.heavy}
					names={seen.names}
					keepDays={seen.keep_days}
					{locale}
					today={data.today}
					own
				/>
			</div>
			{#if draft.photos}<p class="muted small">{m.invite_look_photos()}</p>{/if}
		{:else}
			<p>{m.invite_look_none()}</p>
		{/if}
	</section>
</div>

<style>
	@media (min-width: 60rem) {
		.columns {
			display: grid;
			grid-template-columns: minmax(0, 5fr) minmax(0, 6fr);
			align-items: start;
			gap: 0 1.5rem;
		}
	}

	/* What is chosen stays beside the long picture of it. */
	@media (min-width: 60rem) and (min-height: 52rem) {
		form.card {
			position: sticky;
			top: 1rem;
		}
	}

	.card {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 1.25rem;
	}

	.card > :global(*) {
		margin: 0;
	}

	fieldset {
		gap: 0;
		min-width: 0;
		padding: 0;
		border: none;
	}

	legend {
		padding: 0;
		font-weight: 700;
	}

	fieldset p,
	.field p {
		margin: 0.5rem 0 0;
	}

	.choice {
		margin: 0;
		display: flex;
		align-items: center;
		gap: 0.75rem;
		min-height: 2.75rem;
		font-weight: 400;
	}

	select {
		min-height: 2.75rem;
	}

	.preview {
		max-width: 26rem;
		padding: 1rem;
		border: 1px dashed var(--color-keyline);
		border-radius: var(--radius);
	}

	.preview-name {
		margin-top: 0;
		font-weight: 700;
	}
</style>
