<script lang="ts">
	import { resolve } from '$app/paths';
	import { m } from '#lib/paraglide/messages.js';
	import ActionLog from '../ActionLog.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<svelte:head>
	<title>{m.admin_log_title()} · {m.admin_title()} · {m.app_name()}</title>
</svelte:head>

<p class="back"><a class="tap" href={resolve('/(app)/admin')}>← {m.admin_log_back()}</a></p>
<h1>{m.admin_log_title()}</h1>
<p class="muted">{m.admin_log_hint()}</p>

{#if !data.actions}
	<p class="muted">{m.admin_log_failed()}</p>
{:else if data.actions.length === 0}
	<p class="muted">{data.page === 1 ? m.admin_log_empty() : m.admin_log_none_here()}</p>
{:else}
	<ActionLog actions={data.actions} headings="h2" />
{/if}

{#if data.page > 1 || data.older}
	<nav class="pages" aria-label={m.admin_log_pages()}>
		{#if data.page > 1}
			<a href="{resolve('/(app)/admin/log')}?page={data.page - 1}" rel="prev">
				{m.admin_log_newer()}
			</a>
		{/if}
		{#if data.older}
			<a class="older" href="{resolve('/(app)/admin/log')}?page={data.page + 1}" rel="next">
				{m.admin_log_older()}
			</a>
		{/if}
	</nav>
{/if}

<style>
	.pages a {
		display: inline-flex;
		align-items: center;
		min-height: 2.75rem;
	}

	.pages {
		display: flex;
		margin-top: 0.75rem;
	}

	.older {
		margin-left: auto;
	}
</style>
