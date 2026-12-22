<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import type { Autosave } from './autosave.svelte.ts';

	let {
		save,
		idle = m.autosave_idle(),
		saved = m.autosave_saved(),
		invalid = m.autosave_invalid()
	}: {
		save: Autosave;
		/** Shown before anything has been saved in this visit. */
		idle?: string;
		/** Shown after a save. */
		saved?: string;
		/** Shown when the server rejected a field; the field itself says why. */
		invalid?: string;
	} = $props();
</script>

<!-- One quiet line that says where the last change stands; only trouble asks for action. -->
<p class="save-status {save.status}" role="status">
	{#if save.status === 'saving'}
		{m.autosave_saving()}
	{:else if save.status === 'saved'}
		{saved}
	{:else if save.status === 'invalid'}
		{invalid}
	{:else if save.status === 'failed'}
		{m.autosave_failed()}
		<button type="button" class="link" onclick={() => save.save()}>{m.autosave_retry()}</button>
	{:else}
		{idle}
	{/if}
</p>

<style>
	.save-status {
		min-height: 1.5em;
	}
	.saved {
		color: var(--color-success);
	}
	.invalid,
	.failed {
		color: var(--color-error);
	}
	.failed button {
		margin-left: 0.25rem;
		font: inherit;
	}
</style>
