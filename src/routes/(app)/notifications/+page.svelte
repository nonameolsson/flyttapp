<script lang="ts">
	import { resolve } from '$app/paths';
	import { invalidate } from '$app/navigation';
	import { untrack } from 'svelte';
	import { formatDay, formatTime } from '#lib/listings/labels.ts';
	import { markNotificationsRead } from '#lib/notifications/read.ts';
	import { unread } from '#lib/notifications/unread.svelte.ts';
	import {
		NOTIFICATION_LIST_DEPENDENCY,
		NOTIFICATION_PAGE_SIZE,
		groupByDay,
		safeNotificationPath
	} from '#lib/notifications.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const days = $derived(groupByDay(data.notifications, data.timeZone));

	// What is shown has been seen: mark it read, so the count clears, also for
	// one that arrives while the list is open. The "new" stamps stay until
	// more comes in, so it is clear what is new. Marking reloads the count, not the list: ask once each.
	let marked = '';
	$effect(() => {
		const newest = data.notifications[0]?.created_at;
		if (!newest || newest === marked || !data.notifications.some((item) => !item.read_at)) return;
		marked = newest;
		void markNotificationsRead({ upTo: newest });
	});

	// The count rose on the way back to the app: fetch what came in.
	let counted = untrack(() => unread.count);
	$effect(() => {
		const count = unread.count;
		if (count > counted) void invalidate(NOTIFICATION_LIST_DEPENDENCY);
		counted = count;
	});
</script>

<svelte:head><title>{m.notifications_title()} · {m.app_name()}</title></svelte:head>

<div class="notices-head">
	<h1>{m.notifications_title()}</h1>
	{#if data.notifications.length > 0}
		<a class="notices-settings" href={resolve('/(app)/settings')}>
			{m.notifications_settings_link()}
		</a>
	{/if}
</div>

{#if data.notifications.length === 0}
	<section class="card notices-empty">
		<h2>{m.notifications_empty_title()}</h2>
		<p>{m.notifications_empty_body()}</p>
		<p><a href={resolve('/(app)/settings')}>{m.notifications_settings_link()}</a></p>
	</section>
{:else}
	<p class="notices-intro">{m.notifications_intro()}</p>

	{#each days as day (day.day)}
		<section class="notice-day" aria-labelledby="day-{day.day}">
			<h2 id="day-{day.day}">{formatDay(day.items[0].created_at, data.timeZone)}</h2>
			<ul class="notices">
				{#each day.items as item (item.id)}
					<li class="notice" data-unread={item.read_at ? undefined : ''}>
						<time class="notice-time" datetime={item.created_at}>
							{formatTime(item.created_at, data.timeZone)}
						</time>
						<div class="notice-main">
							<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- a stored in-app path -->
							<a class="notice-title" href={safeNotificationPath(item.url)}>{item.title}</a>
							{#if !item.read_at}
								<span class="stamp new">{m.notifications_unread()}</span>
							{/if}
							{#if item.body}<p class="notice-text">{item.body}</p>{/if}
						</div>
					</li>
				{/each}
			</ul>
		</section>
	{/each}

	{#if data.notifications.length >= NOTIFICATION_PAGE_SIZE}
		<p class="notices-more">{m.notifications_older({ count: NOTIFICATION_PAGE_SIZE })}</p>
	{/if}
{/if}

<style>
	.notices-head {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		column-gap: 1rem;
	}

	.notices-settings {
		display: inline-flex;
		align-items: center;
		min-height: 2.75rem;
	}

	.notices-intro,
	.notices-more {
		color: var(--color-muted);
		margin: 0 0 1rem;
	}

	.notices-empty p {
		margin: 0.5rem 0 0;
	}

	/* Each day is headed like a tab, over a dashed perforation. */
	.notice-day {
		margin-bottom: 1.25rem;
	}

	.notice-day h2 {
		font-size: 0.8rem;
		letter-spacing: 0.12em;
		color: var(--color-muted);
		margin: 0 0 0.5rem;
		padding-bottom: 0.35rem;
		border-bottom: 2px dashed var(--color-border);
	}

	.notices {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		gap: 0.5rem;
	}

	/* A notice is a slip of stock: the time typed in carbon, then what it
	   was. The whole slip is the tap target. */
	.notice {
		position: relative;
		display: grid;
		grid-template-columns: 3.5rem 1fr;
		gap: 0.75rem;
		padding: 0.75rem 0.85rem;
		background: var(--color-surface);
		border: 1px solid var(--color-border);
		border-radius: var(--radius);
	}

	/* Unread: the full keyline, like a key tag still to be looked at. */
	.notice[data-unread] {
		border-color: var(--color-keyline);
	}

	.notice:has(.notice-title:focus-visible) {
		outline: 3px solid var(--color-accent);
		outline-offset: -3px;
	}

	.notice-time {
		font-family: var(--font-carbon);
		font-weight: 700;
		color: var(--color-carbon);
		padding-top: 0.1rem;
		border-right: 2px dashed var(--color-border);
	}

	.notice-main {
		min-width: 0;
		display: grid;
		grid-template-columns: 1fr auto;
		column-gap: 0.75rem;
		align-items: start;
	}

	.notice-main .stamp {
		margin-top: -0.1rem;
	}

	.notice-title {
		display: block;
		font-family: var(--font-label);
		font-weight: 700;
		font-size: 1.05rem;
		letter-spacing: 0.03em;
		text-transform: uppercase;
		line-height: 1.25;
		color: var(--color-text);
		text-decoration: none;
		overflow-wrap: anywhere;
	}

	.notice-title:focus-visible {
		outline: none;
	}

	.notice-title::after {
		content: '';
		position: absolute;
		inset: 0;
	}

	@media (hover: hover) {
		.notice:hover .notice-title {
			text-decoration: underline;
			text-underline-offset: 0.18em;
		}
	}

	.notice-text {
		grid-column: 1 / -1;
		margin: 0.25rem 0 0;
		color: var(--color-muted);
		font-size: 0.9rem;
		overflow-wrap: anywhere;
	}
</style>
