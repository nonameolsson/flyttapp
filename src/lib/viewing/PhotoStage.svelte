<script lang="ts">
	// The viewing's photos at full size (spec 7.15), with what each one shows
	// and, on the checklist, a way to remove it. Where the photos are shown
	// small is up to the page: any tile opens this one.
	import { tick, type Snippet } from 'svelte';
	import PhotoViewer from '#lib/listings/PhotoViewer.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import type { GridPhoto } from '#lib/viewing/photo.ts';
	import { photoLanguage } from '#lib/viewing/language.ts';

	let {
		photos,
		title,
		onremove,
		removed = null,
		onundo,
		onempty,
		stayed = false,
		problem = null,
		within,
		action
	}: {
		photos: GridPhoto[];
		title: string;
		/** Leave out where photos are only shown. Takes the photo off the page at once. */
		onremove?: (id: string) => void;
		/** The photo that was just removed and can still be brought back. */
		removed?: string | null;
		onundo?: () => void;
		/** No photo is left to give the focus back to. */
		onempty?: () => void;
		/** A removal did not reach the server, so the photo is back (`Removal.stayed`). */
		stayed?: boolean;
		/** What went wrong with one photo, said while it is the one looked at. */
		problem?: { id: string; text: string } | null;
		/** Where the photos' tiles are, on a page that shows the same photo in two places. */
		within?: HTMLElement;
		/** What else can be done with the photo, before its removal. */
		action?: Snippet<[GridPhoto]>;
	} = $props();
	const language = photoLanguage();

	let viewer: { open: (at: number) => void; follow: (id: string) => void } | undefined = $state();
	let opener: HTMLElement | undefined;
	/** The last photo, removed here: the viewer closes as for any photo that is gone. */
	let removedHere: string | undefined;
	/** The other member removed the photo being looked at. */
	let gone = $state(false);

	export function open(id: string, from: HTMLElement) {
		const at = photos.findIndex((photo) => photo.id === id);
		if (at < 0) return;
		gone = false;
		opener = from;
		viewer?.open(at);
	}

	function remove(event: MouseEvent, photo: GridPhoto) {
		// The next photo comes up under the finger: a double tap must not take it too.
		if (event.detail > 1) return;
		const at = photos.indexOf(photo);
		const next = photos[at + 1] ?? photos[at - 1];
		if (next) viewer?.follow(next.id);
		else removedHere = photo.id;
		onremove?.(photo.id);
	}

	function undo() {
		if (removed) viewer?.follow(removed);
		onundo?.();
		// The button that was pressed is gone.
		void tick().then(() => removeButton?.focus({ preventScroll: true }));
	}

	let removeButton = $state<HTMLButtonElement>();
	let notes = $state<HTMLElement>();
	// With very large text the part under the photo scrolls, and this is at its top.
	$effect(() => {
		if (removed || stayed || problem) notes?.scrollIntoView({ block: 'nearest' });
	});

	/** A photo's tile on the page: the one that opened the viewer, if it is that photo's. */
	function tileOf(index: number): HTMLElement | null | undefined {
		const id = photos[index]?.id;
		if (id === undefined) return null;
		if (opener?.isConnected && opener.dataset.photo === id) return opener;
		return (within ?? document).querySelector<HTMLElement>(`[data-photo="${CSS.escape(id)}"]`);
	}

	/** Back to the photo that was shown last, where it was opened if it is there too. */
	function closed(index: number, goneId?: string) {
		gone = goneId !== undefined && goneId !== removedHere;
		const tile = tileOf(Math.min(index, photos.length - 1));
		if (tile) tile.focus();
		else if (opener?.isConnected) opener.focus();
		else onempty?.();
	}
</script>

<p class="small gone" role="status">{gone ? m.viewing_photo_gone({}, language()) : ''}</p>

<PhotoViewer
	bind:this={viewer}
	images={photos.map((photo) => photo.src)}
	ids={photos.map((photo) => photo.id)}
	{title}
	small={(index: number) => tileOf(index)?.querySelector('img')}
	onclose={closed}
>
	{#snippet context(index: number)}
		{@const photo = photos[index]}
		{#if photo}
			{#if onremove}
				<div class="notes" bind:this={notes}>
					<div class="undo" role="status">
						{#if removed}
							<span>{m.viewing_photo_removed({}, language())}</span>
							<button type="button" class="link" onclick={undo}>
								{m.feed_undo({}, language())}
							</button>
						{/if}
					</div>
					{#if stayed && !removed}
						<p role="alert">{m.viewing_photo_remove_failed({}, language())}</p>
					{/if}
					{#if problem?.id === photo.id}<p role="alert">{problem.text}</p>{/if}
				</div>
			{/if}
			<div class="context">
				<p>{photo.caption}</p>
				<div class="do">
					{@render action?.(photo)}
					{#if onremove}
						<button
							type="button"
							class="remove"
							bind:this={removeButton}
							onclick={(event) => remove(event, photo)}
						>
							{m.viewing_photo_remove({}, language())}
						</button>
					{/if}
				</div>
			</div>
		{/if}
	{/snippet}
</PhotoViewer>

<style>
	/* Out of the way but still there, so a screen reader hears it fill. */
	.gone:empty {
		position: absolute;
	}

	.context,
	.undo {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem 1rem;
	}

	.do {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem;
	}

	p {
		margin: 0;
	}

	/* What has just happened, above the buttons, which must not move under a thumb. It has
	   its row from the start, so the photo keeps its size. */
	.notes {
		display: grid;
		align-content: center;
		min-height: 2.75rem;
	}

	.undo {
		justify-content: flex-start;
	}

	.undo .link {
		min-height: 2.75rem;
		color: var(--color-shell-text);
		font-weight: 700;
	}

	.remove {
		min-height: 2.75rem;
		background: var(--color-shell);
		border: 1px solid var(--color-shell-muted);
		color: var(--color-shell-text);
	}

	@media (hover: hover) {
		.remove:hover {
			border-color: var(--color-shell-text);
		}
	}

	.remove:active {
		background: color-mix(in srgb, var(--color-shell-text) 18%, var(--color-shell));
	}
</style>
