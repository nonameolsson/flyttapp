<script lang="ts">
	// The recap of the move (spec 7.19, issue #436): which photos are on the page, a look through
	// them before anyone else sees it, and the link.
	import { onMount, tick, untrack } from 'svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import { copyText } from '#lib/copy.ts';
	import { listingName } from '#lib/listings/labels.ts';
	import { MAX_RECAP_GREETING, numbersSay } from '#lib/move-recap.ts';
	import { confirmed, kept } from '#lib/optimistic/optimistic.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { formatQueueDate, todayIn } from '#lib/queues.ts';
	import Recap from '#lib/recap/Recap.svelte';
	import type { RecapPhoto } from '#lib/supabase/database.types.ts';
	import type { GridPhoto } from '#lib/viewing/photo.ts';
	import PhotoStage from '#lib/viewing/PhotoStage.svelte';
	import PhotoTile from '#lib/viewing/PhotoTile.svelte';
	import type { PageProps } from './$types';
	import '#lib/finance/finance.css';

	let { data, form }: PageProps = $props();

	const photosUrl = $derived(
		resolve('/(app)/listings/[id]/move/memories', { id: data.listing.id })
	);
	const url = (photo: string) =>
		resolve('/(app)/listings/[id]/move/memories/photos/[photo]', { id: data.listing.id, photo });
	const date = (iso: string) =>
		formatQueueDate(todayIn('Europe/Stockholm', new Date(iso)), data.language);
	const recap = $derived(data.recap);

	/** What was wrong has been changed since. */
	let corrected = $state(false);
	const problem = $derived(form && 'problem' in form && !corrected ? form.problem : null);

	// Read once: the page's data comes again after a save, and must not undo what is chosen.
	const first = untrack(() => (form && 'values' in form ? form.values : null) ?? null);
	const picked = new SvelteSet<string>(
		untrack(() => first?.photos ?? data.recap?.photo_ids ?? data.photos.map(({ id }) => id))
	);
	let draft = $state(
		untrack(() => ({
			cover: first?.cover ?? data.recap?.cover_id ?? null,
			greeting: first?.greeting ?? data.recap?.greeting ?? '',
			language: first?.language ?? data.recap?.language ?? data.language,
			numbers: first?.numbers ?? data.recap?.show_numbers ?? true
		}))
	);
	let checked = $state(false);
	/** Those that are still there, in order. */
	const shown = $derived(data.photos.filter(({ id }) => picked.has(id)));
	const cover = $derived((shown.find(({ id }) => id === draft.cover) ?? shown[0])?.id ?? null);
	const figures = $derived(numbersSay(data.numbers, data.language));
	const notIn = $derived(
		recap ? data.photos.filter(({ id }) => !recap.photo_ids.includes(id)).length : 0
	);

	function change(id: string, on: boolean) {
		if (on) picked.add(id);
		else picked.delete(id);
		corrected = true;
	}
	function all(on: boolean) {
		for (const { id } of data.photos) change(id, on);
	}

	const tile = (photo: RecapPhoto): GridPhoto => ({
		id: photo.id,
		item: null,
		src: url(photo.id),
		small: `${url(photo.id)}?size=small`,
		caption: photo.time === null ? m.memories_no_time() : m.recap_photo_at({ time: photo.time })
	});
	const tiles = $derived(data.photos.map(tile));
	let stage = $state<{ open: (id: string, opener: HTMLElement) => void }>();
	let grid = $state<HTMLElement>();

	/** The form is folded while the link works, and never folds over what went wrong in it. */
	let changing = $state(untrack(() => problem !== null));
	let looking = $state(false);
	let busy = $state(false);
	let said = $state('');
	let done = $state<'made' | 'changed' | null>(null);
	const toLink = () =>
		void tick().then(() => {
			const title = document.getElementById('link-title') ?? document.getElementById('page-title');
			title?.focus({ preventScroll: true });
			title?.scrollIntoView({ block: 'start' });
		});
	/** Whether the page was there before this save. */
	let was = false;
	const saving = kept({
		reset: false,
		navigate: false,
		lost: m.summary_link_create_lost,
		settled: () => (busy = false),
		after: (type) => {
			corrected = false;
			if (type !== 'success') {
				const at = { photos: 'pick', gone: 'pick', greeting: 'greeting', checked: 'checked' };
				void tick().then(() =>
					document.getElementById((problem && at[problem as keyof typeof at]) || 'save')?.focus()
				);
				return;
			}
			done = was ? 'changed' : 'made';
			said = was ? m.recap_link_changed() : m.recap_link_ready();
			changing = looking = checked = false;
			toLink();
		}
	});
	const ending = kept({
		navigate: false,
		lost: m.recap_link_off_lost,
		after: (type) => {
			if (type !== 'success') return;
			said = m.recap_link_is_off();
			done = null;
			toLink();
		}
	});
	const extending = kept({
		navigate: false,
		after: (type) => {
			if (type === 'success' && data.recap)
				said = m.recap_link_extended({ date: date(data.recap.expires_at) });
		}
	});

	let canShare = $state(false);
	onMount(() => (canShare = 'share' in navigator));
	let copied = $state<boolean | null>(null);
	let field = $state<HTMLInputElement>();
	async function copy(text: string) {
		copied = await copyText(text);
		if (copied) setTimeout(() => (copied &&= null), 2500);
		else field?.select();
	}
	async function share(link: NonNullable<typeof recap>) {
		try {
			await navigator.share({
				title: m.memories_title({}, { locale: link.language }),
				url: link.url
			});
		} catch {
			// Closed without sharing.
		}
	}
