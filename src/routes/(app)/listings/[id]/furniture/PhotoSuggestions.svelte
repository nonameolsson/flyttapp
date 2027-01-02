<script lang="ts">
	import { tick } from 'svelte';
	import AiMark from '#lib/ai-work/AiMark.svelte';
	import AiWorking from '#lib/ai-work/AiWorking.svelte';
	import ListingPhoto from '#lib/listings/ListingPhoto.svelte';
	import PhotoViewer from '#lib/listings/PhotoViewer.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { NEW_WINDOW_CM } from '#lib/plan-openings.ts';
	import { MAX_OWN_PHOTOS } from '#lib/plan-photos.ts';
	import type { Openings } from './openings.svelte.ts';
	import { land, type Open, type PlanPhotos } from './plan-photos.svelte.ts';
	import type { RoomPhoto } from './room-photos.svelte.ts';

	/**
	 * Photos compared with the plan while it is corrected (issue #403, spec 7.21): which photos, and
	 * then what they show that the plan does not, one at a time.
	 */
	let {
		photos,
		openings,
		all,
		onadjust,
		onmirror,
		turned = false
	}: {
		photos: PlanPhotos;
		openings: Openings;
		/** The ad's photos and the household's own, by key. */
		all: RoomPhoto[];
		/** The next tap on the drawing says where it is. */
		onadjust: () => void;
		onmirror: () => void;
		/** The drawing has just been mirrored, so what it has is to be compared anew. */
		turned?: boolean;
	} = $props();

	const own = $derived(all.filter(({ small }) => small !== null));
	const now = $derived(photos.now);
	const shown = $derived(all.find(({ key }) => key === now?.suggestion.photo) ?? null);

	const wall = $derived(now ? openings.nameOf(now.placed) : '');
	/** What is to be taken away has no place to put right. */
	const adjustable = $derived(
		now !== null && !['mirrored', 'window_extra', 'door_extra'].includes(now.placed.kind)
	);

	const words = $derived.by(() => {
		if (!now) return null;
		const { placed } = now;
		const photo = shown?.name ?? m.photos_gone();
		switch (placed.kind) {
			case 'window_missing':
				return {
					title: m.photos_window_missing(),
					text: m.photos_window_missing_text({ photo }),
					rough: m.photos_window_rough({ width: NEW_WINDOW_CM }),
					yes: m.photos_yes_add()
				};
			case 'door_missing':
				return {
					title: m.photos_door_missing(),
					text: m.photos_door_missing_text({ photo }),
					rough: m.photos_rough(),
					yes: m.photos_yes_add()
				};
			case 'window_extra':
				return {
					title: m.photos_window_extra(),
					text: m.photos_window_extra_text({ photo }),
					rough: '',
					yes: m.photos_yes_remove()
				};
			case 'door_extra':
				return {
					title: m.photos_door_extra(),
					text: m.photos_door_extra_text({ photo }),
					rough: '',
					yes: m.photos_yes_remove()
				};
			case 'balcony':
				return placed.balcony === null
					? {
							title: m.photos_balcony_missing(),
							text: m.photos_balcony_text({ photo }),
							rough: m.photos_rough(),
							yes: m.photos_yes_add()
						}
					: {
							title: m.photos_balcony_moved(),
							text: m.photos_balcony_text({ photo }),
							rough: m.photos_rough(),
							yes: m.photos_yes_move()
						};
			case 'mirrored':
				return {
					title: m.photos_mirrored(),
					text: m.photos_mirrored_text({ photo }),
					rough: openings.unsaved ? m.photos_mirrored_unsaved() : '',
					yes: m.photos_yes_mirror()
				};
		}
	});
	/** What came of it, once there is nothing more to ask. */
	const outcome = $derived.by(() => {
		if (photos.step === 'failed') return photos.again ? m.photos_failed() : m.photos_failed_last();
		if (photos.step !== 'done' || now) return '';
		if (photos.waiting && photos.left > 0) return m.photos_found({ count: photos.left });
		if (photos.hadAny && openings.unsaved) return m.photos_done_save();
		if (photos.hadAny) return m.photos_done();
		return photos.unsure ? m.photos_unsure() : m.photos_none();
	});

	let viewer = $state<{ open: (at: number) => void }>();
	let thumb = $state<HTMLButtonElement>();
	async function ask(source: 'ad' | 'own') {
		const answered = photos.ask(source);
		void land();
		await answered;
		// Whoever has gone on correcting by hand meanwhile is left alone, and nothing moves for them.
		if (photos.left === 0) photos.waiting = false;
		if (document.activeElement?.id === 'photos-title') show();
	}
	function show() {
		photos.waiting = false;
		void land();
	}
	function pick() {
		photos.step = 'picking';
		void land();
	}
	let sources = $state<HTMLElement>();
	function cancel() {
		photos.cancel();
		void tick().then(() => sources?.querySelector('button')?.focus());
	}
	function yes(open: Open) {
		if (open.placed.kind === 'mirrored') return onmirror();
		if (photos.yes(open)) void land();
	}
	function adjust(open: Open) {
		if (photos.yes(open, true)) onadjust();
	}
	function no(open: Open) {
		// What to do about a no that is not saved stands below, where it may be out of sight.
		void photos.no(open).then(() => {
			if (photos.unsaved) void land();
		});
		void land();
	}
	function undoNo() {
		void photos.undoNo();
		void land();
	}
