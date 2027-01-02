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
	{:else if name === 'search'}
		<!-- As the tab Hitta, which is away while this row shows. -->
		<circle cx="10.5" cy="10.5" r="6" />
		<path d="m15 15 4.75 4.75" />
	{:else if name === 'household'}
		<!-- Who lives in the home; the two people alone are the tab Vi. -->
		<path d="M4 10.75 12 4l8 6.75M5.75 9.5v10h12.5v-10M8.5 19.5a3.5 3.5 0 0 1 7 0" />
		<circle cx="12" cy="12.25" r="2" />
	{:else if name === 'sofa'}
		<path
			d="M5.5 11V7.5a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2V11M3.5 12.5a1.75 1.75 0 0 1 3.5 0V14h10v-1.5a1.75 1.75 0 0 1 3.5 0V18h-17zM5.5 18v1.75M18.5 18v1.75"
		/>
	{:else if name === 'photo'}
		<path d="M4 5h16v14H4zM4 15.5l4.5-4.25 4 3.75 2.75-2.5L20 16.5" />
		<circle cx="15.25" cy="8.75" r="1.5" />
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
	{:else if name === 'calendar'}
		<!-- The plan's days; the ticked list is the tab På gång. -->
		<path d="M4 6h16v13.5H4zM4 10.25h16M8 3.75V7.5M16 3.75V7.5M8 14.75l2.5 2.25 5-4.25" />
	{:else if name === 'boxes'}
		<!-- Several, one on two; the single box is the tab Flytten. -->
		<path
			d="M7.75 4h8.5v7.5h-8.5zM3.5 11.5H12V19.5H3.5zM12 11.5h8.5V19.5H12zM12 4v2.5M7.75 11.5V14M16.25 11.5V14"
		/>
	{:else if name === 'bag'}
		<path d="M5.25 8h13.5l1 12H4.25zM8.5 10.75V7.5a3.5 3.5 0 0 1 7 0v3.25" />
	{:else if name === 'link'}
		<path
			d="M10 14a4 4 0 0 0 5.7 0l3-3A4 4 0 0 0 13 5.3l-1.2 1.2M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1.2-1.2"
		/>
	{:else if name === 'helper'}
		<!-- One more person; two beside each other are the tab Vi. -->
		<circle cx="9.5" cy="8.25" r="3.25" />
		<path d="M3.5 19.5a6 6 0 0 1 12 0M18 7.5v6M15 10.5h6" />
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
	{:else if name === 'map'}
		<path d="M3.5 6.5 9 4l6 2.5L20.5 4v13.5L15 20l-6-2.5L3.5 20zM9 4v13.5M15 6.5V20" />
	{:else if name === 'columns'}
		<!-- Two homes side by side. -->
		<path
			d="M3.5 4.5h7v15h-7zM13.5 4.5h7v15h-7zM5.75 8.5h2.5M5.75 12h2.5M15.75 8.5h2.5M15.75 12h2.5"
		/>
	{:else if name === 'chat'}
		<path d="M4 5h16v11h-8.5L7 19.75V16H4zM8 9h8M8 12.25h5" />
	{:else if name === 'letter'}
		<path d="M3.5 6h17v12.5h-17zM3.5 7l8.5 6.5L20.5 7" />
	{:else if name === 'grid'}
		<path d="M4 4h6.5v6.5H4zM13.5 4H20v6.5h-6.5zM4 13.5h6.5V20H4zM13.5 13.5H20V20h-6.5z" />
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
