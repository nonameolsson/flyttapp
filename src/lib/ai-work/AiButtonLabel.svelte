<script lang="ts">
	import AiMark from './AiMark.svelte';

	/**
	 * What stands on a button that asks AI. Both texts hold the width, so the button keeps its size
	 * while AI works; only the one that shows is read out.
	 */
	let { working, idle, busy }: { working: boolean; idle: string; busy: string } = $props();
</script>

<span class="labels">
	<span class:off={working}><AiMark />{idle}</span>
	<span class:off={!working}><AiMark {working} />{busy}</span>
</span>

<style>
	.labels {
		display: inline-grid;
	}

	.labels > span {
		grid-area: 1 / 1;
	}

	.off {
		visibility: hidden;
	}
</style>
