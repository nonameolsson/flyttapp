<script lang="ts">
	// A followed landlord's vacancy page changed (issue #51): what changed, in
	// the AI's sentence when there is one (issue #160), and the way on to the
	// landlord's own page.
	import AiMark from '#lib/ai-work/AiMark.svelte';
	import { formatDay } from '#lib/listings/labels.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { changeSentence } from '#lib/vacancy-page-change.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const changes = $derived(
		data.changes.map((change) => ({
			at: change.detected_at,
			sentence: changeSentence(change, getLocale())
		}))
	);
</script>

<svelte:head>
	<title>{m.vacancy_page_title({ landlord: data.landlord.name })} · {m.app_name()}</title>
</svelte:head>

<h1>{m.vacancy_page_title({ landlord: data.landlord.name })}</h1>

<section class="card vacancy-page">
	<p class="intro">{m.vacancy_page_intro()}</p>

	{#if changes.length > 0}
		<h2>{m.vacancy_page_changes_title()}</h2>
		<ul class="changes">
			{#each changes as change (change.at)}
				<li>
					<time class="muted small" datetime={change.at}>
						{formatDay(change.at, data.timeZone)}
					</time>
					{#if change.sentence}
						<p>
							<span class="box-label"><AiMark />{m.vacancy_page_change_ai()}</span>
							{change.sentence}
						</p>
					{:else}
						<p class="muted">{m.vacancy_page_change_unknown()}</p>
					{/if}
				</li>
			{/each}
		</ul>
	{/if}

	<p class="open">
		<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- the landlord's own site -->
		<a class="button" href={data.landlord.url} rel="noopener noreferrer external">
			{m.vacancy_page_open()}
		</a>
	</p>
	<p class="muted small">{m.vacancy_page_open_hint()}</p>
</section>

<style>
	.intro {
		margin-top: 0;
	}

	h2 {
		margin-top: 1.25rem;
	}

	.changes {
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.changes li + li {
		margin-top: 0.75rem;
		padding-top: 0.75rem;
		border-top: 2px dashed var(--color-keyline);
	}

	.changes p {
		margin: 0.2rem 0 0;
	}

	.changes .box-label {
		display: block;
		margin-bottom: 0.2rem;
	}

	.open {
		margin: 1.25rem 0 0.4rem;
	}
</style>