</script>

<section aria-labelledby={now ? 'photos-question' : 'photos-title'}>
	{#if !now}
		<!-- What came of it is read with it, when it is new here; otherwise the status says it. -->
		<h3
			id="photos-title"
			class="small-title"
			tabindex="-1"
			aria-describedby={photos.step === 'picking'
				? 'photos-sent'
				: photos.step === 'done'
					? 'photos-status'
					: undefined}
		>
			{photos.step === 'picking' ? m.photos_pick() : m.photos_title()}
		</h3>
	{/if}
	<div class="status" id="photos-status" role="status">
		{#if photos.step === 'asking'}
			<AiWorking
				text={photos.source === 'ad' ? m.photos_asking_ad() : m.photos_asking_own()}
				long={photos.source === 'ad'}
			/>
		{:else if outcome}
			<p class:error={photos.step === 'failed'}>{outcome}</p>
		{/if}
	</div>

	{#if now && words}
		<div class="asks">
			<div class="question">
				<div class="words">
					<h3 id="photos-question" class="small-title" tabindex="-1"><AiMark />{words.title}</h3>
					{#if wall}<p><strong>{wall}</strong></p>{/if}
					<p>{words.text}</p>
					{#if words.rough || photos.left > 1}
						<p class="muted small">
							{words.rough}
							{#if photos.left > 1}
								<span class="left">{m.photos_left({ count: photos.left - 1 })}</span>
							{/if}
						</p>
					{/if}
				</div>
				{#if shown}
					<button
						type="button"
						class="photo"
						aria-label={m.photos_enlarge({ photo: shown.name })}
						bind:this={thumb}
						onclick={() => viewer?.open(0)}
					>
						{#if shown.small}<img src={shown.small} alt="" />{:else}<ListingPhoto
								src={shown.src}
								first
							/>{/if}
						<svg viewBox="0 0 24 24" aria-hidden="true">
							<path d="M14 5h5v5M10 19H5v-5M19 5l-5.5 5.5M5 19l5.5-5.5" />
						</svg>
					</button>
				{/if}
			</div>
			<div class="buttons">
				<button type="button" class="secondary" onclick={() => yes(now)}>{words.yes}</button>
				<button type="button" class="secondary" onclick={() => no(now)}>{m.photos_no()}</button>
				{#if adjustable}
					<button type="button" class="link tap" onclick={() => adjust(now)}>
						{m.photos_adjust()}
					</button>
				{/if}
			</div>
		</div>
		{#if shown}
			<PhotoViewer
				bind:this={viewer}
				images={[shown.src]}
				title={shown.name}
				small={() => thumb?.querySelector('img')}
			/>
		{/if}
	{:else if photos.step === 'picking'}
		<p>{m.photos_pick_how({ max: MAX_OWN_PHOTOS })}</p>
		<p class="muted small" id="photos-sent">{m.photos_pick_sent()}</p>
		<ul>
			{#each own as { key, small, name } (key)}
				{@const isPicked = photos.picked.includes(key)}
				<li>
					<button
						type="button"
						class="photo"
						aria-pressed={isPicked}
						aria-label={name}
						disabled={photos.isFull && !isPicked}
						onclick={() => photos.pick(key)}
					>
						<img src={small} alt="" loading="lazy" />
						{#if isPicked}
							<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
						{/if}
					</button>
				</li>
			{/each}
		</ul>
		<div class="buttons">
			<button
				type="button"
				class="secondary"
				aria-describedby="photos-sent"
				disabled={photos.picked.length === 0}
				onclick={() => void ask('own')}
			>
				<AiMark />{photos.picked.length > 0
					? m.photos_compare({ count: photos.picked.length })
					: m.photos_compare_none()}
			</button>
			<button type="button" class="link tap" onclick={cancel}>{m.photos_pick_back()}</button>
		</div>
	{:else}
		{#if photos.step === 'idle'}
			<p class="muted small">{turned ? m.photos_turned() : m.photos_how()}</p>
		{/if}
		{#if photos.step === 'asking'}
			<div class="buttons">
				<button type="button" class="link tap" onclick={cancel}>{m.photos_stop()}</button>
			</div>
		{:else}
			<div class="buttons" bind:this={sources}>
				{#if photos.step === 'failed' && photos.again}
					<button type="button" class="secondary" onclick={() => void ask(photos.source)}>
						<AiMark />{m.photos_again()}
					</button>
				{/if}
				{#if photos.waiting && photos.left > 0}
					<button type="button" class="secondary" onclick={show}>{m.photos_show()}</button>
				{/if}
				{#if photos.canAskAd && (photos.step !== 'failed' || photos.source === 'own')}
					<button type="button" class="secondary" onclick={() => void ask('ad')}>
						<AiMark />{m.photos_ad()}
					</button>
				{/if}
				{#if photos.canAskOwn}
					<button type="button" class="secondary" onclick={pick}>{m.photos_own()}</button>
				{/if}
			</div>
		{/if}
	{/if}
	{#if photos.step === 'done' && photos.noes.length > 0 && (!now || photos.saidNo)}
		<p class="no">
			{#if !photos.unsaved}{m.photos_noes({ count: photos.noes.length })}{/if}
			<span role="status" class="error">{photos.unsaved ? m.photos_no_unsaved() : ''}</span>
			{#if photos.unsaved}
				<button type="button" class="link tap" onclick={() => void photos.saveNo()}>
					{m.photos_no_again()}
				</button>
			{/if}
			<button type="button" class="link tap" onclick={undoNo}>{m.photos_no_undo()}</button>
		</p>
	{/if}
</section>

<style>
	section,
	.asks {
		display: grid;
		gap: 0.5rem;
	}

	p,
	h3 {
		margin: 0;
	}

	.small-title {
		font-family: var(--font-body);
		font-size: 1rem;
		font-weight: 700;
		letter-spacing: 0;
		text-transform: none;
	}

	.asks {
		padding: 0.75rem;
		border: 1px solid var(--color-border);
		border-radius: var(--radius);
	}

	.status:not(:has(p)) {
		position: absolute;
	}

	h3 {
		/* Under the app's own bar at the top. */
		scroll-margin-top: 1rem;
	}

	h3:focus:not(:focus-visible) {
		outline: none;
	}

	.question {
		display: grid;
		grid-template-columns: min(6.5rem, 33%) minmax(0, 1fr);
		gap: 0.75rem;
		align-items: start;
	}

	/* The photo is beside the words, but comes after the question for the keyboard. */
	.question .photo {
		grid-area: 1 / 1;
	}

	.words {
		grid-column: 2;
		display: grid;
		gap: 0.35rem;
	}

	.photo {
		position: relative;
		display: block;
		width: 100%;
		min-height: 0;
		padding: 0;
		overflow: hidden;
		aspect-ratio: 4 / 3;
		border: 1px solid var(--color-border);
		background: var(--color-drawing);
	}

	.photo :global(img) {
		display: block;
		width: 100%;
		height: 100%;
		object-fit: cover;
	}

	.photo[aria-pressed='true'] {
		border-color: var(--color-accent);
		outline: 3px solid var(--color-accent);
		outline-offset: -3px;
	}

	.photo svg {
		position: absolute;
		right: 0.35rem;
		bottom: 0.35rem;
		padding: 0.2rem;
		width: 1.5rem;
		height: 1.5rem;
		border-radius: 50%;
		background: var(--color-accent);
		fill: none;
		stroke: var(--color-accent-text);
		stroke-width: 3;
	}

	ul {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(6.5rem, 1fr));
		gap: 0.5rem;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	li {
		margin: 0;
	}

	.buttons {
		display: flex;
		flex-wrap: wrap;
		gap: 0.25rem 0.75rem;
		align-items: center;
	}

	.link.tap {
		justify-self: start;
		margin-block: 0;
	}

	.left {
		white-space: nowrap;
	}

	.no {
		display: flex;
		flex-wrap: wrap;
		gap: 0 0.75rem;
		align-items: center;
	}
</style>
