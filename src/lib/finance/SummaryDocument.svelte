<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { SummaryDoc } from './summary.ts';
	import './finance.css';

	/**
	 * The landlord summary (spec 7.5) as a sheet: navy band, jet-red rule, ruled
	 * fact boxes, then one section per member. Used for the preview and the
	 * shared link; the PDF draws the same SummaryDoc.
	 */
	let {
		doc,
		level = 2,
		footer
	}: { doc: SummaryDoc; level?: 1 | 2 | 3; footer?: Snippet } = $props();
</script>

<article class="summary-sheet" lang={doc.locale}>
	<header class="summary-band">
		<svelte:element this={`h${level}`} class="summary-title">{doc.title}</svelte:element>
		{#if doc.household}<p class="summary-household">{doc.household}</p>{/if}
		{#if doc.subtitle}<p class="summary-household">{doc.subtitle}</p>{/if}
	</header>
	<div class="summary-body">
		{#if doc.facts.length > 0}
			<dl class="summary-facts">
				{#each doc.facts as fact (fact.label)}
					<div>
						<dt class="box-label">{fact.label}</dt>
						<dd class="fact-value">{fact.value}</dd>
					</div>
				{/each}
			</dl>
			{#if doc.ratioNote}<p class="summary-note">{doc.ratioNote}</p>{/if}
		{/if}

		{#if doc.intro}
			<section class="summary-section">
				<svelte:element this={`h${level + 1}`} class="summary-heading">
					{doc.introHeading}
				</svelte:element>
				<p class="summary-intro">{doc.intro}</p>
			</section>
		{/if}

		{#if doc.photo}
			<figure class="summary-both">
				<img class="summary-photo" src={doc.photo.src} alt={doc.photo.alt} />
				{#if doc.photo.caption}<figcaption>{doc.photo.caption}</figcaption>{/if}
			</figure>
		{/if}

		{#each doc.members as member, i (i)}
			<section class="summary-section">
				<svelte:element this={`h${level + 1}`} class="summary-heading">
					{member.name}
				</svelte:element>
				<div class="summary-member">
					{#if member.photo}
						<div class="summary-face">
							<img class="summary-photo" src={member.photo.src} alt={member.photo.alt} />
						</div>
					{/if}
					{#if member.rows.length > 0}
						<dl class="summary-rows">
							{#each member.rows as row (row.label)}
								<div>
									<dt>{row.label}</dt>
									<dd class:carbon-figure={row.figure}>{row.value}</dd>
								</div>
							{/each}
						</dl>
					{/if}
				</div>
			</section>
		{/each}

		{#if doc.documents}
			<section class="summary-section">
				<svelte:element this={`h${level + 1}`} class="summary-heading">
					{doc.documents.heading}
				</svelte:element>
				<p class="summary-note">{doc.documents.lede}</p>
				<ul class="summary-documents">
					{#each doc.documents.lines as line, i (i)}
						<li>{line}</li>
					{/each}
				</ul>
			</section>
		{/if}

		<p class="summary-foot">{doc.footer}</p>
		{@render footer?.()}
	</div>
</article>
