<script lang="ts">
	import { resolve } from '$app/paths';
	import ErrorNotice from '#lib/error-page/ErrorNotice.svelte';
	import { m } from '#lib/paraglide/messages.js';
</script>

<!-- Outside the app's shell (signed-out pages, or the shell itself failed to
     load): the front door, as on the sign-in pages. -->
<main class="narrow door">
	<h1>{m.app_name()}</h1>
	<ErrorNotice home={resolve('/(app)')} homeLabel={m.error_to_start()} heading="h2">
		{#snippet extra({ retry })}
			<!-- If the app keeps failing for this account, signing out is a way out. -->
			{#if retry}
				<form method="POST" action="/logout" class="inline sign-out">
					<button type="submit" class="link">{m.nav_sign_out()}</button>
				</form>
			{/if}
		{/snippet}
	</ErrorNotice>
</main>

<style>
	/* Clear of the door's handle below. */
	.sign-out {
		margin: 0 0 2rem;
	}
</style>
