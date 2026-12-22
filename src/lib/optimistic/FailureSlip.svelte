<script lang="ts">
	// Said when a change that was already shown could not be saved and was taken
	// back, on whatever page the member is by then. It stays until it is closed:
	// what it says is not to be missed.
	import { m } from '#lib/paraglide/messages.js';
	import { saveFailure } from './optimistic.svelte.ts';
</script>

{#if saveFailure.current}
	<div class="undo-slip failure-slip" role="alert">
		<span class="undo-text">{saveFailure.current.text}</span>
		{#if saveFailure.current.retry}
			<button type="button" class="link" onclick={saveFailure.current.retry}>
				{m.autosave_retry()}
			</button>
		{/if}
		<button
			type="button"
			class="link close"
			aria-label={m.feed_notice_close()}
			onclick={() => saveFailure.clear()}
		>
			<svg class="search-chip-x" viewBox="0 0 12 12" aria-hidden="true">
				<path d="M3 3l6 6M9 3l-6 6" />
			</svg>
		</button>
	</div>
{/if}

<style>
	/* Above the feed's slip that offers an undo, should both be there. */
	.failure-slip {
		z-index: 21;
		bottom: calc(max(0.75rem, env(safe-area-inset-bottom)) + var(--undo-slip-space, 0px));
	}
</style>
