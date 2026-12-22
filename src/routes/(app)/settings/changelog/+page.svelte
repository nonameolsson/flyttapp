<script lang="ts">
	import { onMount, tick, untrack } from 'svelte';
	import { afterNavigate } from '$app/navigation';
	import { byDay, type ChangeKind, type ChangelogEntry } from '#lib/changelog/entries.ts';
	import { changePage } from '#lib/changelog/pages.ts';
	import { whatsNew } from '#lib/changelog/seen.svelte.ts';
	import { SHIPPED, SHIPPED_ANCHORS } from '#lib/changelog/shipped.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	// What the app gained, from CHANGELOG.md (spec 7.16): what is unread first
	// and in full, then the rest by day, newest first, folded to its lead.
	const kindLabel: Record<ChangeKind, () => string> = {
		Added: () => m.changelog_kind_added(),
		Improved: () => m.changelog_kind_improved(),
		Fixed: () => m.changelog_kind_fixed()
	};

	/** A day as "20 december 2026": the dates are days, so no time zone moves them. */
	function formatDate(date: string): string {
		return new Intl.DateTimeFormat(getLocale(), {
			day: 'numeric',
			month: 'long',
			year: 'numeric',
			timeZone: 'UTC'
		}).format(new Date(`${date}T00:00:00Z`));
	}

	// Opening the page marks everything seen, on all the member's devices; what
	// was new stays stamped while the app is open, so a visit elsewhere does not
	// lose it. From the account first, on the server too, so the stamps come with
	// the page rather than pushing it down; then with what this device knows.
	let fresh = $state<ReadonlySet<string>>(
		new Set(untrack(() => whatsNew.fresh(SHIPPED_ANCHORS, data.profile.changelog_seen)))
	);
	onMount(() => {
		fresh = new Set(whatsNew.open(SHIPPED_ANCHORS, data.profile.changelog_seen));
	});

	const unread = $derived(SHIPPED.filter((entry) => fresh.has(entry.anchor)));
	const days = $derived(byDay(SHIPPED.filter((entry) => !fresh.has(entry.anchor))));

	// A link to an entry unfolds it, and the day it lies in.
	afterNavigate(({ type }) => {
		if (type !== 'popstate' && location.hash) void tick().then(unfoldTarget);
	});

	function unfoldTarget() {
		const entry = document.getElementById(decodeURIComponent(location.hash.slice(1)));
		if (!entry?.matches('.changelog-entry')) return;
		for (const fold of [entry.closest('details'), entry.querySelector('details')]) {
			if (!fold) continue;
			// At once: while it grew, the entry would slide away from its place.
			fold.dataset.instant = '';
			fold.open = true;
		}
		entry.scrollIntoView();
	}
</script>

<svelte:head>
	<title>{m.changelog_title()} · {m.settings_title()} · {m.app_name()}</title>
</svelte:head>

