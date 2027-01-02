<script lang="ts">
	// Photos that a friend sends to who moves (issue #436, spec 7.19), on the helpers' page.
	// What is picked waits on the phone until it has arrived, and can be removed here.
	import { onMount, tick, untrack } from 'svelte';
	import { resolve } from '$app/paths';
	import { leftOut, MAX_FRIEND_PHOTOS, notArrived } from '#lib/memories.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { Language } from '#lib/supabase/database.types.ts';
	import { dropKeptPhotos } from '#lib/viewing/kept-photos.ts';
	import { setPhotoLanguage } from '#lib/viewing/language.ts';
	import type { GridPhoto } from '#lib/viewing/photo.ts';
	import PhotoGrid from '#lib/viewing/PhotoGrid.svelte';
	import { PhotoQueue } from '#lib/viewing/photo-queue.svelte.ts';
	import PhotoStage from '#lib/viewing/PhotoStage.svelte';
	import { focusPhoto, Removal } from '#lib/viewing/removal.svelte.ts';
	import { takenAt } from '#lib/viewing/taken.ts';
	import UndoSlip from '#lib/viewing/UndoSlip.svelte';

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
	onMount(() => {
		// Nobody signs out here, which is when the app clears what is kept.
		void dropKeptPhotos('old').catch(() => {});
		return queue.start();
	});
	const removal = new Removal<string>((id) =>
		queue.removeHidden(id, (done) => (removed = [...removed, done]))
	);
	setPhotoLanguage(() => locale);

	const url = (photo: string) => resolve('/helpers/[token]/photos/[photo]', { token, photo });
	const away = $derived([...removed, ...queue.hidden]);
	const there = $derived([...new Set([...sent, ...arrived])].filter((id) => !away.includes(id)));
	const waiting = $derived(
		queue.waiting.filter(({ id }) => !away.includes(id) && !there.includes(id))
	);
	const caption = $derived(m.friend_photos_caption({}, options));
	const badge = $derived(
		queue.failed || queue.full
			? m.friend_photos_not_sent({}, options)
			: m.viewing_photo_on_its_way({}, options)
	);
	const photos = $derived<GridPhoto[]>([
		...there.map((id) => ({
			id,
			item: null,
			src: queue.local[id]?.photo ?? url(id),
			small: queue.local[id]?.small ?? `${url(id)}?size=small`,
			caption
		})),
		...waiting.map(({ id }) => ({
			id,
			item: null,
			src: queue.local[id].photo,
			small: queue.local[id].small,
			caption: `${caption}. ${badge}`,
			badge
		}))
	]);
	const takes = $derived(open && !queue.refused);
	// A photo whose removal can still be undone keeps its place.
	const space = $derived(MAX_FRIEND_PHOTOS - photos.length - queue.preparing - queue.hidden.length);

	let input = $state<HTMLInputElement>();
	let add = $state<HTMLButtonElement>();
	let stage = $state<{ open: (id: string, opener: HTMLElement) => void }>();
	/** What did not come along of the last pick. */
	let pick = $state({ over: 0, unreadable: 0 });
	const problem = $derived(
		leftOut(
			{
				over: pick.over,
				max: MAX_FRIEND_PHOTOS,
				unreadable: pick.unreadable + queue.unreadable
			},
			options
		)
	);

	async function picked(field: HTMLInputElement) {
		const files = [...(field.files ?? [])];
		// Emptied, so that the same photo can be picked again.
		field.value = '';
		if (files.length === 0) return;
		const fit = files.slice(0, Math.max(0, space));
		// Said at once: making the photos small can take a while.
		pick = { over: files.length - fit.length, unreadable: 0 };
		queue.unreadable = 0;
		pick.unreadable = await queue.add(fit, null);
	}

	function hide(id: string) {
		queue.hide(id);
		removal.start(id);
	}
	function undo() {
		const last = removal.take();
		if (last) queue.restore(last);
		return last;
	}
	/** No photo is left to give the focus back to. */
	const toButton = () =>
		void tick().then(() =>
			(add ?? document.getElementById('photos-title'))?.focus({ preventScroll: true })
		);

	const progress = $derived.by(() => {
		if (queue.refused)
			return queue.lost === 1
				? m.friend_photos_lost_one({}, options)
				: m.friend_photos_lost({ count: queue.lost }, options);
		const left = waiting.length + queue.preparing;
		const late = notArrived({ sent: there.length, waiting: left, state: queue }, options);
		if (late) return late;
		if (left > 0)
			return m.friend_photos_sending(
				{ n: queue.sent + 1, total: queue.sent + queue.count },
				options
			);
		if (there.length === 0) return '';
		return there.length === 1
			? m.friend_photos_sent_one({}, options)
			: m.friend_photos_sent({ count: there.length }, options);
	});
</script>

<svelte:window ononline={() => (removal.stayed = false)} onpagehide={removal.settle} />

{#if takes || photos.length > 0 || queue.refused || removal.what !== null}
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
				<p class="muted small room">{m.friend_photos_room({ max: MAX_FRIEND_PHOTOS }, options)}</p>
			{:else}
				<p>{m.friend_photos_most({ max: MAX_FRIEND_PHOTOS }, options)}</p>
			{/if}
		{/if}
		<p class="state" role="status">{progress}</p>
		{#if problem}<p class="error" role="alert">{problem}</p>{/if}
		{#if photos.length > 0}
			<svelte:element this={leads ? 'h2' : 'h3'} class="yours">
				{m.friend_photos_yours({ count: photos.length }, options)}
			</svelte:element>
			<PhotoGrid
				{photos}
				latest
				onopen={(id: string, opener: HTMLElement) => stage?.open(id, opener)}
			/>
			<p class="muted small">{m.friend_photos_take_back({}, options)}</p>
		{/if}
		<PhotoStage
			bind:this={stage}
			{photos}
			title={m.friend_photos_title({}, options)}
			onremove={hide}
			removed={removal.what}
			onundo={undo}
			onempty={toButton}
			stayed={removal.stayed}
		/>
		<UndoSlip
			{removal}
			text={() => m.viewing_photo_removed({}, options)}
			onundo={() => {
				const last = undo();
				if (last) void tick().then(() => focusPhoto(document.body, last));
			}}
		/>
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

	.error {
		margin-top: 0.75rem;
	}

	.room {
		margin-top: 0.5rem;
	}

	.yours {
		margin-block: 1.25rem 0.75rem;
		font-size: 1rem;
	}
</style>
