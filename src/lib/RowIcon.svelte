<script lang="ts">
	import type { RowIconName } from './row-icons.ts';

	/**
	 * What a row in a fixed menu is about: drawn like the tabs' icons, always beside
	 * the row's name and never instead of it. Every row of a group has one, or none has.
	 */
	let { name }: { name: RowIconName } = $props();
</script>

<svg class="row-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
	{#if name === 'person-card'}
		<rect x="3.5" y="5" width="17" height="14" rx="1.5" />
		<circle cx="8.75" cy="10.5" r="2" />
		<path d="M5.75 16a3 3 0 0 1 6 0M14.5 9.75h3.25M14.5 13.5h3.25" />
	{:else if name === 'document'}
		<path d="M6 3.5h8l4 4v13H6zM14 3.5v4h4M9 12h6M9 15.75h6" />
	{:else if name === 'people'}
		<circle cx="9.25" cy="8.75" r="3.25" />
		<path
			d="M3.75 19.25a5.5 5.5 0 0 1 11 0M15 5.75a3.25 3.25 0 0 1 0 6M17.25 14.4a5.5 5.5 0 0 1 3 4.85"
		/>
	{:else if name === 'sofa'}
		<path
			d="M5.5 11V7.5a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2V11M3.5 12.5a1.75 1.75 0 0 1 3.5 0V14h10v-1.5a1.75 1.75 0 0 1 3.5 0V18h-17zM5.5 18v1.75M18.5 18v1.75"
		/>
	{:else if name === 'pin'}
		<path d="M12 20.5s6.5-5.75 6.5-10.75a6.5 6.5 0 0 0-13 0c0 5 6.5 10.75 6.5 10.75z" />
		<circle cx="12" cy="9.75" r="2.25" />
	{:else if name === 'clock'}
		<circle cx="12" cy="12" r="8.25" />
		<path d="M12 7.25V12l3.25 2" />
	{:else if name === 'bell'}
		<path d="M6 16.5V11a6 6 0 0 1 12 0v5.5L19.5 18h-15zM10 20.5h4" />
	{:else if name === 'phone'}
		<rect x="7" y="3" width="10" height="18" rx="2" />
		<path d="M10.75 18h2.5" />
	{:else if name === 'person'}
		<circle cx="12" cy="8.5" r="3.75" />
		<path d="M5 20a7 7 0 0 1 14 0" />
	{:else if name === 'news'}
		<path
			d="M4 9.75v4.5h3l8.5 4V5.75L7 9.75zM18.25 9.5a3.5 3.5 0 0 1 0 5M8 14.75l1 4.75h2.5l-1-3.5"
		/>
	{:else if name === 'tools'}
		<path d="M4 7h9M18 7h2M4 17h2M11 17h9" />
		<circle cx="15.5" cy="7" r="2.5" />
		<circle cx="8.5" cy="17" r="2.5" />
	{:else if name === 'checklist'}
		<path d="m4 6.75 1.75 1.75L9 5M4 16.75l1.75 1.75L9 15M12.5 7H20M12.5 17H20" />
	{:else if name === 'box'}
		<path d="M4.75 9.5v9.75h14.5V9.5M9.75 13h4.5M3.5 5.25h17V9.5h-17z" />
	{:else if name === 'link'}
		<path
			d="M10 14a4 4 0 0 0 5.7 0l3-3A4 4 0 0 0 13 5.3l-1.2 1.2M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1.2-1.2"
		/>
	{:else if name === 'key'}
		<circle cx="8" cy="12" r="4.25" />
		<path d="M12.25 12h8.25v3.25M16.75 12v2.5" />
	{:else if name === 'home'}
		<path d="M4 11.25 12 4.5l8 6.75M6 9.75v9.75h12V9.75M10 19.5v-5h4v5" />
	{:else if name === 'money'}
		<rect x="3.5" y="6" width="17" height="12" rx="1.5" />
		<circle cx="12" cy="12" r="2.5" />
		<path d="M6.75 12h.01M17.25 12h.01" />
	{:else if name === 'shield'}
		<!-- Without a tick, which would say that the home has been checked. -->
		<path d="M12 3.5 5 6v5.5c0 4.25 2.9 7.4 7 9 4.1-1.6 7-4.75 7-9V6z" />
	{:else if name === 'eye'}
		<path d="M2.75 12S6 6.25 12 6.25 21.25 12 21.25 12 18 17.75 12 17.75 2.75 12 2.75 12z" />
		<circle cx="12" cy="12" r="2.5" />
	{/if}
</svg>

<style>
	.row-icon {
		flex: none;
		width: 1.5rem;
		height: 1.5rem;
		fill: none;
		stroke: currentColor;
		stroke-width: 1.75;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
</style>