<!-- Entries are in Swedish whatever the app's language (spec 7.16). -->
{#snippet more(entry: ChangelogEntry)}
	{#each entry.rest as paragraph, i (i)}
		<p lang="sv">{paragraph}</p>
	{/each}
	{#if entry.page}
		{@const page = changePage(entry.page)}
		<!-- Resolved in pages.ts. -->
		<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
		<p class="changelog-open"><a href={page.href}>{m.changelog_open({ page: page.name })}</a></p>
	{/if}
{/snippet}

{#snippet card(entry: ChangelogEntry, heading: 'h3' | 'h4', isUnread: boolean)}
	<li class="card changelog-entry" id={entry.anchor}>
		<p class="changelog-meta">
			<span class="badge">{kindLabel[entry.kind]()}</span>
			{#if isUnread}
				<!-- Read out with the name instead, where moving by headings finds it. -->
				<span class="stamp new" aria-hidden="true">{m.changelog_new()}</span>
			{/if}
		</p>
		<svelte:element this={heading} class="changelog-name">
			{#if isUnread}
				<span class="visually-hidden">{m.changelog_new()}:</span>
			{/if}
			<span lang="sv">{entry.name}</span>
		</svelte:element>
		<p class="changelog-lead" lang="sv">{entry.lead}</p>
		{#if isUnread}
			{@render more(entry)}
		{:else if entry.rest.length > 0 || entry.page}
			<details>
				<summary>
					<span>
						{m.changelog_more()}<span class="visually-hidden">
							: <span lang="sv">{entry.name}</span>
						</span>
					</span>
				</summary>
				{@render more(entry)}
			</details>
		{/if}
	</li>
{/snippet}

<h1>{m.changelog_title()}</h1>
<p class="changelog-intro">{m.changelog_intro()}</p>

{#if unread.length > 0}
	<section class="changelog-unread" aria-labelledby="changelog-unread">
		<h2 id="changelog-unread">
			{unread.length === 1
				? m.changelog_unread_one()
				: m.changelog_unread({ count: unread.length })}
		</h2>
		<ol class="changelog-entries">
			{#each unread as entry (entry.anchor)}
				{@render card(entry, 'h3', true)}
			{/each}
		</ol>
	</section>
{/if}

{#if days.length > 0}
	<section class="changelog-earlier" aria-labelledby="changelog-earlier">
		<h2 id="changelog-earlier" class:visually-hidden={unread.length === 0}>
			{m.changelog_earlier()}
		</h2>
		{#each days as day, i (day.date)}
			<details class="changelog-day" open={i === 0}>
				<summary>
					<h3><time datetime={day.date}>{formatDate(day.date)}</time></h3>
					<span class="changelog-count">
						{day.entries.length === 1
							? m.changelog_day_count_one()
							: m.changelog_day_count({ count: day.entries.length })}
					</span>
				</summary>
				<ol class="changelog-entries">
					{#each day.entries as entry (entry.anchor)}
						{@render card(entry, 'h4', false)}
					{/each}
				</ol>
			</details>
		{/each}
	</section>
{/if}

<style>
	.changelog-intro {
		color: var(--color-muted);
		max-width: 34rem;
	}

	/* Cards as wide as a line that is easy to read, with their padding. */
	.changelog-unread,
	.changelog-earlier {
		max-width: 36rem;
	}

	.changelog-unread h2,
	.changelog-earlier > h2 {
		font-size: 1.2rem;
		margin: 0 0 0.5rem;
	}

	/* A perforation between what is unread and the rest. */
	.changelog-unread + .changelog-earlier {
		margin-top: 1.5rem;
		padding-top: 1.25rem;
		border-top: 2px dashed var(--color-border);
	}

	.changelog-day > summary {
		min-height: 2.75rem;
		cursor: pointer;
	}

	/* Smaller and quieter than the names under it. */
	.changelog-day h3 {
		margin: 0;
		font-size: 0.95rem;
		font-family: var(--font-label);
		letter-spacing: 0.06em;
		text-transform: uppercase;
		color: var(--color-muted);
	}

	.changelog-count {
		margin-left: auto;
		font-family: var(--font-body);
		font-weight: 400;
		font-size: 0.875rem;
		letter-spacing: 0;
		text-transform: none;
		color: var(--color-muted);
	}

	.changelog-entries {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		/* A long word in large text breaks instead of widening the page. */
		grid-template-columns: minmax(0, 1fr);
		overflow-wrap: anywhere;
		gap: 0.75rem;
	}

	.changelog-day .changelog-entries {
		padding-bottom: 0.75rem;
	}

	.changelog-entry {
		margin: 0;
	}

	.changelog-entry:target {
		border-color: var(--color-keyline);
	}

	.changelog-entry p {
		margin: 0.5rem 0 0;
	}

	.changelog-entry .changelog-meta {
		display: flex;
		flex-wrap: wrap;
		gap: 0.4rem;
		align-items: center;
		margin: 0 0 0.5rem;
	}

	.changelog-name {
		margin: 0 0 0.35rem;
		/* The same under a day (h4) as among the unread (h3). */
		font-family: var(--font-label);
		font-size: 1.2rem;
		font-weight: 700;
		letter-spacing: 0.04em;
		text-transform: uppercase;
		text-wrap: balance;
	}

	.changelog-lead {
		font-weight: 600;
	}

	.changelog-entry summary {
		width: fit-content;
		min-height: 2.75rem;
		margin-bottom: -0.75rem;
		font-size: 0.9rem;
		cursor: pointer;
	}

	.changelog-entry details[open] > summary {
		margin-bottom: -0.5rem;
	}

	.changelog-open a {
		display: inline-flex;
		align-items: center;
		min-height: 2.75rem;
	}
</style>
