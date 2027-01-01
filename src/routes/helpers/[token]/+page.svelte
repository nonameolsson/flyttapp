<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import WhereTo from '#lib/helpers/WhereTo.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const link = $derived(data.link);
	const options = $derived(link ? { locale: link.locale } : undefined);
	const title = $derived(link ? m.helpers_page_title({}, options) : m.shared_gone_title());

	/** The box of a scanned label. */
	let number = $derived(page.url.searchParams.get('box') ?? '');
</script>

<svelte:head>
	<title>{title}</title>
	<meta name="robots" content="noindex, nofollow" />
	<meta name="referrer" content="no-referrer" />
	{#if link}
		<meta property="og:title" content={title} />
		<meta property="og:description" content={m.helpers_page_lead({}, options)} />
		<meta property="og:image" content={data.preview} />
	{/if}
</svelte:head>

{#if link}
	<main class="narrow" lang={link.locale}>
		<h1>{title}</h1>
		<p>{m.helpers_page_lead({}, options)}</p>
		<WhereTo shown={link.shown} locale={link.locale} bind:number />
		<div class="foot muted small">
			{#if page.url.searchParams.has('label')}
				<p>
					{m.helpers_page_member({}, options)}
					<a class="tap" href={resolve('/login')}>{m.helpers_page_sign_in({}, options)}</a>
				</p>
			{/if}
			<p>{m.helpers_page_fresh({}, options)}</p>
			<p>{m.helpers_page_seen({}, options)}</p>
			<p>{m.shared_by({}, options)}</p>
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
