<script lang="ts">
	import { browser } from '$app/env';
	import { page } from '$app/state';
	import { m } from '#lib/paraglide/messages.js';
	import { errorPage, type ErrorKind } from './error-page.ts';

	type Props = {
		/** Where "back" leads, and what it is called. */
		home: string;
		homeLabel: string;
		/** h1 inside the app's shell; h2 under the app's name on the door. */
		heading?: 'h1' | 'h2';
		/** Extra actions under the main ones (the door offers sign out). */
		extra?: import('svelte').Snippet<[{ retry: boolean }]>;
	};

	let { home, homeLabel, heading = 'h1', extra }: Props = $props();

	const shown = $derived(
		errorPage(page.status, page.url.pathname, browser ? navigator.onLine : true)
	);

	const COPY: Record<ErrorKind, { stamp: () => string; title: () => string; body: () => string }> =
		{
			not_found: {
				stamp: () => m.error_stamp_not_found(),
				title: () => m.error_title_not_found(),
				body: () => m.error_body_not_found()
			},
			listing_not_found: {
				stamp: () => m.error_stamp_not_found(),
				title: () => m.error_title_listing_not_found(),
				body: () => m.error_body_listing_not_found()
			},
			offline: {
				stamp: () => m.error_stamp_offline(),
				title: () => m.error_title_offline(),
				body: () => m.error_body_offline()
			},
			failed: {
				stamp: () => m.error_stamp_failed(),
				title: () => m.error_title_failed(),
				body: () => m.error_body_failed()
			}
		};

	const copy = $derived(COPY[shown.kind]);
	// Load the same address again; a full load, so a stale app version is replaced too.
	const again = $derived(page.url.pathname + page.url.search);
</script>

<svelte:head>
	<title>{copy.title()} · {m.app_name()}</title>
</svelte:head>

<div class="error-notice">
	<p class="error-stamp">
		<span class="stamp" class:status={shown.kind !== 'failed'}>{copy.stamp()}</span>
		<!-- Without a connection there is no answer, and no code for it. -->
		{#if shown.kind !== 'offline'}
			<span class="error-code">{m.error_code({ status: String(page.status) })}</span>
		{/if}
	</p>
	<svelte:element this={heading} class="error-title">{copy.title()}</svelte:element>
	<p>{copy.body()}</p>
	<div class="error-actions">
		<!-- eslint-disable svelte/no-navigation-without-resolve -- home is resolved by the page; again is the current address -->
		{#if shown.retry}
			<a class="button" href={again} data-sveltekit-reload>{m.error_retry()}</a>
		{/if}
		<a class="button" class:secondary={shown.retry} href={home}>{homeLabel}</a>
		<!-- eslint-enable svelte/no-navigation-without-resolve -->
	</div>
	{@render extra?.({ retry: shown.retry })}
</div>

<style>
	.error-notice {
		display: grid;
		gap: 0.75rem;
	}

	.error-notice p {
		margin: 0;
	}

	.error-stamp {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem 1rem;
	}

	.error-code {
		font-family: var(--font-carbon);
		font-weight: 700;
		color: var(--color-carbon);
	}

	.error-title {
		margin: 0;
	}

	.error-actions {
		display: flex;
		flex-wrap: wrap;
		gap: 0.75rem;
		margin-top: 0.25rem;
	}
</style>
