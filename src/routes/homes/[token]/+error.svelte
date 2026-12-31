<script lang="ts">
	import { page } from '$app/state';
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
	<!-- eslint-disable svelte/no-navigation-without-resolve -- the current address -->
	<p><a class="button" href={page.url.pathname} data-sveltekit-reload>{m.error_retry()}</a></p>
	<!-- eslint-enable svelte/no-navigation-without-resolve -->
</main>
