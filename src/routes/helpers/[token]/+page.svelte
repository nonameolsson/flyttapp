<script lang="ts">
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import WhereTo from '#lib/helpers/WhereTo.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import type { SharedHelperPage } from '#lib/server/helper-link.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	/** What the server has said since the page was opened; null once the link has ended. */
	let latest = $state.raw<SharedHelperPage | null>();
	const link = $derived(latest === undefined ? data.link : latest);

	// The page lies open all day while rooms change. Without reception it keeps what it has.
	const EVERY_MS = 60_000;
	let asked = 0;
	async function ask() {
		if (!link || document.hidden || Date.now() - asked < 2_000) return;
		asked = Date.now();
		try {
			const answer = await fetch(
				resolve('/helpers/[token]/now', { token: page.params.token ?? '' })
			);
			if (answer.ok) latest = (await answer.json()) as SharedHelperPage | null;
		} catch {
			// Asked again in a minute.
		}
	}
	onMount(() => {
		asked = Date.now();
		const timer = setInterval(() => void ask(), EVERY_MS);
		return () => clearInterval(timer);
	});
	const options = $derived(link ? { locale: link.locale } : undefined);
	const title = $derived(link ? m.helpers_page_title({}, options) : m.shared_gone_title());

	/** The box of a scanned label. */
	let number = $derived(page.url.searchParams.get('box') ?? '');
</script>

<svelte:document onvisibilitychange={ask} />
<svelte:window ononline={ask} />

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
