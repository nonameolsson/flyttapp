<script lang="ts">
	// What the household marked and wrote during the viewing (spec 7.15), folded
	// above the rating: the numbers and a few photos at a glance, the words and
	// the rest of the photos, each with its check, one tap away.
	import { textLanguage } from '#lib/listings/language.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { itemLabel, markLabel, type ViewingItem, type ViewingMark } from '#lib/viewing.ts';
	import type { GridPhoto } from '#lib/viewing/photo.ts';
	import PhotoGrid from '#lib/viewing/PhotoGrid.svelte';
	import PhotoStage from '#lib/viewing/PhotoStage.svelte';
	import UnsentPhotos from '#lib/viewing/UnsentPhotos.svelte';

	let {
		listingId,
		userId,
		items,
		photos,
		title,
		language,
		onunsent
	}: {
		listingId: string;
		userId: string;
		items: ViewingItem[];
		photos: GridPhoto[];
		/** The home's name, for the photos at full size. */
		title: string;
		language: 'sv' | 'en';
		/** Photos from the viewing are still on this phone. */
		onunsent?: () => void;
	} = $props();

	let open = $state(false);
	let stage = $state<{ open: (id: string, opener: HTMLElement) => void }>();
	const openPhoto = (id: string, opener: HTMLElement) => stage?.open(id, opener);

	/** What was marked or answered, then checks that only have a photo. */
	let rows = $derived.by(() => {
		const noted = items.map(({ item, text, own, mark, answer }) => ({
			item,
			text,
			own,
			mark,
			answer
		}));
		for (const { item } of photos)
			if (item && !noted.some((row) => row.item === item)) {
				const text = itemLabel(item);
				noted.push({ item, text, own: text === item, mark: null, answer: '' });
			}
		return noted;
	});
	let ofHome = $derived(photos.filter((photo) => !photo.item));

	const markCount: Record<ViewingMark, (inputs: { count: number }) => string> = {
		good: m.viewing_count_good,
		fair: m.viewing_count_fair,
		poor: m.viewing_count_poor
	};

	let summary = $derived.by(() => {
		const marks = (['good', 'fair', 'poor'] as const).flatMap((mark) => {
			const count = items.filter((item) => item.mark === mark).length;
			return count > 0 ? [markCount[mark]({ count })] : [];
		});
		const answers = items.filter((item) => item.kind === 'question').length;
		if (answers === 1) marks.push(m.viewing_count_answers_one());
		else if (answers > 1) marks.push(m.viewing_count_answers({ count: answers }));
		if (photos.length === 1) marks.push(m.viewing_count_photos_one());
		else if (photos.length > 1) marks.push(m.viewing_count_photos({ count: photos.length }));
		return new Intl.ListFormat(getLocale(), { type: 'unit' }).format(marks);
	});
</script>

<div class="findings">
	{#if items.length + photos.length > 0}
		<details bind:open>
			<summary>
				<span>
					{m.viewing_findings()}
					{#if summary}<span class="counts small muted">{summary}</span>{/if}
				</span>
			</summary>
			<dl>
				{#each rows as row (row.item)}
					{@const own = photos.filter((photo) => photo.item === row.item)}
					<div>
						<dt lang={row.own ? textLanguage(row.text, language) : undefined}>{row.text}</dt>
						<dd>
							{#if row.mark}<strong>{markLabel[row.mark]()}</strong>{/if}
							{#if row.answer}<span class="answer">{row.answer}</span>{/if}
							{#if own.length > 0}
								<PhotoGrid photos={own} all={photos} layout="strip" onopen={openPhoto} />
							{/if}
						</dd>
					</div>
				{/each}
			</dl>
			{#if ofHome.length > 0}
				<div class="photos"><PhotoGrid photos={ofHome} all={photos} onopen={openPhoto} /></div>
			{/if}
		</details>
		{#if !open && photos.length > 0}
			<div class="preview">
				<PhotoGrid photos={photos.slice(0, 4)} all={photos} layout="preview" onopen={openPhoto} />
			</div>
		{/if}
		<PhotoStage bind:this={stage} {photos} {title} />
	{/if}
	<UnsentPhotos {listingId} {userId} shown={photos} onleft={onunsent} />
</div>

<style>
	.findings:has(p, details) {
		margin-bottom: 0.9rem;
	}

	details,
	.preview {
		padding-bottom: 0.35rem;
	}

	.findings:has(details) {
		padding-bottom: 0.35rem;
		border-bottom: 1px solid var(--color-border);
	}

	summary {
		display: flex;
		align-items: center;
		min-height: 2.75rem;
		cursor: pointer;
	}

	.counts {
		display: block;
		font-family: var(--font-body);
		font-weight: 400;
		letter-spacing: 0;
		text-transform: none;
	}

	dl {
		margin: 0;
	}

	dl div {
		padding-block: 0.4rem;
		border-top: 1px solid var(--color-border);
	}

	dt {
		font-size: 0.875rem;
		color: var(--color-muted);
	}

	dd {
		margin: 0;
		overflow-wrap: anywhere;
	}

	.photos {
		padding-block: 0.6rem;
		border-top: 1px solid var(--color-border);
	}

	.answer {
		display: block;
		white-space: pre-line;
	}
</style>
