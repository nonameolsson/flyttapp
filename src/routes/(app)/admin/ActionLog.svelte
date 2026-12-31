<script lang="ts">
	import {
		actionsByDay,
		adminActionHref,
		adminActionLabel,
		adminActionTarget
	} from '#lib/admin-log.ts';
	import { sourceText } from '#lib/listings/labels.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import type { AdminAction } from '#lib/supabase/database.types.ts';

	/**
	 * What admins did (issue #122), under a heading per day. A row whose
	 * target still exists opens the admin page where it is.
	 */
	let {
		actions,
		headings = 'h3'
	}: {
		actions: AdminAction[];
		/** The day headings' level, one below the heading above the list. */
		headings?: 'h2' | 'h3';
	} = $props();

	const locale = $derived(getLocale() === 'sv' ? 'sv-SE' : 'en-GB');
	const thisYear = new Date().getFullYear();
	/** From yyyy-mm-dd; the year is named only when it is not this one. */
	const formatDay = (day: string) =>
		new Date(`${day}T12:00:00Z`).toLocaleDateString(locale, {
			weekday: 'long',
			day: 'numeric',
			month: 'long',
			year: day.startsWith(`${thisYear}-`) ? undefined : 'numeric',
			timeZone: 'Europe/Stockholm'
		});
	const formatClock = (iso: string) =>
		new Date(iso).toLocaleTimeString(locale, {
			hour: '2-digit',
			minute: '2-digit',
			timeZone: 'Europe/Stockholm'
		});
</script>

{#snippet entry(row: AdminAction)}
	{@const target = adminActionTarget(row, sourceText)}
	<span class="what">
		<strong>{adminActionLabel(row)}</strong>
		{#if target}<span class="target">{target}</span>{/if}
	</span>
	<span class="who muted small">
		{row.admin_name ?? m.admin_log_unknown_admin()} ·
		<time class="figure" datetime={row.created_at}>{formatClock(row.created_at)}</time>
	</span>
{/snippet}

{#each actionsByDay(actions) as { day, actions: rows } (day)}
	<svelte:element this={headings} class="day">{formatDay(day)}</svelte:element>
	<ul class="log">
		{#each rows as row (row.id)}
			{@const href = adminActionHref(row)}
			<li>
				{#if href}
					<!-- adminActionHref() resolves the address. -->
					<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
					<a {href} class="entry">{@render entry(row)}</a>
				{:else}
					<div class="entry">{@render entry(row)}</div>
				{/if}
			</li>
		{/each}
	</ul>
{/each}

<style>
	.day {
		margin: 1rem 0 0.35rem;
		font-size: 0.95rem;
	}

	.day::first-letter {
		text-transform: uppercase;
	}

	.log {
		list-style: none;
		margin: 0;
		padding: 0;
		background: var(--color-surface);
		border: 1px solid var(--color-border);
		border-radius: var(--radius);
	}

	.log li {
		margin: 0;
	}

	.log li + li {
		border-top: 1px dashed var(--color-border);
	}

	/* The chevron's column is kept on rows without a link, so the times line up. */
	.entry {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 0.75rem;
		grid-template-areas: 'what chevron' 'who chevron';
		align-items: center;
		gap: 0.1rem 0.75rem;
		padding: 0.6rem 1rem;
		color: var(--color-text);
		text-decoration: none;
		transition: background-color 150ms ease-out;
	}

	a.entry::after {
		content: '';
		grid-area: chevron;
		width: 0.75rem;
		height: 0.5rem;
		background: var(--chevron) center / contain no-repeat;
		transform: rotate(-90deg);
	}

	@media (hover: hover) {
		a.entry:hover {
			background: color-mix(in srgb, var(--color-accent) 6%, transparent);
		}
	}

	a.entry:focus-visible {
		outline-offset: -3px;
	}

	.what {
		grid-area: what;
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 0 0.5rem;
	}

	.target {
		min-width: 0;
		overflow-wrap: anywhere;
	}

	.who {
		grid-area: who;
	}

	@media (min-width: 40rem) {
		.entry {
			grid-template-columns: minmax(0, 1fr) auto 0.75rem;
			grid-template-areas: 'what who chevron';
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.entry {
			transition: none;
		}
	}
</style>
