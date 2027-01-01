<script lang="ts">
	import AnswerRows from '#lib/AnswerRows.svelte';
	import { appCan } from '#lib/app-can.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { PageProps } from './$types';

	/** What the app can do, by where a household is in its move; each line opens it. */
	let { data }: PageProps = $props();

	const groups = $derived(appCan(data));
</script>

<svelte:head>
	<title>{m.can_title()} · {m.app_name()}</title>
</svelte:head>

<h1>{m.can_title()}</h1>
<p class="intro">{m.can_intro()} {data.home ? m.can_intro_home({ home: data.home.name }) : ''}</p>

{#each groups as { title, lead, rows } (title)}
	<section>
		<h2 class="group-title">{title}</h2>
		{#if lead}<p class="lead muted">{lead}</p>{/if}
		<AnswerRows {rows} />
	</section>
{/each}

<style>
	section {
		margin-bottom: 1.5rem;
	}

	.lead {
		margin: 0 0 0.6rem;
	}
</style>
