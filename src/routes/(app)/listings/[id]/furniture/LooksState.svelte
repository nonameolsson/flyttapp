<script lang="ts">
	import AiMark from '#lib/ai-work/AiMark.svelte';
	import AiWorking from '#lib/ai-work/AiWorking.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import type { RoomLooks } from './room-looks.svelte.ts';

	/**
	 * Under "Correct the drawing" (spec 7.21): where the floors, walls and kitchen in 3D come from,
	 * and the way to their correction, which is made beside the picture (`MaterialTools.svelte`).
	 */
	let { looks, onstart }: { looks: RoomLooks; onstart: () => void } = $props();

	const listed = (rooms: (string | { name: string })[]) =>
		new Intl.ListFormat(getLocale() === 'sv' ? 'sv-SE' : 'en-GB').format(
			rooms.map((room) => (typeof room === 'string' ? room : room.name))
		);
	const { sources } = $derived(looks);
	let status = $state<HTMLElement>();
	function askAgain() {
		void looks.ask();
		// The button goes away while AI looks.
		status?.focus({ preventScroll: true });
	}
</script>

<!-- Always here, so that a screen reader hears when AI is done. -->
<div role="status" tabindex="-1" bind:this={status}>
	{#if looks.corrected}
		<p class="muted small">
			{m.fit_look_yours({
				rooms: listed([
					...sources.corrected,
					...(sources.kitchen === 'corrected' ? [m.fit_look_worktop_name()] : [])
				])
			})}
		</p>
	{/if}
	{#if looks.read.status === 'busy'}
		<div class="muted small">
			<AiWorking text={m.fit_look_busy()} long />
		</div>
	{:else if looks.read.status === 'none' && looks.ai && looks.hasPhotos}
		<p class="muted small">{m.fit_look_waits()}</p>
	{:else if looks.read.status === 'done' && sources.read.length > 0}
		<p class="muted small">
			<AiMark />{m.fit_look_ai({ rooms: listed(sources.read) })}
			{#if sources.kitchen === 'read'}{m.fit_look_ai_kitchen()}{/if}
			{#if sources.kitchen === 'not drawn'}{m.fit_look_not_drawn()}{/if}
			{#if sources.noFloor.length > 0}
				{m.fit_look_no_floor({ rooms: listed(sources.noFloor) })}
			{/if}
			{#if sources.noWalls.length > 0}
				{m.fit_look_no_walls({ rooms: listed(sources.noWalls) })}
			{/if}
			{#if sources.unseen.length > 0}
				{m.fit_look_unseen({ rooms: listed(sources.unseen) })}
			{/if}
		</p>
	{:else if looks.read.status === 'done' && !looks.corrected}
		<p class="muted small">{m.fit_look_none()}</p>
	{:else if looks.read.status === 'failed' && looks.ai && sources.unseen.length > 0}
		<p class="muted small">{m.fit_look_failed()}</p>
	{:else if !looks.hasPhotos && !looks.corrected}
		<p class="muted small">{m.fit_look_no_photos()}</p>
	{/if}
</div>
{#if looks.ai && looks.read.status === 'failed' && looks.read.again && sources.unseen.length > 0}
	<button type="button" class="link tap" onclick={askAgain}><AiMark />{m.fit_look_again()}</button>
{/if}
<button type="button" class="link tap" onclick={onstart}>
	{sources.read.length > 0 || looks.corrected ? m.fit_look_correct() : m.fit_look_title_choose()}
</button>

<style>
	p {
		margin: 0;
	}

	div:focus {
		outline: none;
	}

	.link.tap {
		margin-block: 0;
	}
</style>
