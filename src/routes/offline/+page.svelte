<script lang="ts">
	import { onMount } from 'svelte';
	import HouseKey from '#lib/theme/HouseKey.svelte';
	import { m } from '#lib/paraglide/messages.js';

	// The page is built once and cached, so it can't know the person's language
	// or colour scheme: it shows both languages and reads the theme cookie here.
	onMount(() => {
		const theme = document.cookie.match(/(?:^|;\s*)theme=(lamp|door|dusk|navy)(?:;|$)/)?.[1];
		if (theme) document.documentElement.dataset.theme = theme;

		// Reload by itself when the connection comes back.
		const reload = () => location.reload();
		addEventListener('online', reload);
		return () => removeEventListener('online', reload);
	});
</script>

<svelte:head>
	<title>{m.offline_page_title()} · {m.app_name()}</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<main class="narrow door">
	<h1>{m.app_name()}</h1>
	<div class="offline">
		<HouseKey class="offline-key" />
		<section lang="sv">
			<h2>{m.offline_page_title({}, { locale: 'sv' })}</h2>
			<p>{m.offline_page_body({}, { locale: 'sv' })}</p>
		</section>
		<section lang="en">
			<h2>{m.offline_page_title({}, { locale: 'en' })}</h2>
			<p>{m.offline_page_body({}, { locale: 'en' })}</p>
		</section>
		<div>
			<!-- Reloads the address the person was trying to open (the service worker answers it). -->
			<button type="button" onclick={() => location.reload()}>
				{m.error_retry({}, { locale: 'sv' })} · {m.error_retry({}, { locale: 'en' })}
			</button>
		</div>
	</div>
</main>

<style>
	.offline {
		display: grid;
		gap: 1rem;
	}

	.offline section {
		display: grid;
		gap: 0.25rem;
	}

	.offline h2,
	.offline p {
		margin: 0;
	}

	:global(.offline-key) {
		width: 3rem;
		height: auto;
	}
</style>
