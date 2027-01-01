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
	/** When the server last answered, and whether it did the last time it was asked. */
	let seen = $state(new Date());
	let lost = $state(false);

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
			if (!answer.ok) throw new Error(`The server answered ${answer.status}`);
			latest = (await answer.json()) as SharedHelperPage | null;
			seen = new Date();
			lost = false;
		} catch {
			// Said on the page, and asked again in a minute.
			lost = true;
		}
	}
	onMount(() => {
		asked = Date.now();
		const timer = setInterval(() => void ask(), EVERY_MS);
		return () => clearInterval(timer);
	});
	const options = $derived(link ? { locale: link.locale } : undefined);
	const title = $derived(link ? m.helpers_page_title({}, options) : m.shared_gone_title());

	const old = $derived(
		link && lost
			? m.helpers_page_old(
					{ time: seen.toLocaleTimeString(link.locale, { timeStyle: 'short' }) },
					options
				)
			: ''
	);

	/** The box of a scanned label. */
	let number = $derived(page.url.searchParams.get('box') ?? '');
</script>

<svelte:document onvisibilitychange={ask} />
<svelte:window ononline={ask} onoffline={() => (lost = true)} />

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

<!-- Said aloud: here from the start, and still here when the page becomes another one. -->
<p class="visually-hidden" role="status" lang={link?.locale}>
	{#if old}{old}{:else if latest === null}{title}. {m.shortlist_gone_body()}{/if}
</p>

{#if link}
	<main class="narrow" lang={link.locale}>
		<h1>{title}</h1>
		<p>{m.helpers_page_lead({}, options)}</p>
		<WhereTo shown={link.shown} locale={link.locale} {old} bind:number />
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

	/* The longest word stays whole on a small phone with large text. */
	h1 {
		font-size: min(2rem, 12vw);
	}

	.foot {
		margin-top: 1.5rem;
	}
</style>
