<script lang="ts">
	// What the household marked and wrote during the viewing (spec 7.15), folded
	// above the rating: the numbers at a glance, the words one tap away.
	import { textLanguage } from '#lib/listings/language.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { markLabel, type ViewingItem, type ViewingMark } from '#lib/viewing.ts';

	import PhotoGrid, { type GridPhoto } from '#lib/viewing/PhotoGrid.svelte';

	let {
		items,
		photos,
		title,
		language
	}: {
		items: ViewingItem[];
		photos: GridPhoto[];
		/** The home's name, for the photos at full size. */
		title: string;
		language: 'sv' | 'en';
	} = $props();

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

{#if items.length + photos.length > 0}
	<details>
		<summary>
			<span>
				{m.viewing_findings()}
				{#if summary}<span class="counts small muted">{summary}</span>{/if}
			</span>
		</summary>
		<dl>
			{#each items as item (item.item)}
				<div>
					<dt lang={item.own ? textLanguage(item.text, language) : undefined}>{item.text}</dt>
					<dd>
						{#if item.mark}<strong>{markLabel[item.mark]()}</strong>{/if}
						{#if item.answer}<span class="answer">{item.answer}</span>{/if}
					</dd>
				</div>
			{/each}
		</dl>
		{#if photos.length > 0}
			<div class="photos"><PhotoGrid {photos} {title} /></div>
		{/if}
	</details>
{/if}

<style>
	details {
		margin-bottom: 0.9rem;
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
