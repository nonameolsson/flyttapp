<script lang="ts">
	import { snapshot } from '$app/navigation';
	import { m } from '#lib/paraglide/messages.js';
	import SharedHome from '../../(app)/listings/[id]/furniture/SharedHome.svelte';
	import type { HomeView } from '#lib/plan-model.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const link = $derived(data.link);
	const options = $derived(link ? { locale: link.locale } : undefined);

	let home = $state<{ keep: () => HomeView; restore: (view: HomeView) => void }>();
	// A reload, as when the phone has let go of the page, stays in the same room.
	snapshot<HomeView | null>({
		capture: () => home?.keep() ?? null,
		restore: (view) => {
			if (view) home?.restore(view);
		}
	});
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
		<div class="fit-page">
			{#if link.greeting}<p class="greeting">{link.greeting}</p>{/if}
			<p class="muted">{(link.greeting ? m.model_lead_greeted : m.model_lead)({}, options)}</p>
		</div>
		{#if link.shown}
			<SharedHome bind:this={home} shown={link.shown} locale={link.locale} ad={link.ad} />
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

	.greeting {
		max-width: 40rem;
		white-space: pre-line;
	}

	/* A phone, also held sideways (PHONE_SHELL in src/lib/nav/top-bar.ts). */
	@media (max-width: 39.99rem),
		(max-width: 63.99rem) and (max-height: 28rem) and (pointer: coarse) {
		main.home {
			max-width: none;
			margin-block: 0;
			border-radius: 0;
		}
	}

	@media (max-width: 63.99rem) and (max-height: 28rem) and (pointer: coarse) {
		main.narrow.home > h1:first-child {
			margin-bottom: 0.5rem;
			padding-block: 0.4rem;
			font-size: 1.1rem;
		}
	}

	.foot {
		margin-top: 1.25rem;
	}
</style>
