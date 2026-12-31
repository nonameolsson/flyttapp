<script lang="ts">
	import ListingPhoto from '#lib/listings/ListingPhoto.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import WholeHome from './WholeHome.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<svelte:head>
	<title>{data.doc ? data.doc.name : m.shared_gone_title()}</title>
	<meta name="robots" content="noindex, nofollow" />
	<meta name="referrer" content="no-referrer" />
	{#if data.doc}
		<meta property="og:title" content={data.doc.name} />
		<meta property="og:description" content={data.doc.summary} />
		<meta property="og:image" content={data.preview} />
	{/if}
</svelte:head>

{#if data.doc?.homes[0]?.whole}
	{@const doc = data.doc}
	<main class="narrow" lang={doc.locale}>
		<WholeHome {doc} home={doc.homes[0]} whole={data.doc.homes[0].whole} />
	</main>
{:else if data.doc}
	{@const doc = data.doc}
	<main class="narrow" lang={doc.locale}>
		<h1>{doc.name}</h1>
		{#if doc.homes.length > 0}<p class="muted">{doc.lead}</p>{/if}
		{#if doc.greeting}<p class="greeting">{doc.greeting}</p>{/if}

		{#if doc.homes.length === 0}<p>{doc.empty}</p>{/if}
		<ul class="homes">
			{#each doc.homes as home, i (i)}
				<li class="card home" class:gone={home.gone}>
					{#if home.image}
						{#if home.url}
							<!-- The photo leads to the ad too. The words below say so for a
							     keyboard and a screen reader. -->
							<!-- eslint-disable svelte/no-navigation-without-resolve -- the ad's own address -->
							<a
								href={home.url}
								target="_blank"
								rel="noopener noreferrer"
								tabindex="-1"
								aria-hidden="true"
							>
								<ListingPhoto src={home.image} first={i === 0} class="photo" />
							</a>
							<!-- eslint-enable svelte/no-navigation-without-resolve -->
						{:else}
							<ListingPhoto src={home.image} first={i === 0} class="photo" />
						{/if}
					{/if}
					<div class="text">
						<h2>{home.name}</h2>
						{#if home.place}<p class="muted">{home.place}</p>{/if}
						{#if home.gone}<p><span class="stamp">{doc.goneLabel}</span></p>{/if}
						<dl class="fact-boxes">
							{#each home.boxes as box (box.label)}
								<div class:missing={box.missing}>
									<dt class="box-label">{box.label}</dt>
									<dd>{box.value}</dd>
								</div>
							{/each}
						</dl>
						{#if home.available}<p>{home.available}</p>{/if}
						{#if home.url}
							<p>
								<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- the ad's own address -->
								<a class="ad" href={home.url} target="_blank" rel="noopener noreferrer">
									{doc.adLabel}<span class="visually-hidden">: {home.name}</span>
								</a>
							</p>
						{:else if !home.gone}
							<p class="muted small">{doc.noAd}</p>
						{/if}
					</div>
				</li>
			{/each}
		</ul>

		<p class="muted small">{doc.validUntil}</p>
		<p class="muted small">{doc.counted}</p>
		<p class="muted small">{doc.sharedBy}</p>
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

	.greeting {
		white-space: pre-line;
	}

	.homes {
		display: grid;
		gap: 1rem;
		padding: 0;
		list-style: none;
	}

	.home {
		margin: 0;
		padding: 0;
		overflow: hidden;
	}

	.home :global(.photo) {
		display: block;
		width: 100%;
		aspect-ratio: 3 / 2;
		object-fit: cover;
	}

	.text {
		padding: 0.75rem 1rem;
	}

	.text h2,
	.text p {
		margin: 0 0 0.25rem;
	}

	.gone :global(.photo) {
		filter: grayscale(1);
	}

	.text .fact-boxes {
		margin-block: 0.45rem;
	}

	.ad {
		display: inline-flex;
		align-items: center;
		min-height: 2.75rem;
		font-weight: 700;
	}
</style>
