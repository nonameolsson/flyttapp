<script lang="ts">
	import { resolve } from '$app/paths';
	import { m } from '#lib/paraglide/messages.js';
	import Recap from '#lib/recap/Recap.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const recap = $derived(data.recap);
	const options = $derived(recap ? { locale: recap.locale } : undefined);
	const title = $derived(recap ? m.memories_title({}, options) : m.shared_gone_title());
</script>

<svelte:head>
	<title>{title}</title>
	<meta name="robots" content="noindex, nofollow" />
	<meta name="referrer" content="no-referrer" />
	{#if recap}
		<meta property="og:title" content={title} />
		<meta property="og:description" content={m.recap_preview({}, options)} />
		<meta property="og:image" content={data.preview} />
	{/if}
</svelte:head>

{#if recap}
	<main class="narrow photos" lang={recap.locale}>
		<h1>{title}</h1>
		<Recap
			photos={recap.photos}
			coverId={recap.cover}
			numbers={recap.numbers}
			greeting={recap.greeting}
			locale={recap.locale}
			{title}
			until={recap.until}
			url={(photo: string) =>
				resolve('/memories/[token]/photos/[photo]', { token: data.token, photo })}
		/>
	</main>
{:else}
	<main class="narrow">
		<h1>{title}</h1>
		<p>{m.shortlist_gone_body()}</p>
	</main>
{/if}

<style>
	main {
		overflow-wrap: anywhere;
	}

	h1 {
		hyphens: auto;
	}

	/* Large text must leave room for the photo under it. */
	main.photos > h1:first-child {
		font-size: min(2rem, 11vw);
		letter-spacing: 0.06em;
	}

	/* The photos are what is to be seen, so they get more than a letter's width. */
	main.photos {
		max-width: 44rem;
	}
</style>
