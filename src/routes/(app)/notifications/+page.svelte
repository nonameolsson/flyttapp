<script lang="ts">
	import { resolve } from '$app/paths';
	import { invalidate } from '$app/navigation';
	import { untrack } from 'svelte';
	import { formatDay, formatTime, statusLabel } from '#lib/listings/labels.ts';
	import {
		noticeView,
		splitSoon,
		type NoticeMark,
		type NoticeView
	} from '#lib/notifications/notice.ts';
	import { markNotificationsOpened, markNotificationsRead } from '#lib/notifications/read.ts';
	import { unread } from '#lib/notifications/unread.svelte.ts';
	import {
		NOTIFICATION_LIST_DEPENDENCY,
		NOTIFICATION_PAGE_SIZE,
		groupByDay,
		safeNotificationPath
	} from '#lib/notifications.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const split = $derived(
		splitSoon(data.notifications.map((item) => noticeView(item, getLocale(), data.timeZone)))
	);
	const days = $derived(
		groupByDay(
			split.rest.map((view) => ({ ...view, created_at: view.item.created_at })),
			data.timeZone
		)
	);

	function markLabel(mark: NoticeMark): string {
		if (mark === 'hidden') return m.notifications_mark_hidden();
		if (mark === 'removed') return m.notifications_mark_removed();
		return statusLabel[mark]();
	}

	/** Opening a home opens everything about it, which its page then says too. */
	function opened({ item }: NoticeView) {
		if (!item.opened_at) void markNotificationsOpened({ id: item.id });
	}

	// What is shown has been seen: mark it read, so the count clears, also for
	// one that arrives while the list is open. The "new" stamps stay
	// until each is opened. Marking reloads the count, not the list: ask once each.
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

{#snippet slip(view: NoticeView, soon: boolean)}
	{@const { item } = view}
	<li
		class="notice"
		data-kind={item.kind}
		data-new={view.isNew || undefined}
		data-over={view.over || undefined}
	>
		{#if view.score !== null}
			<p class="notice-score">
				<span aria-hidden="true">{view.score}</span>
				<span class="visually-hidden">{m.notifications_score({ score: view.score })}</span>
			</p>
		{/if}
		<div class="notice-main">
			<!-- eslint-disable svelte/no-navigation-without-resolve -- a stored in-app path -->
			<a class="notice-title" href={safeNotificationPath(item.url)} onclick={() => opened(view)}>
				{view.title}
			</a>
			<!-- eslint-enable svelte/no-navigation-without-resolve -->
			{#if view.isNew}<span class="stamp new">{m.notifications_unread()}</span>{/if}
			{#if item.body}
				<p class="notice-text">
					{#if view.home}<strong>{view.home}</strong>{/if}{view.text}
				</p>
			{/if}
			<p class="notice-foot">
				<time datetime={item.created_at}>
					{#if soon}{formatDay(item.created_at, data.timeZone)}{/if}
					{formatTime(item.created_at, data.timeZone)}
				</time>
				{#if view.mark}<span class="notice-mark">{markLabel(view.mark)}</span>{/if}
			</p>
		</div>
	</li>
{/snippet}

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

	{#if split.soon.length > 0}
		<section class="notice-day" aria-labelledby="soon">
			<h2 id="soon">{m.notifications_soon()}</h2>
			<ul class="notices">
				{#each split.soon as view (view.item.id)}{@render slip(view, true)}{/each}
			</ul>
		</section>
	{/if}

	{#each days as day (day.day)}
		<section class="notice-day" aria-labelledby="day-{day.day}">
			<h2 id="day-{day.day}">{formatDay(day.items[0].created_at, data.timeZone)}</h2>
			<ul class="notices">
				{#each day.items as view (view.item.id)}{@render slip(view, false)}{/each}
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

	/* A notice is a slip of stock. A new home's has a stub with its match typed
	   in carbon. The whole slip is the tap target. */
	.notice {
		position: relative;
		display: flex;
		gap: 0.75rem;
		padding: 0.75rem 0.85rem;
		background: var(--color-surface);
		border: 1px solid var(--color-border);
		border-radius: var(--radius);
	}

	/* Not opened yet: the full keyline, like a key tag still to be looked at. */
	.notice[data-new] {
		border-color: var(--color-keyline);
	}

	.notice:has(.notice-title:focus-visible) {
		outline: 3px solid var(--color-accent);
		outline-offset: -3px;
	}

	.notice-score {
		flex: none;
		min-width: 2.75rem;
		margin: 0;
		font-family: var(--font-carbon);
		font-weight: 700;
		font-size: 1.35rem;
		line-height: 1.2;
		color: var(--color-carbon);
		border-right: 2px dashed var(--color-border);
	}

	.notice-main {
		flex: 1;
		min-width: 0;
		display: grid;
		grid-template-columns: 1fr auto;
		column-gap: 0.75rem;
		align-items: start;
		container-type: inline-size;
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

	/* Little room for the words, as with large text: the stamp takes its own
	   line instead of breaking them apart. */
	@container (max-width: 11rem) {
		.notice-title {
			grid-column: 1 / -1;
		}

		.notice-main .stamp {
			grid-column: 1 / -1;
			justify-self: start;
			margin-top: 0.35rem;
		}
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
		/* A digest lists one home per line. */
		white-space: pre-line;
	}

	/* The other member's own words, not the app's. */
	.notice[data-kind='note'] .notice-text {
		color: var(--color-text);
	}

	.notice-text strong {
		color: var(--color-text);
	}

	.notice-foot {
		grid-column: 1 / -1;
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 0 0.75rem;
		margin: 0.25rem 0 0;
		color: var(--color-muted);
		font-size: 0.85rem;
	}

	.notice-mark {
		font-family: var(--font-label);
		font-weight: 700;
		letter-spacing: 0.06em;
		text-transform: uppercase;
	}

	/* Nothing left to do about it: the slip steps back. */
	.notice[data-over] :is(.notice-title, .notice-score, .notice-text strong) {
		color: var(--color-muted);
	}

	.notice[data-over] {
		background: transparent;
	}
</style>
