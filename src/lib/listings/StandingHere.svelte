<script lang="ts">
	// "I'm standing here": the member's own position as the home's, for the map
	// and travel times (issue #195). Optional.
	import { m } from '#lib/paraglide/messages.js';
	import { formatNumber } from '#lib/listings/labels.ts';
	import type { StandingPosition } from '#lib/listings/position.svelte.ts';

	type Props = {
		position: StandingPosition;
		/** Runs when the member asks for the position. */
		onask?: () => void;
	};
	let { position, onask }: Props = $props();

	let positionButton = $state<HTMLButtonElement>();

	function ask() {
		onask?.();
		position.locate();
	}
</script>

<div class="standing-here">
	<div class="photo-buttons">
		<button
			type="button"
			class="secondary"
			bind:this={positionButton}
			aria-describedby="standing-here-status"
			aria-disabled={position.locating || undefined}
			onclick={() => {
				if (position.locating) return;
				if (position.here) position.clear();
				else ask();
			}}
		>
			{position.here ? m.new_listing_position_remove() : m.new_listing_position_button()}
		</button>
		{#if position.rough}
			<button
				type="button"
				class="secondary"
				onclick={() => {
					// This button goes away while the place is looked up again.
					positionButton?.focus();
					ask();
				}}
			>
				{m.new_listing_position_retry()}
			</button>
		{/if}
	</div>
	<p
		role="status"
		id="standing-here-status"
		class="small"
		class:muted={!position.problem && !position.rough}
		class:warning={position.problem || position.rough}
	>
		{#if position.locating}{m.new_listing_position_busy()}{:else if position.problem}{position.problem ===
			'denied'
				? m.new_listing_position_denied()
				: m.new_listing_position_unavailable()}
			{#if position.here}{m.new_listing_position_kept()}{/if}{:else if position.here && position.here.accuracy === null}{m.listing_edit_position_saved()}{:else if position.here}{(position.rough
				? m.new_listing_position_rough
				: m.new_listing_position_done)({
				meters: formatNumber(Math.max(1, Math.round(position.here.accuracy ?? 0)))
			})}{:else}{m.new_listing_position_hint()}{/if}
	</p>
</div>

<style>
	.standing-here {
		margin-bottom: 0.75rem;
	}

	.standing-here .small {
		margin-block: 0.4rem 0;
	}

	.photo-buttons {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
	}

	button[aria-disabled='true'] {
		border-style: dashed;
		cursor: default;
	}
</style>
