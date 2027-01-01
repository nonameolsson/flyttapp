<script lang="ts" generics="T extends { id: string }">
	import { enhance } from '$app/forms';
	import type { SubmitFunction } from '$app/forms';
	import { m } from '#lib/paraglide/messages.js';

	/** What was just done to a moving task, for ten seconds, with the undo of a tick. */
	let {
		notice = $bindable(),
		submit
	}: {
		notice: {
			text: string;
			undo: T | null;
			/** The call before the one taken back, as `?/undoCall` reads it. */
			call?: Record<string, string>;
		} | null;
		/** Takes the tick back. */
		submit: SubmitFunction;
	} = $props();

	let held = $state(false);
	$effect(() => {
		if (!notice) {
			held = false;
			return;
		}
		if (held) return;
		const shown = notice;
		const timer = setTimeout(() => {
			if (notice === shown) notice = null;
		}, 10_000);
		return () => clearTimeout(timer);
	});
</script>

{#if notice}
	<div
		class="undo-slip"
		role="status"
		onpointerenter={() => (held = true)}
		onpointerleave={() => (held = false)}
		onfocusin={() => (held = true)}
		onfocusout={() => (held = false)}
	>
		<span class="undo-text">{notice.text}</span>
		{#if notice.undo}
			<form method="POST" action={notice.call ? '?/undoCall' : '?/done'} use:enhance={submit}>
				<input type="hidden" name="id" value={notice.undo.id} />
				{#each Object.entries(notice.call ?? { done: 'no' }) as [name, value] (name)}
					<input type="hidden" {name} {value} />
				{/each}
				<button type="submit" class="link">{m.feed_undo()}</button>
			</form>
		{/if}
		<button
			type="button"
			class="link close"
			aria-label={m.feed_notice_close()}
			onclick={() => (notice = null)}
		>
			<svg class="search-chip-x" viewBox="0 0 12 12" aria-hidden="true">
				<path d="M3 3l6 6M9 3l-6 6" />
			</svg>
		</button>
	</div>
{/if}
