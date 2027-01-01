<script lang="ts">
	// On the page the member came to when the form of a new home was left: what was
	// typed is kept on this device. It goes by itself; the form says it again.
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { m } from '#lib/paraglide/messages.js';
	import { draftKept } from './draft-kept.svelte.ts';

	const SHOWN_MS = 10_000;
	let held = $state(false);

	$effect(() => {
		if (!draftKept.shown || held) return;
		const timer = setTimeout(draftKept.close, SHOWN_MS);
		return () => clearTimeout(timer);
	});

	// On to another page: it was about the one just left.
	let saidOn = '';
	$effect(() => {
		const { pathname } = page.url;
		if (!draftKept.shown) saidOn = '';
		else if (pathname === resolve('/(app)/listings/new')) return;
		else if (!saidOn) saidOn = pathname;
		else if (saidOn !== pathname) draftKept.close();
	});
</script>

{#if draftKept.shown && page.url.pathname !== resolve('/(app)/listings/new')}
	<div
		class="undo-slip"
		role="status"
		onpointerenter={() => (held = true)}
		onpointerleave={() => (held = false)}
		onfocusin={() => (held = true)}
		onfocusout={() => (held = false)}
	>
		<span class="undo-text">{m.new_listing_draft_kept()}</span>
		<a class="link" href={resolve('/(app)/listings/new')}>{m.new_listing_draft_continue()}</a>
		<button
			type="button"
			class="link close"
			aria-label={m.feed_notice_close()}
			onclick={draftKept.close}
		>
			<svg class="search-chip-x" viewBox="0 0 12 12" aria-hidden="true">
				<path d="M3 3l6 6M9 3l-6 6" />
			</svg>
		</button>
	</div>
{/if}
