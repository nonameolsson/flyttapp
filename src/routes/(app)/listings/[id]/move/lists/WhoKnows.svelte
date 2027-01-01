<script lang="ts">
	import { resolve } from '$app/paths';
	import { m } from '#lib/paraglide/messages.js';

	/**
	 * Who finds out through Skatteverket, so that the household need not tell them
	 * (issue #395). Read on Skatteverket's page on 2027-01-01: read it again before
	 * changing the text, and the day with it.
	 */
	let {
		task,
		plan
	}: {
		/** The plan's task to tell Skatteverket, unless it was removed. */
		task: { id: string; done_at: string | null } | null;
		/** The home whose plan has a page of its own; null when it stands on Flytten. */
		plan: string | null;
	} = $props();

	const planUrl = $derived(
		plan ? resolve('/(app)/listings/[id]/move', { id: plan }) : resolve('/(app)/move')
	);
</script>

<div class="knows">
	<p>
		{task?.done_at ? m.lists_registered() : m.lists_register_first()}
		{#if task && !task.done_at}
			<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved in `planUrl` -->
			<a class="tap" href="{planUrl}#task-{task.id}">{m.lists_register_task()}</a>
		{/if}
	</p>
	<details>
		<summary>{m.lists_knows_title()}</summary>
		<p>{m.lists_knows_authorities()}</p>
		<p>{m.lists_knows_banks()}</p>
		<p>{m.lists_knows_not()}</p>
		<p class="muted small">
			{m.lists_knows_read()}
			<a
				class="tap"
				href="https://skatteverket.se/privat/folkbokforing/flyttanmalan/safardupostentillrattadress.4.3810a01c150939e893f18d65.html"
				target="_blank"
				rel="noopener noreferrer external"
			>
				{m.lists_knows_link()} ↗
			</a>
		</p>
	</details>
</div>

<style>
	.knows {
		max-width: 36rem;
		margin-bottom: 0.9rem;
		overflow-wrap: anywhere;
		hyphens: auto;
	}

	p {
		margin: 0 0 0.5rem;
	}

	summary {
		display: inline-flex;
		align-items: center;
		min-height: 2.75rem;
		cursor: pointer;
		color: var(--color-accent);
		font-weight: 600;
	}
</style>
