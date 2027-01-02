<script lang="ts">
	// Small photos from a viewing (issue #193, spec 7.15): all of them in a
	// grid, a check's own in a strip on its row, or the first few as a preview.
	// PhotoStage shows the one that is tapped at full size.
	import type { GridPhoto } from '#lib/viewing/photo.ts';
	import PhotoTile from '#lib/viewing/PhotoTile.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { photoLanguage } from '#lib/viewing/language.ts';

	let {
		photos,
		all = photos,
		layout = 'grid',
		latest = false,
		onopen
	}: {
		photos: GridPhoto[];
		/** Every photo that can be paged to at full size, for each one's number. */
		all?: GridPhoto[];
		layout?: 'grid' | 'strip' | 'preview';
		/** A folded grid shows the last photos, where one just taken lands. */
		latest?: boolean;
		onopen: (id: string, opener: HTMLElement) => void;
	} = $props();
	const language = photoLanguage();

	/** Two rows on a phone: more would push away what comes after. */
	const FOLDED = 6;

	let unfolded = $state(false);
	let folds = $derived(layout === 'grid' && photos.length > FOLDED);
	let shown = $derived(
		!folds || unfolded ? photos : latest ? photos.slice(-FOLDED) : photos.slice(0, FOLDED)
	);
</script>

{#if photos.length > 0}
	<ul class={layout}>
		{#each shown as photo (photo.id)}
			<li>
				<PhotoTile
					{photo}
					label={m.viewing_photo_open(
						{
							n: all.findIndex(({ id }) => id === photo.id) + 1,
							total: all.length,
							caption: photo.caption
						},
						language()
					)}
					{onopen}
				/>
			</li>
		{/each}
	</ul>
	{#if folds}
		<button
			type="button"
			class="link tap"
			aria-expanded={unfolded}
			onclick={() => (unfolded = !unfolded)}
		>
			{unfolded
				? m.viewing_photos_fewer({}, language())
				: m.viewing_photos_all({ count: photos.length }, language())}
		</button>
	{/if}
{/if}

<style>
	ul {
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(min(6rem, 45%), 1fr));
		gap: 0.4rem;
	}

	.preview {
		display: grid;
		grid-template-columns: repeat(4, minmax(0, 6rem));
		gap: 0.4rem;
	}

	/* Clear of what is above and under it, which the thumb's room would lay it against. */
	button.link.tap {
		margin-block: 0;
	}

	/* One line whatever the number: the next check stays where it was. */
	.strip {
		display: flex;
		gap: 0.4rem;
		overflow-x: auto;
		/* Room for the focus ring, which the scrolling would cut off. */
		margin-inline: -0.3rem;
		padding: 0.3rem;
	}

	.strip li {
		flex: 0 0 4.5rem;
	}

	li {
		position: relative;
		margin: 0;
		padding: 0;
	}
</style>
