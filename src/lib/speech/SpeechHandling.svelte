<script lang="ts">
	// Where the sound and the words go, in full, folded below the one line that
	// says it in short. The same on every page with a microphone button.
	import type { Snippet } from 'svelte';
	import { m } from '#lib/paraglide/messages.js';

	type Props = {
		/** Whether the browser listens here at all. */
		sound?: boolean;
		/** What the page itself does with the text. */
		children?: Snippet;
	};
	let { sound = true, children }: Props = $props();
</script>

<details>
	<summary>{m.speech_handling()}</summary>
	<div>
		{#if sound}<p class="muted small">{m.speech_privacy()}</p>{/if}
		{@render children?.()}
	</div>
</details>

<style>
	/* Quieter than a fold with something to do in it. */
	summary {
		min-height: 2.75rem;
		color: var(--color-muted);
		font: inherit;
		font-size: 0.9rem;
		letter-spacing: normal;
		text-transform: none;
		cursor: pointer;
	}

	div {
		display: grid;
		gap: 0.5rem;
	}

	div :global(p) {
		margin: 0;
	}
</style>
