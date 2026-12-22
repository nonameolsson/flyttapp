<script lang="ts">
	// One subject on the listing page (spec 7.2): its name and its answer in a
	// line or two, with all the detail behind the tap. The answer gives way to
	// the detail, which says the same and more.
	import type { Snippet } from 'svelte';

	type Props = {
		title: string;
		/** How many there are, beside the name. */
		count?: number;
		answer?: string | Snippet | null;
		open?: boolean;
		id?: string;
		element?: HTMLDetailsElement;
		class?: string;
		children: Snippet;
	};

	let {
		title,
		count = 0,
		answer = null,
		open = $bindable(false),
		id,
		element = $bindable(),
		class: extra = '',
		children
	}: Props = $props();
</script>

<details class={['part', 'fold', extra]} {id} bind:open bind:this={element}>
	<summary>
		<h3>
			{title}
			{#if count > 0}<span class="count">{count}</span>{/if}
		</h3>
		{#if answer && !open}
			<span class="answer">
				{#if typeof answer === 'string'}{answer}{:else}{@render answer()}{/if}
			</span>
		{/if}
	</summary>
	<div class="detail">{@render children()}</div>
</details>

<style>
	/* The whole row opens it: the name beside the chevron, the answer under the name. */
	summary {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr);
		align-items: center;
		gap: 0.1rem 0.6rem;
		min-height: 2.75rem;
		margin: -0.75rem -1rem;
		padding: 0.75rem 1rem;
		cursor: pointer;
		container: fold / inline-size;
	}

	h3 {
		margin: 0;
		font-size: 1.05rem;
		hyphens: auto;
	}

	.count {
		margin-left: 0.25rem;
		font-family: var(--font-carbon);
		font-size: 1rem;
		letter-spacing: 0;
		color: var(--color-carbon);
	}

	.answer {
		grid-column: 2;
		display: -webkit-box;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		overflow: hidden;
		font-family: var(--font-body);
		font-size: 0.95rem;
		font-weight: 400;
		line-height: 1.4;
		letter-spacing: 0;
		text-transform: none;
		text-wrap: pretty;
	}

	/* Enlarged text: two lines would cut the answer short. */
	@container fold (max-width: 15rem) {
		.answer {
			-webkit-line-clamp: 6;
			line-clamp: 6;
			hyphens: auto;
		}
	}

	.detail {
		padding-top: 0.75rem;
	}

	@media (hover: hover) {
		summary:hover {
			background: color-mix(in srgb, var(--color-keyline) 6%, transparent);
		}
	}
</style>
