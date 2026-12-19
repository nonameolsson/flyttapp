<script lang="ts">
	import { resolve } from '$app/paths';
	import ErrorNotice from '#lib/error-page/ErrorNotice.svelte';
	import { m } from '#lib/paraglide/messages.js';
</script>

<!-- Inside the app's shell: the header and tabs stay, so every way on is still there. -->
<section class="card error-card">
	<ErrorNotice home={resolve('/(app)')} homeLabel={m.error_to_listings()} />
</section>

<style>
	.error-card {
		max-width: 32rem;
		padding: 1.25rem;
	}
</style>
