<script lang="ts">
	import ListingPhoto from '#lib/listings/ListingPhoto.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<svelte:head>
	<title>{data.doc ? data.doc.name : m.shared_gone_title()}</title>
	<meta name="robots" content="noindex, nofollow" />
	<meta name="referrer" content="no-referrer" />
</svelte:head>

{#if data.doc}
	{@const doc = data.doc}
	<main class="narrow" lang={doc.locale}>
		<h1>{doc.name}</h1>
		{#if doc.greeting}<p class="greeting">{doc.greeting}</p>{/if}

		{#if doc.homes.length === 0}<p>{doc.empty}</p>{/if}
		<ul class="homes">
			{#each doc.homes as home, i (i)}
				<li class="card home" class:gone={home.gone}>
					{#if home.image}<ListingPhoto src={home.image} first={i === 0} class="photo" />{/if}
					<div class="text">
						<h2>{home.name}</h2>
						{#if home.place}<p class="muted">{home.place}</p>{/if}
						{#if home.gone}<p><span class="stamp">{doc.goneLabel}</span></p>{/if}
						{#if home.rent}<p class="rent">{home.rent}</p>{/if}
						{#if home.facts.length > 0}<p>{home.facts.join(' · ')}</p>{/if}
						{#if home.url}
							<p>
								<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- the ad's own address -->
								<a class="ad" href={home.url} target="_blank" rel="noopener noreferrer">
									{doc.adLabel}<span class="visually-hidden">: {home.name}</span>
								</a>
							</p>
						{/if}
					</div>
				</li>
			{/each}
		</ul>

		<p class="muted small">{doc.validUntil}</p>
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

	.rent {
		color: var(--color-carbon);
		font-family: var(--font-carbon);
		font-size: 1.25rem;
		font-weight: 700;
	}

	.ad {
		display: inline-flex;
		align-items: center;
		min-height: 2.75rem;
		font-weight: 700;
	}
</style>
