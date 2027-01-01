<script lang="ts">
	// Where the sound and the words go, in full, folded below the one line that
	// says it in short. For a button that is not in a fold already: there the words
	// stand in the open (ImpressionField).
	import { m } from '#lib/paraglide/messages.js';
</script>

<details>
	<summary>{m.speech_handling()}</summary>
	<p class="muted small">{m.speech_privacy()}</p>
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

	p {
		margin: 0;
	}
</style>
