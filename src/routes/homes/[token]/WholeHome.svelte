<script lang="ts">
	/** The page of one home (spec 7.3): what the link was chosen to show, and nothing else. */
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { m } from '#lib/paraglide/messages.js';
	import type { buildShortlist } from '#lib/shortlist.ts';
	import HomePhotos from './HomePhotos.svelte';

	type Doc = NonNullable<ReturnType<typeof buildShortlist>>;
	let {
		doc,
		home,
		whole
	}: { doc: Doc; home: Doc['homes'][number]; whole: NonNullable<Doc['homes'][number]['whole']> } =
		$props();

	let ad = $derived(whole.images.map((src) => ({ src })));
	let own = $derived(
		whole.ownPhotos.map((photo) => {
			const src = resolve('/homes/[token]/photos/[photo]', {
				token: page.params.token ?? '',
				photo
			});
			return { src, small: `${src}?size=small` };
		})
	);
	/** Without photos from the ad the page opens on the household's own. */
	let ownFirst = $derived(ad.length === 0);
</script>

<main class="narrow" class:wide={ad.length + own.length > 0} lang={doc.locale}>
	<h1 class="title">{home.name}</h1>

	<div class="first">
		{#if home.place}<p class="muted place">{home.place}</p>{/if}
		<dl class="fact-boxes">
			{#each home.boxes as box (box.label)}
				<div class:missing={box.missing}>
					<dt class="box-label">{box.label}</dt>
					<dd>{box.value}</dd>
				</div>
			{/each}
		</dl>
		{#if home.gone}<p class="gone-line"><span class="stamp">{doc.goneLabel}</span></p>{/if}
		{#if home.gone || !doc.greeting}<p class="muted">{doc.lead}</p>{/if}
		{#if doc.greeting}<p class="greeting">{doc.greeting}</p>{/if}
	</div>

	{#snippet ownPhotos(first: boolean)}
		<HomePhotos
			photos={own}
			label={whole.ownPhotosTitle}
			open={m.shared_home_own_photo_open}
			name={home.name}
			locale={doc.locale}
			{first}
		/>
	{/snippet}

	{#if ad.length + own.length > 0}
		<div class="pictures">
			{#if ownFirst}
				<h2>{whole.ownPhotosTitle}</h2>
				{@render ownPhotos(true)}
			{:else}
				<HomePhotos
					photos={ad}
					label={whole.photosTitle}
					open={m.shared_home_photo_open}
					name={home.name}
					locale={doc.locale}
					gone={home.gone}
					first
				/>
			{/if}
		</div>
	{/if}

	<div class="more">
		{#if home.url || (whole.showsAd && !home.gone) || whole.map}
			<!-- eslint-disable svelte/no-navigation-without-resolve -- outside sites -->
			<p class="links">
				{#if home.url}
					<a class="button" href={home.url} target="_blank" rel="noopener noreferrer">
						{doc.adLabel}
					</a>
				{:else if whole.showsAd && !home.gone}
					<span class="muted small">{doc.noAd}</span>
				{/if}
				{#if whole.map}
					<a class="map" href={whole.map} target="_blank" rel="noopener noreferrer">
						{whole.mapLabel}
					</a>
				{/if}
			</p>
			<!-- eslint-enable svelte/no-navigation-without-resolve -->
		{/if}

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
	</div>

	{#if whole.notes.length > 0 || (own.length > 0 && !ownFirst) || whole.description}
		<div class="text">
			{#if own.length > 0 && !ownFirst}
				<section class="card">
					<h2>{whole.ownPhotosTitle}</h2>
					{@render ownPhotos(false)}
				</section>
			{/if}
			{#if whole.notes.length > 0}
				<section class="card">
					<h2>{whole.notesTitle}</h2>
					<ul class="own-notes">
						{#each whole.notes as note, i (i)}
							<li lang={note.lang}>{note.text}</li>
						{/each}
					</ul>
				</section>
			{/if}
			{#if whole.description}
				<section class="card">
					<h2>{whole.descriptionTitle}</h2>
					{#if whole.descriptionNote}<p class="muted small">{whole.descriptionNote}</p>{/if}
					<p class="description" lang={whole.descriptionLang}>{whole.description}</p>
				</section>
			{/if}
		</div>
	{/if}

	<footer>
		{#if !home.gone}<p>{doc.reply}</p>{/if}
		<p class="muted small">{doc.validUntil} {doc.counted} {doc.sharedBy}</p>
	</footer>
</main>

<style>
	main {
		overflow-wrap: anywhere;
	}

	/* A long street name stays whole with large text, or breaks with a hyphen. */
	main.narrow > h1.title:first-child {
		font-size: min(2rem, 10vw);
		letter-spacing: 0.08em;
		max-width: none;
		overflow-wrap: break-word;
		hyphens: auto;
	}

	.place {
		margin: 0 0 0.25rem;
	}

	.first {
		margin-bottom: 0.75rem;
	}

	.first p:last-child {
		margin-bottom: 0;
	}

	/* What a reader asks first: larger here than on the app's key tag. */
	.fact-boxes {
		margin-bottom: 0.85rem;
	}

	/* The amount never runs into the next box: with large text that one wraps. */
	.fact-boxes div:first-child {
		flex: 1.45 0 auto;
	}

	.fact-boxes div:not(.missing) dd {
		font-size: 1.15rem;
	}

	.fact-boxes div:first-child:not(.missing) dd {
		font-size: 1.4rem;
	}

	.gone-line {
		margin-bottom: 0.5rem;
	}

	.greeting {
		white-space: pre-line;
	}

	/* Room for two columns: the photos and the text, with the rest beside them. */
	@media (min-width: 60rem) {
		main.wide {
			display: grid;
			grid-template-columns: minmax(0, 1.7fr) minmax(0, 1fr);
			grid-template-rows: auto auto auto 1fr;
			column-gap: 1.75rem;
			max-width: 64rem;
		}

		.wide > h1,
		.wide > footer {
			grid-column: 1 / -1;
		}

		.wide > .first,
		.wide > .more {
			grid-column: 2;
		}

		.wide > .pictures {
			grid-row: 2 / span 2;
		}

		.wide > .more {
			grid-row: 3 / span 2;
		}

		.wide > .text {
			grid-row: 4;
		}

		.wide > .pictures,
		.wide > .text {
			grid-column: 1;
		}
	}

	.pictures {
		margin-bottom: 0.75rem;
	}

	.own-notes {
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.own-notes li {
		margin: 0;
		padding-block: 0.6rem;
		border-top: 1px solid var(--color-border);
		white-space: pre-line;
	}

	.own-notes li:first-child {
		padding-top: 0;
		border-top: 0;
	}

	.own-notes li:last-child {
		padding-bottom: 0;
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
		grid-template-columns: repeat(auto-fit, minmax(min(100%, max(8rem, 40%)), 1fr));
		column-gap: 1rem;
		margin: 0;
	}

	/* Two in a row, their values in line also when a label takes two. */
	.facts div {
		display: flex;
		flex-direction: column;
		justify-content: space-between;
		min-width: 0;
		padding: 0.35rem 0 0.4rem;
		border-bottom: 1px solid var(--color-border);
	}

	.facts div:last-child:nth-child(odd) {
		grid-column: 1 / -1;
	}

	.facts dd {
		margin: 0.1rem 0 0;
	}

	.description {
		margin: 0;
		white-space: pre-line;
	}
</style>
