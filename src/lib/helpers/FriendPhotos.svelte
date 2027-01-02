<script lang="ts">
	// Photos that a friend sends to who moves (issue #436, spec 7.19), on the helpers' page.
	// What is picked waits on the phone until it has arrived, and can be removed here.
	import { onMount, tick, untrack } from 'svelte';
	import { resolve } from '$app/paths';
	import { MAX_FRIEND_PHOTOS } from '#lib/memories.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { Language } from '#lib/supabase/database.types.ts';
	import { dropKeptPhotos } from '#lib/viewing/kept-photos.ts';
	import { PhotoQueue } from '#lib/viewing/photo-queue.svelte.ts';
	import { takenAt } from '#lib/viewing/taken.ts';

	let {
		token,
		open,
		sent,
		leads = false,
		locale
	}: {
		token: string;
		/** The link takes photos now; otherwise only what has been sent shows. */
		open: boolean;
		/** What this browser has sent before, by id. */
		sent: readonly string[];
		/** After the move the photos are what the page is for, and the page's heading is theirs. */
		leads?: boolean;
		/** The link's language; without one, the browser's. */
		locale?: Language;
	} = $props();
	const options = $derived(locale ? { locale } : undefined);

	// A link's page is never another link's.
	const queue = untrack(
		() =>
			new PhotoQueue<{ id: string }>({
				userId: 'friend',
				listingId: token,
				scope: 'friend',
				url: (photo) => resolve('/helpers/[token]/photos/[photo]', { token, photo }),
				takenAt,
				onsaved: ({ id }) => (arrived = [...arrived, id])
			})
	);
	let arrived = $state<string[]>([]);
	let removed = $state<string[]>([]);
	let removing = $state<string | null>(null);
	onMount(() => {
		// Nobody signs out here, which is when the app clears what is kept.
		void dropKeptPhotos('old').catch(() => {});
		return queue.start();
	});

	const url = (photo: string) => resolve('/helpers/[token]/photos/[photo]', { token, photo });
	const there = $derived([...new Set([...sent, ...arrived])].filter((id) => !removed.includes(id)));
	const photos = $derived([
		...there.map((id) => ({
			id,
			small: queue.local[id]?.small ?? `${url(id)}?size=small`,
			waits: false
		})),
		...queue.waiting
			.filter(({ id }) => !there.includes(id))
			.map(({ id }) => ({ id, small: queue.local[id].small, waits: true }))
	]);
	const takes = $derived(open && !queue.refused);
	const space = $derived(MAX_FRIEND_PHOTOS - photos.length - queue.preparing);

	let input = $state<HTMLInputElement>();
	let add = $state<HTMLButtonElement>();
	/** What came of the last thing done here. */
	let problem = $state('');
	/** That a photo could not be removed is no longer true once there is a connection again. */
	let removeFailed = $state(false);
	/** Without a picture, until there is a connection again. */
	let missing = $state<string[]>([]);
	function online() {
		missing = [];
		if (removeFailed) problem = '';
		removeFailed = false;
	}
	let said = $state('');

	async function picked(field: HTMLInputElement) {
		const files = [...(field.files ?? [])];
		// Emptied, so that the same photo can be picked again.
		field.value = '';
		if (files.length === 0) return;
		problem = '';
		const fit = files.slice(0, Math.max(0, space));
		const unreadable = await queue.add(fit, null);
		problem = [
			unreadable > 0 && m.friend_photos_unreadable({ count: unreadable }, options),
			fit.length < files.length &&
				m.friend_photos_left_out({ count: files.length - fit.length }, options)
		]
			.filter(Boolean)
			.join(' ');
	}

	async function remove(id: string, at: number) {
		problem = said = '';
		removeFailed = false;
		removing = id;
		const done = await queue.remove(id);
		removing = null;
		if (!done) {
			problem = m.friend_photos_remove_failed({}, options);
			removeFailed = true;
			return;
		}
		removed = [...removed, id];
		said = m.friend_photos_removed({}, options);
		await tick();
		// The next one's button takes the keyboard's place, or what is left when there is none.
		const buttons = list?.querySelectorAll<HTMLButtonElement>('button');
		(
			buttons?.[Math.min(at, buttons.length - 1)] ??
			add ??
			document.getElementById('photos-title')
		)?.focus({ preventScroll: true });
	}
	let list = $state<HTMLUListElement>();

	const progress = $derived(
		queue.refused
			? queue.lost === 1
				? m.friend_photos_lost_one({}, options)
				: m.friend_photos_lost({ count: queue.lost }, options)
			: queue.full
				? m.friend_photos_full({}, options)
				: queue.count > 0
					? queue.failed
						? queue.answered
							? m.friend_photos_again({}, options)
							: m.friend_photos_waiting({}, options)
						: m.friend_photos_sending(
								{ n: queue.sent + 1, total: queue.sent + queue.count },
								options
							)
					: there.length === 1
						? m.friend_photos_sent_one({}, options)
						: there.length > 1
							? m.friend_photos_sent({ count: there.length }, options)
							: ''
	);
