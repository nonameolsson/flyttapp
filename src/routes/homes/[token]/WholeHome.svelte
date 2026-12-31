<script lang="ts">
	/** The page of one home (spec 7.3): what the ad says, and nothing of the household's. */
	import { SvelteSet } from 'svelte/reactivity';
	import ListingPhoto from '#lib/listings/ListingPhoto.svelte';
	import PhotoViewer from '#lib/listings/PhotoViewer.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import type { buildShortlist } from '#lib/shortlist.ts';

	type Doc = NonNullable<ReturnType<typeof buildShortlist>>;
	let {
		doc,
		home,
		whole
	}: { doc: Doc; home: Doc['homes'][number]; whole: NonNullable<Doc['homes'][number]['whole']> } =
		$props();

	let viewer: { open: (at: number) => void } | undefined = $state();
	let grid = $state<HTMLUListElement>();
	let allButton = $state<HTMLButtonElement>();

	/** So many that the rent is still near the top of a phone's screen. */
	const SHOWN = 5;
	/** Photos the source has taken away since. */
	const missing = new SvelteSet<string>();
	let photos = $derived(whole.images.filter((image) => !missing.has(image)));
	const small = (index: number) => grid?.querySelectorAll('img')[index];
</script>

<main class="narrow" lang={doc.locale}>
	<h1>{home.name}</h1>
	{#if home.place}<p class="muted place">{home.place}</p>{/if}
	{#if home.gone}<p><span class="stamp">{doc.goneLabel}</span></p>{/if}
	<p class="muted">{doc.lead}</p>

	{#if photos.length > 0}
		<ul class="photos" class:gone={home.gone} aria-label={whole.photosTitle} bind:this={grid}>
			{#each photos.slice(0, SHOWN) as image, i (image)}
				<li>
					<button
						type="button"
						aria-label={m.shared_home_photo_open(
							{ n: i + 1, count: photos.length },
							{ locale: doc.locale }
						)}
						onclick={() => viewer?.open(i)}
					>
						<ListingPhoto
							src={image}
							first={i === 0}
							class="photo"
							onfailed={() => missing.add(image)}
						/>
					</button>
				</li>
			{/each}
		</ul>
		{#if photos.length > SHOWN}
			<button
				type="button"
				class="secondary all"
				bind:this={allButton}
				onclick={() => viewer?.open(SHOWN)}
			>
				{m.shared_home_photos_all({ count: photos.length }, { locale: doc.locale })}
			</button>
		{/if}
	{/if}

	<dl class="fact-boxes">
		{#each home.boxes as box (box.label)}
			<div class:missing={box.missing}>
				<dt class="box-label">{box.label}</dt>
				<dd>{box.value}</dd>
			</div>
		{/each}
	</dl>

	<!-- eslint-disable svelte/no-navigation-without-resolve -- outside sites -->
	<p class="links">
		{#if home.url}
			<a class="button" href={home.url} target="_blank" rel="noopener noreferrer">{doc.adLabel}</a>
		{:else if !home.gone}
			<span class="muted small">{doc.noAd}</span>
		{/if}
		{#if whole.map}
			<a class="map" href={whole.map} target="_blank" rel="noopener noreferrer">{whole.mapLabel}</a>
		{/if}
	</p>
	<!-- eslint-enable svelte/no-navigation-without-resolve -->

	{#if whole.facts.length > 0}
		<section class="card">
			<h2>{whole.factsTitle}</h2>
			<dl class="facts">
				{#each whole.facts as fact (fact.label)}
					<div>
						<dt class="box-label">{fact.label}</dt>
						<dd>{fact.value}</dd>
					</div>
				{/each}
			</dl>
		</section>
	{/if}

	{#if whole.description}
		<section class="card">
			<h2>{whole.descriptionTitle}</h2>
			<p class="description" lang={whole.descriptionLang}>{whole.description}</p>
		</section>
	{/if}

	<p class="muted small">{doc.validUntil}</p>
	<p class="muted small">{doc.counted}</p>
	<p class="muted small">{doc.sharedBy}</p>
</main>

<!-- Outside the part in the link's language: its buttons are in the reader's. -->
{#if photos.length > 0}
	<PhotoViewer
		bind:this={viewer}
		images={photos}
		ids={photos}
		title={home.name}
		{small}
		onclose={(index: number) => (small(index)?.closest('button') ?? allButton)?.focus()}
	/>
{/if}

<style>
	main {
		overflow-wrap: anywhere;
	}

	h1,
	.place {
		margin-bottom: 0.25rem;
	}

	/* The first photo large, the others two by two under it. */
	.photos {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 0.35rem;
		margin: 0 0 0.75rem;
		padding: 0;
		list-style: none;
	}

	.photos li {
		margin: 0;
	}

	.photos li:first-child {
		grid-column: 1 / -1;
	}

	/* An odd one at the end is not left beside a gap. */
	.photos li:last-child:nth-child(even) {
		grid-column: 1 / -1;
	}

	.photos button {
		display: block;
		width: 100%;
		padding: 0;
		border: 0;
		border-radius: var(--radius);
		background: none;
		overflow: hidden;
	}

	.photos :global(.photo) {
		display: block;
		width: 100%;
		aspect-ratio: 3 / 2;
		object-fit: cover;
	}

	.all {
		width: 100%;
		min-height: 2.75rem;
		margin-bottom: 0.75rem;
	}

	.gone :global(.photo) {
		filter: grayscale(1);
	}

	.links {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem 1.25rem;
	}

	.map {
		display: inline-flex;
		align-items: center;
		min-height: 2.75rem;
	}

	.facts {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(8rem, 1fr));
		column-gap: 1rem;
		margin: 0;
	}

	.facts div {
		min-width: 0;
		padding: 0.35rem 0 0.4rem;
		border-bottom: 1px solid var(--color-border);
	}

	.facts dt {
		display: block;
	}

	.facts dd {
		margin: 0.1rem 0 0;
	}

	.description {
		margin: 0;
		white-space: pre-line;
	}
</style>
