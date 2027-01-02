<script lang="ts">
	// Photos of the move (spec 7.19, issue #436): what friends have sent, to keep or remove,
	// and under it what is kept, in the order of the day.
	import { onMount, tick, untrack } from 'svelte';
	import { browser } from '$app/env';
	import { resolve } from '$app/paths';
	import { freshOnReturn } from '#lib/instant/back-on-screen.ts';
	import { reloadPage } from '#lib/instant/instant.ts';
	import { formatShortDateTime, listingName } from '#lib/listings/labels.ts';
	import {
		leftOut,
		MAX_OWN_PHOTOS,
		newPhotos,
		notArrived,
		savedPhotos,
		type MovePhoto,
		type PhotoGroup
	} from '#lib/memories.ts';
	import { unread } from '#lib/notifications/unread.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { formatQueueDate } from '#lib/queues.ts';
	import type { GridPhoto } from '#lib/viewing/photo.ts';
	import PhotoGrid from '#lib/viewing/PhotoGrid.svelte';
	import { PhotoQueue } from '#lib/viewing/photo-queue.svelte.ts';
	import PhotoStage from '#lib/viewing/PhotoStage.svelte';
	import { focusPhoto, Removal } from '#lib/viewing/removal.svelte.ts';
	import { takenAt } from '#lib/viewing/taken.ts';
	import UndoSlip from '#lib/viewing/UndoSlip.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const inTab = $derived((browser ? unread.move : data.move)?.id === data.listing.id);
	const planUrl = $derived(
		inTab ? resolve('/(app)/move') : resolve('/(app)/listings/[id]/move', { id: data.listing.id })
	);
	const url = (photo: string) =>
		resolve('/(app)/listings/[id]/move/memories/photos/[photo]', { id: data.listing.id, photo });

	/** Sent from here since the page was loaded, saved here, and gone. */
	let added = $state<MovePhoto[]>([]);
	let keeping = $state<string[]>([]);
	let gone = $state<string[]>([]);
	const photos = $derived(
		[...data.photos, ...added.filter(({ id }) => !data.photos.some((photo) => photo.id === id))]
			.filter(({ id }) => !gone.includes(id) && !queue.hidden.includes(id))
			.map((photo) =>
				!photo.saved_at && keeping.includes(photo.id)
					? { ...photo, saved_at: photo.created_at }
					: photo
			)
	);

	// The page's home and member stay the same.
	const queue = untrack(
		() =>
			new PhotoQueue<MovePhoto>({
				userId: data.userId,
				listingId: data.listing.id,
				scope: 'move',
				url,
				takenAt,
				onsaved: (photo) => (added = [...added, photo])
			})
	);
	onMount(queue.start);
	onMount(freshOnReturn);
	const removal = new Removal<string>((id) =>
		queue.removeHidden(id, (done) => (gone = [...gone, done]))
	);

	const caption = ({ from_friend, uploaded_by, taken_at }: MovePhoto) => {
		const who = from_friend
			? m.memories_from_friend()
			: ((uploaded_by && data.members[uploaded_by]) ?? '');
		return [who, taken_at && formatShortDateTime(taken_at, data.timeZone)]
			.filter(Boolean)
			.join(', ');
	};
	const tile = (photo: MovePhoto): GridPhoto => ({
		id: photo.id,
		item: null,
		src: queue.local[photo.id]?.photo ?? url(photo.id),
		small: queue.local[photo.id]?.small ?? `${url(photo.id)}?size=small`,
		caption: caption(photo) || m.memories_no_time()
	});

	const groups = $derived(newPhotos(photos));
	const kept = $derived(savedPhotos(photos));
	/** Saved since the page was shared, so the friends don't see them. */
	const notShared = $derived(
		data.recap?.active ? kept.filter(({ id }) => !data.recap?.photos.includes(id)).length : 0
	);
	const badge = $derived(
		queue.failed || queue.full ? m.viewing_not_saved() : m.viewing_photo_on_its_way()
	);
	const keptTiles = $derived([
		...kept.map(tile),
		...queue.waiting
			.filter(({ id }) => !kept.some((photo) => photo.id === id) && !queue.hidden.includes(id))
			.map(({ id }) => ({
				id,
				item: null,
				src: queue.local[id].photo,
				small: queue.local[id].small,
				caption: badge,
				badge
			}))
	]);
	/** What is paged through: as the grid was when it was opened, so saving moves nothing. */
	let paging = $state<string[]>([]);
	const staged = $derived.by(() => {
		const all = new Map([...photos.map(tile), ...keptTiles].map((one) => [one.id, one]));
		return paging.flatMap((id) => all.get(id) ?? []);
	});
	let stage = $state<{ open: (id: string, opener: HTMLElement) => void }>();
	async function open(tiles: readonly GridPhoto[], id: string, opener: HTMLElement) {
		paging = tiles.map((one) => one.id);
		savedNow = [];
		savedLast = failedOn = null;
		await tick();
		stage?.open(id, opener);
	}

	const nameOf = (link: string | null) => {
		const found = link ? data.links[link] : null;
		if (!found) return m.memories_link_gone();
		return found.label ?? (found.language === 'sv' ? m.helpers_link_sv() : m.helpers_link_en());
	};

	let said = $state('');
	/** The photo whose saving failed while it was looked at: said there, as the page is behind it. */
	let failedOn = $state<string | null>(null);
	/** Saved since the viewer opened: their button stays, so a second tap hits nothing else. */
	let savedNow = $state<string[]>([]);
	/** The one the server has just saved, for a screen reader in the viewer. */
	let savedLast = $state<string | null>(null);
	/** What is done with a whole group, and what of it did not arrive, said beside its buttons. */
	let busy = $state<{ link: string | null; what: 'save' | 'remove' } | null>(null);
	let failed = $state<{ link: string | null; text: string } | null>(null);
	async function sort(ids: string[], what: 'save' | 'remove'): Promise<boolean> {
		try {
			const answer = await fetch(
				resolve('/(app)/listings/[id]/move/memories/photos', { id: data.listing.id }),
				{
					method: 'POST',
					headers: { accept: 'application/json', 'content-type': 'application/json' },
					body: JSON.stringify({ ids, what }),
					redirect: 'error'
				}
			);
			if (!answer.ok) throw new Error(`The server answered ${answer.status}`);
			return true;
		} catch {
			return false;
		}
	}
	/** One that is looked at: shown at the tap, and taken back when it did not arrive. */
	async function keep(id: string) {
		if (keeping.includes(id)) return;
		failedOn = savedLast = null;
		keeping = [...keeping, id];
		savedNow = [...savedNow, id];
		if (!(await sort([id], 'save'))) {
			keeping = keeping.filter((one) => one !== id);
			savedNow = savedNow.filter((one) => one !== id);
			failedOn = id;
			return;
		}
		savedLast = id;
		void reloadPage();
	}
	/** A whole group stays where it is until the server has answered. */
	async function sortAll({ link, photos: group }: PhotoGroup<MovePhoto>, what: 'save' | 'remove') {
		if (busy) return;
		if (what === 'remove' && !confirm(m.memories_remove_all_confirm({ count: group.length })))
			return;
		const ids = group.map(({ id }) => id);
		const one = ids.length === 1;
		failed = null;
		busy = { link, what };
		said = what === 'save' ? m.memories_saving() : m.memories_removing();
		const done = await sort(ids, what);
		busy = null;
		if (!done) {
			said = '';
			failed = {
				link,
				text: what === 'save' ? m.memories_save_failed() : m.memories_remove_failed()
			};
			return;
		}
		if (what === 'save') keeping = [...keeping, ...ids];
		else gone = [...gone, ...ids];
		said =
			what === 'save'
				? one
					? m.memories_saved_one()
					: m.memories_saved({ count: ids.length })
				: one
					? m.viewing_photo_removed()
					: m.memories_removed({ count: ids.length });
		toHeading();
		void reloadPage();
	}
	/** The button that was pressed is gone with its photos. */
	const toHeading = () =>
		void tick().then(() =>
			(document.getElementById('new-title') ?? document.getElementById('kept-title'))?.focus({
				preventScroll: true
			})
		);

	function hide(id: string) {
		queue.hide(id);
		removal.start(id);
	}
	function undo() {
		const last = removal.take();
		if (last) queue.restore(last);
		return last;
	}

	let input = $state<HTMLInputElement>();
	/** What did not come along of the last pick. */
	let pick = $state({ over: 0, unreadable: 0 });
	const problem = $derived(
		leftOut({
			over: pick.over,
			max: MAX_OWN_PHOTOS,
			unreadable: pick.unreadable + queue.unreadable
		})
	);
	const own = $derived(
		photos.filter(({ from_friend }) => !from_friend).length + queue.waiting.length + queue.preparing
	);
	async function picked(field: HTMLInputElement) {
		const files = [...(field.files ?? [])];
		// Emptied, so that the same photo can be picked again.
		field.value = '';
		if (files.length === 0) return;
		removal.settle();
		const fit = files.slice(0, Math.max(0, MAX_OWN_PHOTOS - own));
		// Said at once: making the photos small can take a while.
		pick = { over: files.length - fit.length, unreadable: 0 };
		queue.unreadable = 0;
		pick.unreadable = await queue.add(fit, null);
	}
	const shows = $derived(
		resolve('/(app)/listings/[id]/move/helpers/shows', { id: data.listing.id })
	);
	const helpers = $derived(resolve('/(app)/listings/[id]/move/helpers', { id: data.listing.id }));
	const day = (on: string) => formatQueueDate(on, data.language);
