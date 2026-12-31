<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
</script>

<!-- For someone without an account: the app's own error page offers a way in and
     a way to sign out, which lead them nowhere. -->
<svelte:head>
	<title>{m.shared_error_title()}</title>
	<meta name="robots" content="noindex, nofollow" />
	<meta name="referrer" content="no-referrer" />
</svelte:head>

<main class="narrow">
	<h1>{m.shared_error_title()}</h1>
	<p>{m.shared_error_body()}</p>
	<p><a class="button" href="" data-sveltekit-reload>{m.error_retry()}</a></p>
</main>
