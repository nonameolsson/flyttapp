<script lang="ts">
	import AiMark from './AiMark.svelte';

	/**
	 * AI is at work (spec 9): what it does, in words, beside the moving sign. It stands where the
	 * answer will come, inside the page's own `role="status"`. Without an end in sight it never
	 * shows how far it has come, as nobody knows.
	 */
	let {
		text,
		slow,
		after = 30_000,
		lines = 0
	}: {
		text: string;
		/** Takes the text's place when the wait is longer than usual. */
		slow?: string;
		after?: number;
		/** Rows of text that will come: they keep its place, so that the page does not jump. */
		lines?: number;
	} = $props();

	let isSlow = $state(false);
	$effect(() => {
		if (!slow) return;
		const timer = setTimeout(() => (isSlow = true), after);
		return () => clearTimeout(timer);
	});
</script>

<div class="ai-working">
	<p><AiMark working /><span>{isSlow ? slow : text}</span></p>
	{#each { length: lines }, i (i)}
		<span class="line" class:last={i === lines - 1} aria-hidden="true"></span>
	{/each}
</div>

<style>
	/* An answer that comes at once never shows it. */
	.ai-working {
		display: grid;
		gap: 0.5rem;
		max-width: 65ch;
		animation: appear 200ms ease-out 300ms backwards;
	}

	p {
		display: flex;
		align-items: baseline;
		gap: 0.15rem;
		margin: 0;
	}

	p :global(svg) {
		align-self: start;
		margin-top: 0.2em;
		color: var(--color-accent);
	}

	.line {
		height: 0.7rem;
		margin-block: 0.15rem;
		border-radius: var(--radius);
		background: var(--color-border);
		animation: breathe 1400ms ease-in-out infinite;
	}

	.last {
		width: 60%;
	}

	@keyframes appear {
		from {
			opacity: 0;
		}
	}

	@keyframes breathe {
		50% {
			opacity: 0.45;
		}
	}
</style>
