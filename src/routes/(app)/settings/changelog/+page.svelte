<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { byDay, newestSeen, unseen, type ChangeKind } from '#lib/changelog/entries.ts';
	import { whatsNew } from '#lib/changelog/seen.svelte.ts';
	import { SHIPPED, SHIPPED_ANCHORS } from '#lib/changelog/shipped.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	// What the app gained, from CHANGELOG.md, newest day first (spec 7.16).
	const days = byDay(SHIPPED);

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

	// Opening the page marks everything seen, on all the member's devices; what was new stays
	// stamped for this visit, so it is clear what came in.
	// From the account first, on the server too, so the stamps come with the page
	// rather than pushing it down once it runs; then with what this device knows.
	let fresh = $state<ReadonlySet<string>>(
		new Set(
			untrack(() =>
				unseen(SHIPPED_ANCHORS, newestSeen(SHIPPED_ANCHORS, [data.profile.changelog_seen]))
			)
		)
	);
	onMount(() => {
		fresh = new Set(whatsNew.open(SHIPPED_ANCHORS, data.profile.changelog_seen));
	});
</script>

<svelte:head>
	<title>{m.changelog_title()} · {m.settings_title()} · {m.app_name()}</title>
</svelte:head>

<h1>{m.changelog_title()}</h1>
<p class="changelog-intro">{m.changelog_intro()}</p>

{#each days as day (day.date)}
	<section class="changelog-day" aria-labelledby="day-{day.date}">
		<h2 id="day-{day.date}"><time datetime={day.date}>{formatDate(day.date)}</time></h2>
		<ol class="changelog-entries">
			{#each day.entries as entry (entry.anchor)}
				<li class="card changelog-entry" id={entry.anchor} data-kind={entry.kind}>
					<p class="changelog-meta">
						<span class="badge">{kindLabel[entry.kind]()}</span>
						{#if fresh.has(entry.anchor)}
							<!-- Read out with the name instead, where moving by headings finds it. -->
							<span class="stamp new" aria-hidden="true">{m.changelog_new()}</span>
						{/if}
					</p>
					<h3>
						{#if fresh.has(entry.anchor)}
							<span class="visually-hidden">{m.changelog_new()}:</span>
						{/if}
						<!-- Entries are in Swedish whatever the app's language (spec 7.16). -->
						<span lang="sv">{entry.name}</span>
					</h3>
					<p class="changelog-lead" lang="sv">{entry.lead}</p>
					{#each entry.rest as paragraph, i (i)}
						<p lang="sv">{paragraph}</p>
					{/each}
				</li>
			{/each}
		</ol>
	</section>
{/each}

<style>
	.changelog-intro {
		color: var(--color-muted);
		max-width: 40rem;
	}

	.changelog-day {
		margin-top: 1.75rem;
	}

	.changelog-day h2 {
		font-size: 1.2rem;
		margin-bottom: 0.5rem;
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

	.changelog-entry {
		margin: 0;
	}

	.changelog-entry:target {
		border-color: var(--color-keyline);
	}

	.changelog-meta {
		display: flex;
		flex-wrap: wrap;
		gap: 0.4rem;
		align-items: center;
	}

	.changelog-entry h3 {
		margin: 0 0 0.35rem;
		font-size: 1.2rem;
	}

	.changelog-entry p {
		max-width: 40rem;
		margin: 0.5rem 0 0;
	}

	.changelog-entry .changelog-meta {
		margin: 0 0 0.5rem;
	}

	.changelog-lead {
		font-weight: 600;
	}
</style>
