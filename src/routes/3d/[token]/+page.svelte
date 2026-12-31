<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import SharedHome from '../../(app)/listings/[id]/furniture/SharedHome.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const link = $derived(data.link);
	const options = $derived(link ? { locale: link.locale } : undefined);
</script>

<svelte:head>
	<title>{link ? link.name : m.shared_gone_title()}</title>
	<meta name="robots" content="noindex, nofollow" />
	<meta name="referrer" content="no-referrer" />
	{#if link}
		<meta property="og:title" content={link.name} />
		<meta property="og:description" content={m.model_label({}, options)} />
		<meta property="og:image" content={data.preview} />
	{/if}
</svelte:head>

{#if link}
	<main class="narrow home" lang={link.locale}>
		<h1>{link.name}</h1>
		<!-- `fit-page` lets the page use the whole width on a computer (src/app.css). -->
		<p class="muted fit-page">{m.model_lead({}, options)}</p>
		{#if link.shown}
			<SharedHome shown={link.shown} locale={link.locale} ad={link.ad} />
		{:else}
			<p>{m.model_empty({}, options)}</p>
		{/if}
		<div class="foot">
			<p class="muted small">{m.shared_valid_until({ date: link.until }, options)}</p>
			<p class="muted small">{m.shortlist_counted({}, options)}</p>
			<p class="muted small">{m.shared_by({}, options)}</p>
		</div>
	</main>
{:else}
	<main class="narrow">
		<h1>{m.shared_gone_title()}</h1>
		<p>{m.shortlist_gone_body()}</p>
	</main>
{/if}

<style>
	main {
		overflow-wrap: anywhere;
	}

	/* The home is what is to be seen, so it gets the width there is. */
	main.home {
		max-width: 60rem;
	}

	@media (max-width: 40rem) {
		main.home {
			margin-block: 0;
			border-radius: 0;
		}
	}

	.foot {
		margin-top: 1.25rem;
	}
</style>
