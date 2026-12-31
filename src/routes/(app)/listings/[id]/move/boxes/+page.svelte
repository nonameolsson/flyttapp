<script lang="ts">
	import BoxesPage from './BoxesPage.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<!-- The page itself is a component, as it also opens from the phone without reception
     (src/lib/no-page/NoPage.svelte). -->
<BoxesPage {data} />
