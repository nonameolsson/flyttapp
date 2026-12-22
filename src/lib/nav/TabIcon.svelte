<script lang="ts" module>
	export type TabIconName = 'home' | 'search' | 'finances' | 'settings' | 'admin';
</script>

<script lang="ts">
	// The tabs' icons on a phone, drawn like the doorbell: one 1.75 stroke in 24x24.
	// The `moving` part answers once when its tab opens (app.css, icon-*).
	let { name }: { name: TabIconName } = $props();
</script>

<svg class="tab-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
	{#if name === 'home'}
		<path d="M4 11.25 12 4.5l8 6.75M6 9.75v9.75h12V9.75" />
		<path class="moving door" d="M10 19.5v-5.25h4v5.25" />
	{:else if name === 'search'}
		<!-- A sign on a map: what to look for, and where. -->
		<g class="moving pin">
			<path d="M12 20.5c-4-4.25-6-7.5-6-10.25a6 6 0 0 1 12 0c0 2.75-2 6-6 10.25Z" />
			<circle cx="12" cy="10.25" r="2.25" />
		</g>
	{:else if name === 'finances'}
		<path class="moving flap" d="M18 9.25v-4H6.25a2 2 0 0 0 0 4" />
		<path d="M6.25 9.25H19.5v10H6.25a2 2 0 0 1-2-2v-10" />
		<path d="M15.75 14.25h.01" stroke-width="2.5" />
	{:else if name === 'settings'}
		<path
			class="moving wheel"
			d="M10.4 6.05 10.75 3.5h2.5l.35 2.55 1.75.75 2.05-1.55 1.75 1.75-1.55 2.05.75 1.75 2.55.35v2.5l-2.55.35-.75 1.75 1.55 2.05-1.75 1.75-2.05-1.55-1.75.75-.35 2.55h-2.5l-.35-2.55-1.75-.75-2.05 1.55-1.75-1.75 1.55-2.05-.75-1.75-2.55-.35v-2.5l2.55-.35.75-1.75L4.85 7 6.6 5.25 8.65 6.8Z"
		/>
		<circle cx="12" cy="12.4" r="2.75" />
	{:else}
		<path d="M12 3.75 5.5 6v5.5c0 4 2.5 7 6.5 8.75 4-1.75 6.5-4.75 6.5-8.75V6Z" />
		<path class="moving tick" pathLength="1" d="m9.25 11.75 2 2 3.5-3.75" />
	{/if}
</svg>
