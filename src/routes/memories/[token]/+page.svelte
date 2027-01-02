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
	<main class="narrow" lang={recap.locale}>
		<h1>{title}</h1>
		<Recap
			photos={recap.photos}
			coverId={recap.cover}
			numbers={recap.numbers}
			greeting={recap.greeting}
			locale={recap.locale}
			{title}
			url={(photo: string) =>
				resolve('/memories/[token]/photos/[photo]', { token: data.token, photo })}
		/>
		<div class="foot">
			{#if recap.photos.length > 0}<p class="small">{m.recap_remove({}, options)}</p>{/if}
			<p class="muted small">{m.shared_valid_until({ date: recap.until }, options)}</p>
			<p class="muted small">{m.shortlist_counted({}, options)}</p>
			<p class="muted small">{m.shared_by({}, options)}</p>
		</div>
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

	.foot {
		margin-top: 1.5rem;
	}
</style>
