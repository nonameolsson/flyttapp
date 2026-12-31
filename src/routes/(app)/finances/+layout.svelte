<script lang="ts">
	import UsSections from '#lib/us/UsSections.svelte';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();
</script>

<UsSections>
	{@render children()}
</UsSections>
