<script lang="ts">
	// What a friend comes to, in their own calendar (spec 7.19, issue #420).
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { detectPlatform } from '#lib/device.ts';
	import { googleCalendarUrl } from '#lib/ics.ts';
	import { partName, type AnsweredPart } from '#lib/invite.ts';
	import { partEvent } from '#lib/invite-calendar.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { Language } from '#lib/supabase/database.types.ts';

	let {
		parts,
		waiting,
		locale
	}: {
		parts: readonly AnsweredPart[];
		/** Left out: their new day is not answered yet. */
		waiting: readonly AnsweredPart[];
		locale: Language;
	} = $props();
	const options = $derived({ locale });
	const token = $derived(page.params.token ?? '');
	const where = $derived({
		url: new URL(resolve('/helpers/[token]', { token }), page.url.origin).href,
		host: page.url.hostname
	});
	/** In WhatsApp's or Facebook's own browser a calendar file may do nothing. */
	let inside = $state(false);
	/** Google's calendar is the usual one there, so it comes first. */
	let android = $state(false);
	onMount(() => {
		const { os, browser } = detectPlatform(navigator.userAgent, navigator.maxTouchPoints);
		inside = browser === 'inapp';
		android = os === 'android';
	});
</script>

{#snippet google()}
	{#each parts as part (part.id)}
		<!-- eslint-disable svelte/no-navigation-without-resolve -- Google Calendar -->
		<a
			class="way"
			href={googleCalendarUrl(partEvent(part, where, locale))}
			target="_blank"
			rel="noreferrer"
		>
			{parts.length > 1
				? m.invite_calendar_google_part({ part: partName(part, locale) }, options)
				: m.invite_calendar_google({}, options)}
		</a>
		<!-- eslint-enable svelte/no-navigation-without-resolve -->
	{/each}
{/snippet}

<details class="calendar">
	<summary>{m.invite_calendar_add({}, options)}</summary>
	<div>
		{#if android}{@render google()}{/if}
		<a class="way" href={resolve('/helpers/[token]/calendar', { token })} data-sveltekit-reload>
			{m.invite_calendar_file({}, options)}
		</a>
		{#if inside}<p class="small">{m.invite_calendar_inside({}, options)}</p>{/if}
		{#if !android}{@render google()}{/if}
		{#each waiting as part (part.id)}
			<p class="small">{m.invite_calendar_waiting({ part: partName(part, locale) }, options)}</p>
		{/each}
		<p class="muted small">{m.invite_calendar_hint({}, options)}</p>
	</div>
</details>

<style>
	.calendar {
		width: 100%;
	}

	summary {
		min-height: 2.75rem;
		padding-block: 0.6rem;
		font-weight: 700;
	}

	div {
		display: grid;
		justify-items: start;
		gap: 0 0.5rem;
	}

	/* Links, not buttons: three frames would outdo the answer itself. */
	.way {
		display: inline-flex;
		align-items: center;
		min-height: 2.75rem;
		padding-block: 0.4rem;
	}

	p {
		margin: 0.5rem 0 0;
	}
</style>