</script>

<svelte:head>
	<title>{m.memories_title()} · {listingName(data.listing)} · {m.app_name()}</title>
</svelte:head>

<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved in planUrl -->
<p class="back"><a class="tap" href={planUrl}>← {inTab ? m.nav_move() : m.move_title()}</a></p>
<h1>{m.memories_title()}</h1>
<p class="muted">
	{#if data.sending.state === 'now'}
		{m.memories_friends_now({ date: day(data.sending.until) })}
		<a class="tap" href="{shows}#photos">{m.memories_change()}</a>
	{:else if data.sending.state === 'ahead'}
		{m.memories_friends_ahead({ date: day(data.sending.from) })}
		<a class="tap" href="{shows}#photos">{m.memories_change()}</a>
	{:else if data.sending.state === 'off'}
		{m.memories_friends_off()}
		<a class="tap" href="{shows}#photos">{m.memories_turn_on()}</a>
	{:else if data.sending.state === 'none'}
		{m.memories_friends_none()}
		<a class="tap" href={helpers}>{m.memories_make_link()}</a>
	{:else}
		{m.memories_friends_over()}
	{/if}
</p>

<p class="visually-hidden" role="status">{said}</p>

<!-- Both texts in one place, so the button keeps its width and the next one its place. -->
{#snippet either(before: string, after: string, now: boolean)}
	<span class:off={now}>{before}</span>
	<span class:off={!now}>{after}</span>
{/snippet}

{#if groups.length > 0}
	<section class="card" aria-labelledby="new-title">
		<h2 id="new-title" tabindex="-1">{m.memories_new_title()}</h2>
		<p>
			{groups.length === 1 && groups[0].photos.length === 1
				? m.memories_new_body_one({ date: day(data.keptUntil) })
				: m.memories_new_body({ date: day(data.keptUntil) })}
		</p>
		{#each groups as group (group.link)}
			{@const tiles = group.photos.map(tile)}
			<div class="group">
				{#if groups.length > 1 || Object.keys(data.links).length > 1}<h3>
						{nameOf(group.link)}
					</h3>{/if}
				<PhotoGrid
					photos={tiles}
					onopen={(id: string, opener: HTMLElement) => open(tiles, id, opener)}
				/>
				<div class="actions">
					<button
						type="button"
						class="both"
						aria-disabled={busy !== null}
						onclick={() => sortAll(group, 'save')}
					>
						{@render either(
							group.photos.length === 1
								? m.memories_save()
								: m.memories_save_all({ count: group.photos.length }),
							m.memories_saving(),
							busy?.link === group.link && busy?.what === 'save'
						)}
					</button>
					<button
						type="button"
						class="secondary both"
						aria-disabled={busy !== null}
						onclick={() => sortAll(group, 'remove')}
					>
						{@render either(
							group.photos.length === 1 ? m.viewing_photo_remove() : m.memories_remove_all(),
							m.memories_removing(),
							busy?.link === group.link && busy?.what === 'remove'
						)}
					</button>
				</div>
				{#if failed?.link === group.link}<p class="error" role="alert">{failed.text}</p>{/if}
			</div>
		{/each}
	</section>
{/if}

<section class="card" aria-labelledby="kept-title">
	<h2 id="kept-title" tabindex="-1">{m.memories_kept_title()}</h2>
	{#if keptTiles.length === 0}
		<p>{m.memories_kept_none()}</p>
	{/if}
	<PhotoGrid
		photos={keptTiles}
		onopen={(id: string, opener: HTMLElement) => open(keptTiles, id, opener)}
	/>
	{#if kept.some(({ from_friend }) => from_friend)}
		<p class="muted small">{m.memories_take_back()}</p>
	{/if}
	<div class="actions">
		<button
			type="button"
			class={groups.length > 0 || keptTiles.length > 0 ? 'secondary' : undefined}
			disabled={own >= MAX_OWN_PHOTOS}
			onclick={() => input?.click()}
		>
			{m.memories_add()}
		</button>
	</div>
	<p role="status" class="progress">
		{#if queue.full}{m.memories_most({ max: MAX_OWN_PHOTOS })}
		{:else if queue.count > 0 && queue.failed}{notArrived({
				sent: queue.sent,
				waiting: queue.count,
				state: queue
			})}
		{:else if queue.count > 0}{m.viewing_photo_sending({
				n: queue.sent + 1,
				total: queue.sent + queue.count
			})}{/if}
	</p>
	{#if problem}<p class="error" role="alert">{problem}</p>{/if}
	{#if own >= MAX_OWN_PHOTOS && !queue.full}
		<p class="small">{m.memories_most({ max: MAX_OWN_PHOTOS })}</p>
	{/if}
	<input
		type="file"
		accept="image/*"
		multiple
		hidden
		bind:this={input}
		onchange={(event) => picked(event.currentTarget)}
	/>
</section>

{#if data.recap || kept.length > 0 || data.moved}
	<section class="card" aria-labelledby="share-title">
		<h2 id="share-title">{m.recap_share()}</h2>
		<p>
			{!data.recap
				? kept.length > 0
					? m.recap_row()
					: m.recap_none()
				: data.recap.active
					? m.recap_row_on({ date: day(data.recap.until) })
					: m.recap_row_ended()}
			{#if notShared > 0}
				{notShared === 1 ? m.recap_row_left_one() : m.recap_row_left({ count: notShared })}
			{/if}
		</p>
		<div class="actions">
			{#if data.recap || kept.length > 0}
				<a
					class="button"
					class:secondary={data.recap || groups.length > 0}
					href={resolve('/(app)/listings/[id]/move/memories/share', { id: data.listing.id })}
				>
					{data.recap ? m.recap_row_open() : m.recap_row_make()}
				</a>
			{/if}
		</div>
		{#if data.moved}
			<p>
				<a class="tap" href="{helpers}?message=thanks#messages-title">{m.recap_thanks_link()}</a>
			</p>
		{/if}
	</section>
{/if}

<PhotoStage
	bind:this={stage}
	photos={staged}
	title={m.memories_title()}
	onremove={hide}
	removed={removal.what}
	onundo={undo}
	onempty={toHeading}
	stayed={removal.stayed}
	problem={failedOn === null ? null : { id: failedOn, text: m.memories_save_failed() }}
>
	{#snippet action(photo: GridPhoto)}
		{@const row = photos.find(({ id }) => id === photo.id)}
		{#if row?.from_friend}
			{#if row.saved_at && !savedNow.includes(row.id)}
				<span class="done">{m.memories_is_saved()}</span>
			{:else}
				<button
					type="button"
					class="save both"
					aria-disabled={savedNow.includes(row.id)}
					onclick={() => keep(row.id)}
				>
					{@render either(m.memories_save(), m.memories_is_saved(), savedNow.includes(row.id))}
				</button>
			{/if}
		{/if}
		<span class="visually-hidden" role="status">
			{savedLast === photo.id ? m.memories_saved_one() : ''}
		</span>
	{/snippet}
</PhotoStage>

<UndoSlip
	{removal}
	text={() => m.viewing_photo_removed()}
	onundo={() => {
		const last = undo();
		if (last) void tick().then(() => focusPhoto(document.body, last));
	}}
/>

<style>
	h2:focus {
		outline: none;
	}

	.group + .group {
		margin-top: 1.5rem;
	}

	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		margin-top: 1rem;
	}

	.error {
		margin-top: 0.75rem;
	}

	#kept-title {
		margin-bottom: 1rem;
	}

	.both {
		display: inline-grid;
		place-items: center;
	}

	.both > span {
		grid-area: 1 / 1;
	}

	.both .off {
		visibility: hidden;
	}

	.actions [aria-disabled='true'] {
		opacity: 0.6;
		cursor: default;
	}

	.save[aria-disabled='true'] {
		background: var(--color-shell);
		border-color: transparent;
		color: var(--color-shell-text);
		cursor: default;
	}

	.progress:empty {
		display: none;
	}

	.done {
		font-weight: 700;
	}
</style>
