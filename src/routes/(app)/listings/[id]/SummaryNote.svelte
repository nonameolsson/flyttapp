<script lang="ts">
	// The AI summary (issue #55): one plain line about the home, which leads its
	// group. What it found to ask about is in Questions.svelte.
	import AiMark from '#lib/ai-work/AiMark.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import type { ShownSummary } from '#lib/listings/summary.ts';

	let { summary }: { summary: ShownSummary } = $props();
</script>

<div class="part">
	<p class="summary-text">
		<span class="box-label"><AiMark />{m.summary_label()}</span>
		{summary.text}
	</p>
</div>

<style>
	.summary-text {
		margin: 0;
		max-width: 65ch;
	}

	.summary-text .box-label {
		display: block;
		margin-bottom: 0.2rem;
	}
</style>