</script>

<svelte:head>
	<title>{m.recap_share()} · {listingName(data.listing)} · {m.app_name()}</title>
</svelte:head>

<p class="back"><a class="tap" href={photosUrl}>← {m.memories_title()}</a></p>
<h1>{m.recap_share()}</h1>
<p class="muted">{m.recap_share_lead({ days: data.days })} {m.recap_hides()}</p>

<!-- Said aloud: the button's new label alone is not announced. -->
<p class="visually-hidden" role="status">{copied ? m.summary_link_copied() : said}</p>

{#if recap}
	<section class="card" aria-labelledby="link-title">
		<div class="share-link-head">
			<h2 id="link-title" tabindex="-1">{m.recap_link_title()}</h2>
			<span class="stamp" class:good={recap.active}>
				{recap.active ? m.summary_link_active() : m.summary_link_expired()}
			</span>
		</div>
		{#if done && recap.active}
			<p class="success">{done === 'made' ? m.recap_link_ready() : m.recap_link_changed()}</p>
		{/if}
		<p>
			{(recap.active ? m.recap_link_until : m.recap_link_ended)({ date: date(recap.expires_at) })}
			{recap.views === 0
				? m.summary_link_views_none()
				: recap.views === 1
					? m.summary_link_views_one()
					: m.summary_link_views({
							count: recap.views
						})}{#if recap.viewed_at}, {m.summary_link_last_view({
					date: date(recap.viewed_at)
				})}{/if}.
		</p>
		{#if recap.active}
			<div class="share-link-url">
				<label class="visually-hidden" for="url">{m.recap_link_field()}</label>
				<input id="url" class="url" value={recap.url} readonly bind:this={field} />
			</div>
			{#if copied === false}<p class="small" role="alert">{m.model_copy_refused()}</p>{/if}
			<div class="actions">
				{#if canShare}
					<button type="button" onclick={() => share(recap)}>{m.summary_link_share()}</button>
				{/if}
				<button type="button" class:secondary={canShare} onclick={() => copy(recap.url)}>
					{copied ? m.summary_link_copied() : m.summary_link_copy()}
				</button>
				<!-- eslint-disable svelte/no-navigation-without-resolve -- the full share URL -->
				<a class="tap" href={recap.url} target="_blank" rel="noopener">{m.summary_link_open()}</a>
				<!-- eslint-enable svelte/no-navigation-without-resolve -->
			</div>
			<p>
				<a
					class="tap"
					href="{resolve('/(app)/listings/[id]/move/helpers', {
						id: data.listing.id
					})}?message=thanks#messages-title"
				>
					{m.recap_thanks_link()}
				</a>
			</p>
		{/if}
		{#if notIn > 0 && !done}
			<p>{notIn === 1 ? m.recap_left_one() : m.recap_left({ count: notIn })}</p>
		{/if}
		<div class="actions">
			{#if recap.endsSoon}
				<form method="POST" action="?/extend" use:enhance={extending}>
					<button type="submit" class="secondary">
						{recap.active ? m.recap_link_extend() : m.recap_link_extend_again()}
					</button>
				</form>{/if}
			<form
				method="POST"
				action="?/off"
				use:enhance={confirmed(() => m.shortlist_revoke_confirm(), ending)}
			>
				<button type="submit" class="danger">{m.recap_link_off()}</button>
			</form>
		</div>
		{#if form && 'linkFailed' in form}<p class="error" role="alert">{m.error_generic()}</p>{/if}
		<details bind:open={changing}>
			<summary>{m.recap_change()}</summary>
			{@render page()}
		</details>
	</section>
{:else if data.photos.length === 0}
	<section class="card">
		<p>{m.recap_none()}</p>
		<a class="button secondary" href={photosUrl}>{m.recap_to_photos()}</a>
	</section>
{:else}
	<section class="card" aria-labelledby="page-title">
		<h2 id="page-title" tabindex="-1">{m.recap_new()}</h2>
		{@render page()}
	</section>
{/if}

{#snippet page()}
	<form
		class="page"
		method="POST"
		action="?/save"
		use:enhance={(input) => {
			busy = true;
			was = recap !== null;
			return saving(input);
		}}
	>
		{#each shown as { id } (id)}<input type="hidden" name="photo" value={id} />{/each}
		<input type="hidden" name="cover" value={cover ?? ''} />

		<div role="group" aria-labelledby="pick">
			<div class="head">
				<h3 id="pick" tabindex="-1">{m.recap_pick()}</h3>
				<button
					type="button"
					class="link tap"
					onclick={() => all(shown.length < data.photos.length)}
				>
					{shown.length < data.photos.length ? m.recap_pick_all() : m.recap_pick_none()}
				</button>
			</div>
			<p class="muted small" role="status">
				{m.recap_picked({ count: shown.length, total: data.photos.length })}
			</p>
			{#if problem === 'photos' || problem === 'gone'}
				<p class="field-error" role="alert">
					{problem === 'gone' ? m.recap_error_photos_gone() : m.recap_error_photos()}
				</p>
			{/if}
			<ul class="pick" bind:this={grid}>
				{#each tiles as photo, i (photo.id)}
					{@const words = { n: i + 1, total: tiles.length, caption: photo.caption }}
					<li class:out={!picked.has(photo.id)}>
						<PhotoTile
							{photo}
							label={m.viewing_photo_open(words)}
							onopen={(id: string, opener: HTMLElement) => stage?.open(id, opener)}
						/>
						<label>
							<input
								type="checkbox"
								checked={picked.has(photo.id)}
								aria-label={m.recap_pick_photo(words)}
								onchange={(event) => change(photo.id, event.currentTarget.checked)}
							/>
						</label>
					</li>
				{/each}
			</ul>
		</div>

		{#if shown.length > 1}
			<fieldset class="plain">
				<legend>{m.recap_cover()}</legend>
				<div class="covers">
					{#each shown as { id }, i (id)}
						<label>
							<input
								type="radio"
								name="cover-pick"
								value={id}
								checked={cover === id}
								aria-label={m.recap_cover_photo({ n: i + 1, total: shown.length })}
								onchange={() => (draft.cover = id)}
							/>
							<img src="{url(id)}?size=small" alt="" loading="lazy" />
						</label>
					{/each}
				</div>
			</fieldset>
		{/if}

		<div class="field">
			<label for="greeting">{m.shortlist_greeting()}</label>
			<textarea
				id="greeting"
				name="greeting"
				rows="2"
				maxlength={MAX_RECAP_GREETING}
				bind:value={draft.greeting}
				oninput={() => (corrected = true)}
				aria-describedby="greeting-hint{problem === 'greeting' ? ' greeting-error' : ''}"
				aria-invalid={problem === 'greeting' ? true : undefined}></textarea>
			<p class="muted small" id="greeting-hint">{m.recap_greeting_hint()}</p>
			{#if problem === 'greeting'}
				<p class="field-error" id="greeting-error" role="alert">{m.recap_error_greeting()}</p>
			{/if}
		</div>

		{#if figures.length > 0}
			<div>
				<label class="switch">
					<input
						type="checkbox"
						name="numbers"
						bind:checked={draft.numbers}
						aria-describedby="numbers-hint"
					/>
					{m.recap_show_numbers()}
				</label>
				<p class="muted small" id="numbers-hint">
					{m.recap_show_numbers_hint({
						numbers: figures.map(({ figure, what }) => `${figure} ${what}`).join(', ')
					})}
				</p>
			</div>
		{:else if draft.numbers}<input type="hidden" name="numbers" value="on" />{/if}

		<div class="field">
			<label for="language">{m.shortlist_language()}</label>
			<select id="language" name="language" bind:value={draft.language}>
				<option value="sv">{m.language_sv()}</option>
				<option value="en">{m.language_en()}</option>
			</select>
		</div>

		<details bind:open={looking}>
			<summary>{m.recap_see()}</summary>
			{#if looking}
				<div class="preview" lang={draft.language}>
					<p class="preview-name">{m.memories_title({}, { locale: draft.language })}</p>
					<Recap
						photos={shown}
						coverId={cover}
						numbers={draft.numbers ? data.numbers : null}
						greeting={draft.greeting.trim()}
						locale={draft.language}
						title={m.memories_title({}, { locale: draft.language })}
						{url}
					/>
				</div>
			{/if}
		</details>

		<div class="check">
			<h3>{m.recap_check_title()}</h3>
			<ul>
				<li>{m.recap_check_people()}</li>
				<li>{m.recap_check_home()}</li>
			</ul>
			<label class="switch">
				<input
					id="checked"
					type="checkbox"
					name="checked"
					required
					bind:checked
					onchange={() => (corrected = true)}
				/>
				{m.recap_checked()}
			</label>
			{#if problem === 'checked'}
				<p class="field-error" role="alert">{m.recap_error_checked()}</p>
			{/if}
		</div>

		{#if problem === 'failed'}<p class="error" role="alert">{m.error_generic()}</p>{/if}
		<div>
			<button id="save" type="submit" disabled={busy}>
				{recap ? m.recap_save() : m.recap_create()}
			</button>
		</div>
	</form>
{/snippet}

<PhotoStage bind:this={stage} photos={tiles} title={m.recap_pick()} within={grid}>
	{#snippet action(photo: GridPhoto)}
		<label class="in">
			<input
				type="checkbox"
				checked={picked.has(photo.id)}
				onchange={(event) => change(photo.id, event.currentTarget.checked)}
			/>
			{m.recap_on_page()}
		</label>
	{/snippet}
</PhotoStage>

<style>
	h2:focus,
	h3:focus {
		outline: none;
	}

	.page {
		display: grid;
		gap: 1.25rem;
		min-width: 0;
	}

	.page > * {
		min-width: 0;
	}

	details > .page {
		margin-top: 1rem;
	}

	.head,
	.actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem 1rem;
	}

	.head {
		justify-content: space-between;
	}

	.switch + p {
		margin: 0;
	}

	.head + p {
		margin-block: 0 0.5rem;
	}

	.head h3,
	.check h3 {
		margin: 0;
	}

	.actions {
		margin-block: 0.75rem;
	}

	.pick,
	.covers {
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.pick {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(min(6rem, 45%), 1fr));
		gap: 0.4rem;
	}

	.pick li {
		position: relative;
		margin: 0;
	}

	.pick .out :global(img) {
		opacity: 0.35;
	}

	/* The whole corner takes the tap; the rest of the photo opens it. */
	.pick label {
		position: absolute;
		inset: 0 0 auto auto;
		display: grid;
		place-items: center;
		width: 2.75rem;
		height: 2.75rem;
		cursor: pointer;
	}

	input[type='checkbox'] {
		flex: none;
		width: 1.35rem;
		height: 1.35rem;
		margin: 0;
	}

	.covers {
		display: flex;
		gap: 0.4rem;
		overflow-x: auto;
		/* Room for the focus ring, which the scrolling would cut off. */
		margin-inline: -0.3rem;
		padding: 0.3rem;
	}

	.covers label {
		position: relative;
		flex: 0 0 4.5rem;
		cursor: pointer;
	}

	.covers input {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		margin: 0;
		opacity: 0;
		cursor: pointer;
	}

	.covers img {
		display: block;
		width: 100%;
		aspect-ratio: 1;
		object-fit: cover;
		border: 3px solid transparent;
		border-radius: var(--radius);
	}

	.covers input:checked + img {
		border-color: var(--color-accent);
	}

	.covers input:focus-visible + img {
		outline: 3px solid var(--color-focus, currentColor);
		outline-offset: 1px;
	}

	.switch,
	.in {
		display: flex;
		align-items: center;
		gap: 0.6rem;
		min-height: 2.75rem;
	}

	.check ul {
		margin: 0.5rem 0;
		padding-inline-start: 1.25rem;
	}

	.preview {
		margin-top: 0.75rem;
	}

	.preview-name {
		font-weight: 700;
	}
</style>
