<script lang="ts">
	/**
	 * The links from a home to Google's maps and Street View (spec 7.8), with what
	 * to know before the tap: the app cannot tell whether there are pictures.
	 */
	import { externalMapUrl, streetViewUrl } from '#lib/map/pins.ts';
	import { m } from '#lib/paraglide/messages.js';

	let {
		home,
		streetOnly = false
	}: {
		home: Parameters<typeof externalMapUrl>[0];
		/** Leaves out the maps app, where the page has a map of its own. */
		streetOnly?: boolean;
	} = $props();

	const id = $props.id();
	let mapUrl = $derived(streetOnly ? null : externalMapUrl(home));
	let streetUrl = $derived(streetViewUrl(home));
</script>

<!-- eslint-disable svelte/no-navigation-without-resolve -- outside sites -->
{#if mapUrl || streetUrl}
	<p class="links">
		{#if mapUrl}
			<a href={mapUrl} target="_blank" rel="noopener noreferrer">
				<span>
					{m.listing_map_open()} <span aria-hidden="true">↗</span>
					<span class="visually-hidden">{m.rent_compare_scb_new_tab()}</span>
				</span>
			</a>
		{/if}
		{#if streetUrl}
			<a href={streetUrl} target="_blank" rel="noopener noreferrer" aria-describedby="{id}-note">
				<span>
					{m.listing_street_view()} <span aria-hidden="true">↗</span>
					<span class="visually-hidden">{m.rent_compare_scb_new_tab()}</span>
				</span>
			</a>
		{/if}
	</p>
{/if}
{#if streetUrl}
	<p class="muted small note" id="{id}-note">
		{#if home.position_looked_up}{m.listing_street_view_estimated()}{/if}
		{m.listing_street_view_note()}
	</p>
{/if}

<style>
	/* Two links on a line, on a line each where there is little room: the gap
	   keeps them apart also when large text wraps inside a link. */
	.links {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem 1.25rem;
		margin: 0.6rem 0 0;
	}

	.links a {
		display: inline-flex;
		align-items: center;
		min-height: 2.75rem;
	}

	.note {
		margin: 0;
	}
</style>
