<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { replaceState } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { dropCopy, keepCopy, KEPT_AT, renewCopy } from '#lib/helpers/copy.ts';
	import { hasBoxes } from '#lib/helper-link.ts';
	import WhereTo from '#lib/helpers/WhereTo.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import type { SharedHelperPage } from '#lib/server/helper-link.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	/** What the server has said since the page was opened; null once the link has ended. */
	let latest = $state.raw<SharedHelperPage | null>();
	const link = $derived(latest === undefined ? data.link : latest);
	/** When the server last answered, and whether it did the last time it was asked. */
	let seen = $state(untrack(() => new Date(data.at)));
	let lost = $state(false);

	// The page lies open all day while rooms change. Without reception it keeps what it has.
	const EVERY_MS = 60_000;
	let asked = 0;
	const path = $derived(resolve('/helpers/[token]', { token: page.params.token ?? '' }));
	/** The copy is a help, never in the way of the page. */
	const quietly = (work: Promise<void>) =>
		void work.catch((error: unknown) => console.warn('The copy of the page', error));
	async function ask() {
		if (!link || document.hidden || Date.now() - asked < 2_000) return;
		asked = Date.now();
		try {
			const answer = await fetch(
				resolve('/helpers/[token]/now', { token: page.params.token ?? '' })
			);
			if (!answer.ok) throw new Error(`The server answered ${answer.status}`);
			latest = (await answer.json()) as SharedHelperPage | null;
			// Without an answer from the server it comes from this phone, with its time.
			const kept = answer.headers.get(KEPT_AT);
			seen = kept ? new Date(kept) : new Date();
			lost = kept !== null;
			if (!latest) quietly(dropCopy());
			else if (!kept && data.keep) quietly(renewCopy(path, latest, seen));
		} catch {
			// Said on the page, and asked again in a minute.
			lost = true;
		}
	}
	onMount(() => {
		// Opened from the phone's copy, or brought back by the browser.
		const old = !navigator.onLine || Date.now() - seen.getTime() > EVERY_MS;
		if (!link) quietly(dropCopy());
		else if (old) void ask();
		else {
			asked = Date.now();
			if (data.keep) quietly(keepCopy(path, link, seen));
		}
		const timer = setInterval(() => void ask(), EVERY_MS);
		return () => clearInterval(timer);
	});
	const options = $derived(link ? { locale: link.locale } : undefined);
	const title = $derived(link ? m.helpers_page_title({}, options) : m.shared_gone_title());

	const old = $derived.by(() => {
		if (!link || !lost) return '';
		const time = seen.toLocaleTimeString(link.locale, { timeStyle: 'short' });
		if (seen.toDateString() === new Date().toDateString()) {
			return m.helpers_page_old({ time }, options);
		}
		const day = seen.toLocaleDateString(link.locale, {
			weekday: 'long',
			day: 'numeric',
			month: 'long'
		});
		return m.helpers_page_old_day({ day, time }, options);
	});

	/** The box of a scanned label. */
	let number = $derived(page.url.searchParams.get('box') ?? '');
	// What is typed is there again when the phone has put the page away. Not at every key:
	// Safari refuses more than a hundred new addresses in half a minute.
	$effect(() => {
		const typed = number;
		const timer = setTimeout(() => {
			const url = new URL(location.href);
			if ((url.searchParams.get('box') ?? '') === typed) return;
			if (typed) url.searchParams.set('box', typed);
			else url.searchParams.delete('box');
			// eslint-disable-next-line svelte/no-navigation-without-resolve -- this page's own address
			void replaceState(url, page.state);
		}, 500);
		return () => clearTimeout(timer);
	});
</script>

<svelte:document onvisibilitychange={ask} />
<svelte:window ononline={() => ((asked = 0), void ask())} onoffline={() => (lost = true)} />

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
		{#if hasBoxes(link.shown)}<p>{m.helpers_page_lead({}, options)}</p>{/if}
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

	/* Small on phones, so that the whole answer is above the keyboard. */
	@media (max-width: 25rem) {
		h1 {
			font-size: min(1.5rem, 12vw);
		}
	}

	.foot {
		margin-top: 1.5rem;
	}
</style>
