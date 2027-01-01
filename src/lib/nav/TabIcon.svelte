<script lang="ts">
	// The tabs' icons on a phone, drawn like the doorbell: one 1.75 stroke in 24x24.
	// The `moving` part answers once when its tab opens (app.css, icon-*).
	import type { Tab } from './tabs.ts';

	let { name }: { name: Tab } = $props();
</script>

<svg class="tab-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
	{#if name === 'move'}
		<!-- A moving box, its lid folding down. -->
		<path d="M4.75 9.5v9.75h14.5V9.5M9.75 13h4.5" />
		<path class="moving lid" d="M3.5 5.25h17V9.5h-17z" />
	{:else if name === 'find'}
		<g class="moving glass">
			<circle cx="10.5" cy="10.5" r="6" />
			<path d="m15 15 4.75 4.75" />
		</g>
	{:else if name === 'ongoing'}
		<!-- A list with one thing done. -->
		<path class="moving tick" pathLength="1" d="m4 6.75 1.75 1.75L9 5" />
		<path d="M12.5 7H20M12.5 12.25H20M12.5 17.5H20M5.25 12.25h2.5M5.25 17.5h2.5" />
	{:else}
		<!-- The two of a household. -->
		<path d="M3.75 19.25a5.5 5.5 0 0 1 11 0" />
		<circle cx="9.25" cy="8.75" r="3.25" />
		<path class="moving other" d="M15 5.75a3.25 3.25 0 0 1 0 6M17.25 14.4a5.5 5.5 0 0 1 3 4.85" />
	{/if}
</svg>