</script>

<svelte:window ononline={online} />

{#if takes || photos.length > 0 || queue.refused}
	<section aria-labelledby="photos-title" class:leads>
		{#if !leads}
			<h2 id="photos-title" tabindex="-1">{m.friend_photos_title({}, options)}</h2>
		{/if}
		{#if takes}
			<p>{m.friend_photos_lead({}, options)}</p>
			<input
				type="file"
				accept="image/*"
				multiple
				hidden
				bind:this={input}
				onchange={(event) => picked(event.currentTarget)}
			/>
			{#if space > 0}
				<button
					type="button"
					class={photos.length > 0 ? 'secondary' : undefined}
					bind:this={add}
					onclick={() => input?.click()}
				>
					{photos.length > 0 ? m.friend_photos_more({}, options) : m.friend_photos_add({}, options)}
				</button>
			{:else}
				<p>{m.friend_photos_most({ max: MAX_FRIEND_PHOTOS }, options)}</p>
			{/if}
		{/if}
		<p class="state" role="status">{progress}</p>
		{#if problem}<p class="error" role="alert">{problem}</p>{/if}
		<p class="visually-hidden" role="status">{said}</p>
		{#if photos.length > 0}
			<details>
				<summary>{m.friend_photos_yours({ count: photos.length }, options)}</summary>
				<ul bind:this={list}>
					{#each photos as { id, small, waits }, i (id)}
						<li>
							{#if missing.includes(id)}
								<p class="missing">{m.viewing_photo_tile_failed({}, options)}</p>
							{:else}
								<img
									src={small}
									alt={m.friend_photos_one({ n: i + 1 }, options)}
									width="120"
									height="120"
									loading="lazy"
									class:waits
									onerror={() => (missing = [...missing, id])}
								/>
							{/if}
							<button
								type="button"
								class="link"
								disabled={removing === id}
								aria-label={m.friend_photos_remove_one({ n: i + 1 }, options)}
								onclick={() => remove(id, i)}
							>
								{m.friend_photos_remove({}, options)}
							</button>
						</li>
					{/each}
				</ul>
			</details>
		{/if}
	</section>
{/if}

<style>
	section:not(.leads) {
		margin-top: 2rem;
	}

	h2:focus {
		outline: none;
	}

	.state {
		margin: 0.75rem 0 0;
	}

	.state:empty {
		margin: 0;
	}

	summary {
		min-height: 2.75rem;
		padding-block: 0.6rem;
	}

	ul {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(min(6rem, 45%), 1fr));
		gap: 0.75rem 0.5rem;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	img {
		display: block;
		width: 100%;
		height: auto;
		aspect-ratio: 1;
		object-fit: cover;
		border-radius: var(--radius);
	}

	/* No picture: the dashed frame of missing data, saying so. */
	.missing {
		display: grid;
		place-items: center;
		aspect-ratio: 1;
		margin: 0;
		padding: 0.25rem;
		border: 1px dashed var(--color-keyline);
		border-radius: var(--radius);
		color: var(--color-muted);
		font-size: 0.8rem;
		text-align: center;
		overflow-wrap: anywhere;
	}

	.waits {
		opacity: 0.55;
	}

	li button {
		min-width: 2.75rem;
		min-height: 2.75rem;
	}
</style>
