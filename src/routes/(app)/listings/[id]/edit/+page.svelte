<script lang="ts">
	import { tick, untrack } from 'svelte';
	import { applyAction, enhance } from '$app/forms';
	import { afterNavigate, beforeNavigate, goto, invalidate } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { m } from '#lib/paraglide/messages.js';
	import {
		endsBeforeStart,
		LISTING_FORM_ORDER,
		type ListingFormErrors,
		type ListingFormField
	} from '#lib/listings/form.ts';
	import { listingFieldLabel } from '#lib/listings/form-errors.ts';
	import { listingName } from '#lib/listings/labels.ts';
	import ListingFields from '#lib/listings/ListingFields.svelte';
	import { missingKeyFields } from '#lib/listings/paste.ts';
	import { StandingPosition } from '#lib/listings/position.svelte.ts';
	import StandingHere from '#lib/listings/StandingHere.svelte';
	import { openedFrom } from '#lib/nav/opened-from.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	let listingUrl = $derived(resolve('/(app)/listings/[id]', { id: data.listing.id }));
	let values = $derived<Record<string, string>>(form?.values ?? data.values);

	const value = (name: string, fallback = '') => values[name] ?? fallback;

	const position = new StandingPosition();
	const savedPosition = untrack(() => data.position);
	if (savedPosition) position.restore({ ...savedPosition, accuracy: null });

	let entry = $state<HTMLFormElement>();
	/** The fields as they stand, once something has been changed. */
	let live = $state.raw<Record<string, string> | null>(null);
	let current = $derived(live ?? values);
	let missing = $derived(missingKeyFields(current));

	function snapshot(): Record<string, string> {
		const fields: Record<string, string> = {};
		for (const [name, value] of new FormData(entry)) {
			if (typeof value === 'string') fields[name] = value;
		}
		return fields;
	}

	let errors = $derived<ListingFormErrors>((form && 'errors' in form && form.errors) || {});
	/** A year typed one figure at a time is a valid date on the way: 0002, 0020. */
	const fullDate = (value: string | undefined) => (value ?? '') >= '1000';
	// The dates are checked against each other as they stand now.
	let shownErrors = $derived.by((): ListingFormErrors => {
		const shown = { ...errors };
		if (shown.available_to?.reason === 'before_start') delete shown.available_to;
		if (
			fullDate(current.available_from) &&
			fullDate(current.available_to) &&
			endsBeforeStart(current.available_from, current.available_to)
		) {
			shown.available_to ??= { reason: 'before_start' };
		}
		return shown;
	});
	let toFix = $derived(LISTING_FORM_ORDER.filter((field) => errors[field] && shownErrors[field]));

	let moreOpen = $state(true);
	let busy = $state(false);
	let trouble = $state<string | null>(null);
	let saved = false;

	async function goToField(field: string) {
		moreOpen = true;
		await tick();
		document.getElementById(`f-${field}`)?.focus();
	}

	// "saknas" on the home's page leads to the field that is missing.
	afterNavigate(({ to }) => {
		const field = to?.url.hash.replace(/^#f-/, '');
		if (field && LISTING_FORM_ORDER.includes(field as ListingFormField)) void goToField(field);
	});

	function changed(): boolean {
		const placeMoved =
			position.here?.lat !== savedPosition?.lat || position.here?.lng !== savedPosition?.lng;
		if (placeMoved || !entry) return placeMoved;
		const now = snapshot();
		return Object.entries(data.values).some(
			// A form sends line breaks its own way.
			([name, value]) => (now[name] ?? '').replace(/\r\n/g, '\n') !== value.replace(/\r\n/g, '\n')
		);
	}

	beforeNavigate((navigation) => {
		if (saved || !changed()) return;
		// Closing the tab or a full page load: the browser asks on its own.
		if (navigation.type === 'leave' || !confirm(m.settings_leave_confirm())) navigation.cancel();
	});

	/** Back to the home as a step back, so that Back does not lead to this form again. */
	async function leave() {
		saved = true;
		// Drops the home as it was before the save, if SvelteKit fetched it ahead at
		// a touch on the way back; nothing on this page depends on the name.
		await invalidate('flyttapp:corrected');
		const from = openedFrom();
		const behind = from !== null && from.path.split('?')[0] === listingUrl;
		// An entry from an earlier visit in the tab can count more steps than there are.
		if (behind && from.steps > 0 && from.steps < history.length) history.go(-from.steps);
		else void goto(listingUrl, { replaceState: true });
	}
</script>

<svelte:head>
	<title>{m.listing_edit_title()} · {m.app_name()}</title>
</svelte:head>

<p class="back">
	<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved above -->
	<a class="tap" href={listingUrl}>← {listingName(data.listing)}</a>
</p>
<h1>{m.listing_edit_title()}</h1>
<p class="muted intro"><strong>{listingName(data.listing)}</strong>. {m.listing_edit_intro()}</p>

{#if toFix.length > 0}
	<div class="warning to-fix" role="alert">
		<p>{m.new_listing_errors()}</p>
		<ul>
			{#each toFix as field (field)}
				<li>
					<a
						href="#f-{field}"
						onclick={(event) => {
							event.preventDefault();
							void goToField(field);
						}}
					>
						{listingFieldLabel(field)}
					</a>
				</li>
			{/each}
		</ul>
	</div>
{/if}

<form
	method="POST"
	class="settings"
	novalidate
	bind:this={entry}
	oninput={() => (live = snapshot())}
	use:enhance={({ cancel }) => {
		if (busy) return cancel();
		busy = true;
		trouble = null;
		return async ({ result }) => {
			busy = false;
			if (result.type === 'error') {
				// No reception: applying it would replace the page, and what was typed.
				trouble = m.new_listing_not_sent();
				return;
			}
			if (result.type === 'redirect' && result.location === listingUrl) return leave();
			await applyAction(result);
			if (result.type !== 'failure') return;
			await tick();
			live = snapshot();
			if (result.data?.saveFailed) trouble = m.error_generic();
			else if (toFix[0]) void goToField(toFix[0]);
		};
	}}
>
	<ListingFields {value} {errors} {shownErrors} {missing} {position} bind:moreOpen>
		{#snippet place()}<StandingHere {position} />{/snippet}
	</ListingFields>

	<div class="entry-save">
		{#if trouble}<p class="warning" role="alert">{trouble}</p>{/if}
		<button type="submit" aria-disabled={busy || undefined}>
			{busy ? m.new_listing_saving() : m.listing_edit_save()}
		</button>
	</div>
</form>

<style>
	.intro {
		overflow-wrap: anywhere;
	}

	.to-fix {
		margin-bottom: 1rem;
	}

	.to-fix p {
		margin: 0;
	}

	.to-fix ul {
		display: flex;
		flex-wrap: wrap;
		gap: 0 1.1rem;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.to-fix a {
		display: inline-flex;
		align-items: center;
		min-width: 2.75rem;
		min-height: 2.75rem;
	}

	/* Within reach, however far down the field is. */
	.entry-save {
		position: sticky;
		/* On a phone it rests on the tabs. */
		bottom: var(--tab-bar-height);
		z-index: 1;
		padding-block: 0.6rem calc(0.6rem + var(--bottom-inset));
		background: var(--color-bg);
		border-top: 1px solid var(--color-border);
	}

	.entry-save .warning {
		margin-top: 0;
	}

	button[aria-disabled='true'] {
		border-style: dashed;
		cursor: default;
	}
</style>
