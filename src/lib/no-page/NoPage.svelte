<!-- What the service worker shows when a page does not come: /offline and /slow. -->
<script lang="ts">
	import { onMount, type Component } from 'svelte';
	import { resolve } from '$app/paths';
	import { dayAt, dayCopy, dayTicksKey, type DayCopy } from '#lib/day-screen.ts';
	import HouseKey from '#lib/theme/HouseKey.svelte';
	import { boxesAt, boxesCopy, hasKeptBoxes, type BoxesCopy } from '#lib/moving-boxes.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { todayIn } from '#lib/queues.ts';
	import { arePhotosKept } from '#lib/viewing/kept-photos.ts';
	import { isViewingKept, viewingAt } from '#lib/viewing.ts';

	type Message = (inputs: Record<string, never>, options?: { locale?: 'sv' | 'en' }) => string;
	/** `slow`: the page is late rather than out of reach, and opens when it comes. */
	let { title, body, slow = false }: { title: Message; body: Message; slow?: boolean } = $props();

	/** At a viewing's address: what became of what the member noted there. */
	let noted = $state.raw<Message | null>(null);

	/** The moving boxes as this phone last saw them, shown in place of their page (spec 7.19). */
	let boxes = $state.raw<{
		Page: Component<{ data: BoxesCopy; keptAt: number }>;
		data: BoxesCopy;
		keptAt: number;
	} | null>(null);
	/** Anywhere else, the way to them. */
	let boxesUrl = $state<string | null>(null);

	/** Moving day as this phone last saw it, and the way to it from anywhere else. */
	let day = $state.raw<{
		Page: Component<{ data: DayCopy; keptAt: number }>;
		data: DayCopy;
		keptAt: number;
	} | null>(null);
	let dayUrl = $state<string | null>(null);

	async function openDay(): Promise<boolean> {
		try {
			const home = dayAt(location.pathname);
			const kept = dayCopy(localStorage, home, todayIn('Europe/Stockholm'));
			if (!kept) return false;
			const { copy, at } = kept;
			if (!home) {
				dayUrl = resolve('/(app)/listings/[id]/move/day', { id: copy.listing.id });
				if (localStorage.getItem(dayTicksKey(copy.userId, copy.listing.id)))
					noted ??= m.offline_day_kept;
				return false;
			}
			const page = await import('../../routes/(app)/listings/[id]/move/day/DayPage.svelte');
			day = { Page: page.default, data: copy, keptAt: at };
			return true;
		} catch {
			// Storage off, or the app's files are not on the phone.
			return false;
		}
	}

	async function openBoxes(): Promise<boolean> {
		try {
			const home = boxesAt(location.pathname);
			const kept = boxesCopy(localStorage, home);
			if (!kept) return false;
			const { copy, at } = kept;
			if (!home) {
				boxesUrl = resolve('/(app)/listings/[id]/move/boxes', { id: copy.listing.id });
				if (hasKeptBoxes(localStorage, copy.userId, copy.listing.id))
					noted ??= m.offline_boxes_kept;
				return false;
			}
			const page = await import('../../routes/(app)/listings/[id]/move/boxes/BoxesPage.svelte');
			boxes = { Page: page.default, data: copy, keptAt: at };
			return true;
		} catch {
			// Storage off, or the app's files are not on the phone.
			return false;
		}
	}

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

		// Reload by itself when the connection comes back, unless something is being ticked off.
		const waited = Promise.all([openDay(), openBoxes()]).then((shown) => shown.includes(true));
		const back = () => void waited.then((shown) => !shown && retry());
		addEventListener('online', back);

		// The service worker still waits for the page and says when it has come.
		if (slow) {
			const channel = new MessageChannel();
			channel.port1.onmessage = back;
			navigator.serviceWorker?.controller?.postMessage(
				{ type: 'page-awaited', url: location.href },
				[channel.port2]
			);
		}
		return () => removeEventListener('online', back);
	});
</script>

<svelte:head>
	<title>{title({})} · {m.app_name()}</title>
	<meta name="robots" content="noindex" />
</svelte:head>

{#if day}
	<main>
		<day.Page data={day.data} keptAt={day.keptAt} />
	</main>
{:else if boxes}
	<main>
		<boxes.Page data={boxes.data} keptAt={boxes.keptAt} />
	</main>
{:else}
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
			{#if dayUrl}
				<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved in `openDay` -->
				<a class="button" href={dayUrl} data-sveltekit-reload>
					{m.offline_day_open({}, { locale: 'sv' })} · {m.offline_day_open({}, { locale: 'en' })}
				</a>
			{/if}
			{#if boxesUrl}
				<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved in `openBoxes` -->
				<a class="button secondary" href={boxesUrl} data-sveltekit-reload>
					{m.offline_boxes_open({}, { locale: 'sv' })} · {m.offline_boxes_open(
						{},
						{ locale: 'en' }
					)}
				</a>
			{/if}
			<div>
				<button type="button" class:secondary={dayUrl} onclick={retry} aria-disabled={trying}>
					{retryText({}, { locale: 'sv' })} · {retryText({}, { locale: 'en' })}
				</button>
			</div>
		</div>
	</main>
{/if}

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
