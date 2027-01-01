<script lang="ts">
	import type { AnswerRow } from './answer-rows.ts';
	import RowIcon from './RowIcon.svelte';

	/** Pages one tap away, each with what is behind it said beside its name: Vi and Flytten. */
	let { rows }: { rows: readonly AnswerRow[] } = $props();
</script>

<ul data-sveltekit-preload-code="viewport">
	{#each rows as { href, label, icon, answer, later, figures, alert, late, fresh } (label)}
		<li>
			{#if href}
				<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved by the page -->
				<a class="line" {href}>{@render content()}</a>
			{:else}
				<div class="line closed">{@render content()}</div>
			{/if}
			{#snippet content()}
				<span class="pictured"><RowIcon name={icon} /></span>
				<span class="label">{label}</span>
				{#if answer || alert}
					<span class="answer" class:figures class:late class:fresh>
						{answer}
						{#if alert}<span class="alert">{answer && '· '}{alert}</span>{/if}
						{#if later && !href}<span class="later">{later}</span>{/if}
					</span>
				{/if}
			{/snippet}
		</li>
	{/each}
</ul>

<style>
	ul {
		margin: 0;
		padding: 0;
		list-style: none;
		background: var(--color-surface);
		border: 1px solid var(--color-border);
		border-radius: var(--radius);
		container: rows / inline-size;
	}

	li {
		margin: 0;
	}

	li + li {
		border-top: 1px solid var(--color-border);
	}

	.line {
		position: relative;
		display: grid;
		grid-template-columns: auto minmax(0, 1fr);
		align-content: center;
		min-height: 3.5rem;
		box-sizing: border-box;
		/* In line with the text of a card above it. */
		padding: 0.5rem 2rem 0.5rem 1rem;
		color: var(--color-text);
		text-decoration: none;
		overflow-wrap: anywhere;
		hyphens: auto;
	}

	/* The scheme's chevron, turned to point on to the page. */
	a::after {
		content: '';
		position: absolute;
		right: 0.75rem;
		top: 50%;
		width: 0.6rem;
		height: 0.6rem;
		background: var(--chevron) no-repeat center / contain;
		transform: translateY(-50%) rotate(-90deg);
	}

	a:focus-visible {
		outline-offset: -3px;
	}

	.pictured {
		display: flex;
		grid-row: 1 / span 2;
		align-self: center;
		margin-right: 0.9rem;
	}

	.label {
		font-weight: 700;
	}

	/* Nothing to open yet: quieter than the rows that lead somewhere. */
	.closed .label {
		font-weight: 400;
	}

	.closed .pictured,
	.closed .label {
		color: var(--color-muted);
	}

	.later {
		display: block;
		font-style: italic;
	}

	.label,
	.answer {
		grid-column: 2;
	}

	/* Much enlarged text on a phone: the words need the room. */
	@container rows (max-width: 13rem) {
		.pictured {
			display: none;
		}
	}

	@media (hover: hover) {
		a:hover .label {
			text-decoration: underline;
			text-underline-offset: 0.15em;
		}
	}

	.answer {
		font-size: 0.95rem;
		color: var(--color-muted);
		text-wrap: pretty;
		hyphenate-limit-chars: 12 5 5;
	}

	.figures {
		font-family: var(--font-carbon);
		color: var(--color-carbon);
	}

	.alert,
	.late {
		color: var(--color-error);
		font-weight: 700;
	}

	.alert {
		font-family: var(--font-body);
	}

	.fresh {
		color: var(--color-text);
		font-weight: 700;
	}

	/* The answer beside the name where there is room. */
	@media (min-width: 40rem) {
		.line {
			grid-template-columns: auto 11rem minmax(0, 1fr);
			align-items: center;
		}

		.pictured {
			grid-row: 1;
		}

		.answer {
			grid-column: 3;
			margin-left: 1rem;
		}
	}
</style>
