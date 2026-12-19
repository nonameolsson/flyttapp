<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import SummaryDocument from '#lib/finance/SummaryDocument.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<svelte:head>
	<title>{data.doc ? data.doc.title : m.shared_gone_title()}</title>
	<meta name="robots" content="noindex, nofollow" />
	<meta name="referrer" content="no-referrer" />
</svelte:head>

{#if data.doc}
	<main class="shared" lang={data.doc.locale}>
		<SummaryDocument doc={data.doc} level={1}>
			{#snippet footer()}
				<div class="shared-foot">
					<p class="muted small">{data.validUntil}</p>
					<a
						class="button"
						href={resolve('/s/[token]/summary.pdf', { token: page.params.token ?? '' })}
						download
					>
						{data.download}
					</a>
				</div>
			{/snippet}
		</SummaryDocument>
		<p class="shared-by">{data.sharedBy}</p>
	</main>
{:else}
	<main class="narrow">
		<h1>{m.shared_gone_title()}</h1>
		<p>{m.shared_gone_body()}</p>
	</main>
{/if}
