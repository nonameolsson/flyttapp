<script lang="ts">
	/**
	 * Line drawings of the buttons the install and notification steps point
	 * at, so a step shows what to look for on screen. Decorative: the step's
	 * text always names the button too.
	 */
	import type { GlyphName } from './steps.ts';

	let { name }: { name: GlyphName } = $props();
</script>

<svg
	class="glyph"
	viewBox="0 0 24 24"
	width="24"
	height="24"
	aria-hidden="true"
	fill="none"
	stroke="currentColor"
	stroke-width="2"
	stroke-linecap="round"
	stroke-linejoin="round"
>
	{#if name === 'share'}
		<path d="M8.5 9.5H6v11h12v-11h-2.5" />
		<path d="M12 14.5V3" />
		<path d="M8 7l4-4 4 4" />
	{:else if name === 'more'}
		<circle cx="5" cy="12" r="1.2" fill="currentColor" />
		<circle cx="12" cy="12" r="1.2" fill="currentColor" />
		<circle cx="19" cy="12" r="1.2" fill="currentColor" />
	{:else if name === 'kebab'}
		<circle cx="12" cy="5" r="1.2" fill="currentColor" />
		<circle cx="12" cy="12" r="1.2" fill="currentColor" />
		<circle cx="12" cy="19" r="1.2" fill="currentColor" />
	{:else if name === 'menu'}
		<path d="M4 6h16M4 12h16M4 18h16" />
	{:else if name === 'add-home'}
		<rect x="4" y="4" width="16" height="16" rx="3" />
		<path d="M12 8.5v7M8.5 12h7" />
	{:else if name === 'toggle'}
		<rect x="2" y="7" width="20" height="10" rx="5" />
		<circle cx="17" cy="12" r="2.6" fill="currentColor" />
	{:else if name === 'install'}
		<rect x="3" y="4" width="18" height="13" rx="1.5" />
		<path d="M8 21h8" />
		<path d="M12 7.5v6M9 10.5l3 3 3-3" />
	{:else if name === 'site'}
		<path d="M4 7h10M18 7h2M4 17h2M10 17h10" />
		<circle cx="16" cy="7" r="2" />
		<circle cx="8" cy="17" r="2" />
	{:else if name === 'settings'}
		<circle cx="12" cy="12" r="3" />
		<path
			d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"
		/>
	{:else if name === 'open'}
		<rect x="5" y="5" width="14" height="14" rx="3" />
		<path d="M10 14l4-4M10.5 10H14v3.5" />
	{/if}
</svg>
