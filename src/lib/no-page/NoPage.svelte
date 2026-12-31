<!-- What the service worker shows when a page does not come: /offline and /slow. -->
<script lang="ts">
	import { onMount } from 'svelte';
	import HouseKey from '#lib/theme/HouseKey.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { arePhotosKept } from '#lib/viewing/kept-photos.ts';
	import { isViewingKept, viewingAt } from '#lib/viewing.ts';

	type Message = (inputs: Record<string, never>, options?: { locale?: 'sv' | 'en' }) => string;
	/** `slow`: the page is late rather than out of reach, and opens when it comes. */
	let { title, body, slow = false }: { title: Message; body: Message; slow?: boolean } = $props();

	/** At a viewing's address: what became of what the member noted there. */
	let noted = $state.raw<Message | null>(null);

	let trying = $state(false);
	const retryText = $derived(trying ? m.no_page_trying : m.error_retry);

	// Reloads the address the person was trying to open (the service worker answers it).
	function retry() {
		trying = true;
		location.reload();
	}

	// The page is built once and cached, so it can't know the person's language
	// or colour scheme: it shows both languages and reads the theme cookie here.
	onMount(() => {
		const theme = document.cookie.match(/(?:^|;\s*)theme=(lamp|door|dusk|navy)(?:;|$)/)?.[1];
		if (theme) document.documentElement.dataset.theme = theme;

		// The page is gone, but not the work: say where it is, or the member starts over.
		const viewing = viewingAt(location.pathname);
		if (viewing && !slow) {
			let isKept = false;
			try {
				isKept = isViewingKept(localStorage, viewing);
			} catch {
				// Storage off: nothing could be kept.
			}
			noted = isKept ? m.offline_viewing_kept : m.offline_viewing_saved;
			void arePhotosKept(viewing).then((kept) => {
				if (kept) noted = m.offline_viewing_kept;
			});
		}

		// Reload by itself when the connection comes back.
		addEventListener('online', retry);

		// The service worker still waits for the page and says when it has come.
		if (slow) {
			const channel = new MessageChannel();
			channel.port1.onmessage = retry;
			navigator.serviceWorker?.controller?.postMessage(
				{ type: 'page-awaited', url: location.href },
				[channel.port2]
			);
		}
		return () => removeEventListener('online', retry);
	});
</script>

<svelte:head>
	<title>{title({})} · {m.app_name()}</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<main class="narrow door">
	<h1>{m.app_name()}</h1>
	<div class="no-page">
		<HouseKey class="no-page-key" />
		<section lang="sv">
			<h2>{title({}, { locale: 'sv' })}</h2>
			<p>{body({}, { locale: 'sv' })}</p>
			{#if noted}<p><strong>{noted({}, { locale: 'sv' })}</strong></p>{/if}
		</section>
		<section lang="en">
			<h2>{title({}, { locale: 'en' })}</h2>
			<p>{body({}, { locale: 'en' })}</p>
			{#if noted}<p><strong>{noted({}, { locale: 'en' })}</strong></p>{/if}
		</section>
		<div>
			<button type="button" onclick={retry} aria-disabled={trying}>
				{retryText({}, { locale: 'sv' })} · {retryText({}, { locale: 'en' })}
			</button>
		</div>
	</div>
</main>

<style>
	.no-page {
		display: grid;
		gap: 1rem;
	}

	.no-page section {
		display: grid;
		gap: 0.25rem;
	}

	.no-page h2,
	.no-page p {
		margin: 0;
	}

	:global(.no-page-key) {
		width: 3rem;
		height: auto;
	}
</style>
