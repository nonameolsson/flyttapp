<script lang="ts">
	// The recap of the move (spec 7.19, issue #436): which photos are on the page, a look through
	// them before anyone else sees it, and the link.
	import { onMount, tick, untrack } from 'svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import { formatLongDate } from '#lib/finance/summary.ts';
	import { copyText } from '#lib/copy.ts';
	import { reloadPage } from '#lib/instant/instant.ts';
	import {
		keepRecapDraft,
		parseRecapDraft,
		recapDraftKey,
		sameRecap,
		type RecapDraft
	} from '#lib/kept-recap.ts';
	import { listingName } from '#lib/listings/labels.ts';
	import { MAX_RECAP_GREETING, numbersSay, RECAP_DAYS } from '#lib/move-recap.ts';
	import { confirmed, kept } from '#lib/optimistic/optimistic.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { formatQueueDate, todayIn } from '#lib/queues.ts';
	import Recap from '#lib/recap/Recap.svelte';
	import type { Language, RecapPhoto } from '#lib/supabase/database.types.ts';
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

	/** What was wrong has been changed since, or was seen before anything was sent. */
	let corrected = $state(false);
	let seen = $state<'photos' | 'checked' | null>(null);
	const problem = $derived(seen ?? (form && 'problem' in form && !corrected ? form.problem : null));

	const thanks = (locale: Language) => m.invite_message_thanks({}, { locale });
	/** As it is saved; without a page, all photos and a thank-you to begin with. */
	const saved = $derived.by((): RecapDraft => {
		const photos = recap?.photo_ids ?? data.photos.map(({ id }) => id);
		const there = data.photos.filter(({ id }) => photos.includes(id));
		const language = recap?.language ?? data.language;
		return {
			photos: there.map(({ id }) => id),
			cover: (there.find(({ id }) => id === recap?.cover_id) ?? there[0])?.id ?? null,
			greeting: recap ? (recap.greeting ?? '') : thanks(language),
			language,
			numbers: recap?.show_numbers ?? true
		};
	});

	// Read once: the page's data comes again after a save, and must not undo what is chosen.
	const first = untrack(() => (form && 'values' in form ? form.values : null) ?? saved);
	const picked = new SvelteSet<string>(first.photos);
	let draft = $state({
		cover: first.cover,
		greeting: first.greeting,
		language: first.language,
		numbers: first.numbers
	});
	let checked = $state(false);
	/** Those that are still there, in order. */
	const shown = $derived(data.photos.filter(({ id }) => picked.has(id)));
	const cover = $derived((shown.find(({ id }) => id === draft.cover) ?? shown[0])?.id ?? null);
	const figures = $derived(numbersSay(data.numbers, data.language));
	const notIn = $derived(
		recap ? data.photos.filter(({ id }) => !recap.photo_ids.includes(id)).length : 0
	);
	/** Photos that nobody has looked through yet: those already on the page have been. */
	const unseen = $derived(shown.some(({ id }) => !recap?.photo_ids.includes(id)));

	const now = $derived<RecapDraft>({ ...draft, cover, photos: shown.map(({ id }) => id) });
	/** What was changed the last time and never saved is back. */
	let restored = $state(false);
	let mounted = $state(false);
	const key = $derived(recapDraftKey(data.userId, data.listing.id));
	function put({ photos, ...rest }: RecapDraft) {
		picked.clear();
		for (const id of photos) picked.add(id);
		draft = rest;
		checked = false;
		seen = null;
	}
	onMount(() => {
		try {
			const kept = parseRecapDraft(localStorage.getItem(key), Date.now());
			if (kept && !sameRecap(kept, saved)) {
				put(kept);
				restored = changing = true;
			}
		} catch {
			// Without storage it lasts as long as the page.
		}
		mounted = true;
	});
	$effect(() => {
		if (!mounted) return;
		try {
			if (sameRecap(now, saved)) localStorage.removeItem(key);
			else localStorage.setItem(key, keepRecapDraft(now, Date.now()));
		} catch {
			// As above.
		}
	});

	function change(id: string, on: boolean) {
		// Looked through is said of the photos there were.
		if (on && !picked.has(id)) checked = false;
		if (on) picked.add(id);
		else picked.delete(id);
		corrected = true;
		seen = null;
	}
	function all(on: boolean) {
		for (const { id } of data.photos) change(id, on);
	}
	function toTop(id: string) {
		change(id, true);
		draft.cover = id;
	}
	/** A thank-you that nobody has touched follows the page's language. */
	function speak(language: Language) {
		if (draft.greeting === thanks(draft.language)) draft.greeting = thanks(language);
		draft.language = language;
	}

	const tile = (photo: RecapPhoto): GridPhoto => ({
		id: photo.id,
		item: null,
		src: url(photo.id),
		small: `${url(photo.id)}?size=small`,
		caption: photo.time === null ? m.memories_no_time() : m.recap_photo_at({ time: photo.time }),
		badge: photo.id === cover && shown.length > 1 ? m.recap_top() : undefined
	});
	const tiles = $derived(data.photos.map(tile));
	let stage = $state<{ open: (id: string, opener: HTMLElement) => void }>();
	let grid = $state<HTMLElement>();

	/** The form is folded while the link works, and never folds over what went wrong in it. */
	let changing = $state(untrack(() => problem !== null));
	let looking = $state(false);
	let busy = $state(false);
	let said = $state('');
	let done = $state<'made' | 'changed' | 'extended' | 'off' | null>(null);
	/** How many of those that were sent had been taken back when it was saved. */
	let lost = $state(0);
	const gone = $derived(
		lost === 0 ? '' : lost === 1 ? m.recap_gone_one() : m.recap_gone({ count: lost })
	);
	const toLink = () =>
		void tick().then(() => {
			const title = document.getElementById('link-title') ?? document.getElementById('page-title');
			title?.focus({ preventScroll: true });
			title?.scrollIntoView({ block: 'start' });
		});
	/** Whether the page was there before this save, and how many photos were sent. */
	let was = false;
	let sent = 0;
	const toProblem = () =>
		void tick().then(() => {
			const at = { photos: 'pick', gone: 'pick', greeting: 'greeting', checked: 'checked' };
			document.getElementById((problem && at[problem as keyof typeof at]) || 'save')?.focus();
		});
	const saving = kept({
		reset: false,
		navigate: false,
		lost: () => (was ? m.recap_change_lost() : m.summary_link_create_lost()),
		settled: () => (busy = false),
		after: (type) => {
			corrected = false;
			if (type !== 'success') {
				// They were taken back meanwhile: show those that are left.
				if (problem === 'gone') void reloadPage();
				toProblem();
				return;
			}
			done = was ? 'changed' : 'made';
			lost = Math.max(0, sent - (data.recap?.photo_ids.length ?? sent));
			said = [was ? m.recap_link_changed() : m.recap_link_ready(), gone].filter(Boolean).join(' ');
			changing = looking = restored = false;
			put(saved);
			toLink();
		}
	});
	const ending = kept({
		navigate: false,
		lost: m.recap_link_off_lost,
		after: (type) => {
			if (type !== 'success') return;
			said = m.recap_link_is_off();
			done = 'off';
			lost = 0;
			toLink();
		}
	});
	const extending = kept({
		navigate: false,
		after: (type) => {
			if (type !== 'success' || !data.recap) return;
			said = m.recap_link_extended({ date: date(data.recap.expires_at) });
			done = 'extended';
			lost = 0;
			toLink();
		}
	});

	const inThirtyDays = new Date(Date.now() + RECAP_DAYS * 24 * 60 * 60 * 1000).toISOString();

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
				...(link.greeting && { text: link.greeting }),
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
<p class="muted lead">
	{#if !recap}{m.recap_share_lead({ days: data.days })}{/if}
	{m.recap_hides()}
</p>

<!-- Said aloud: the button's new label alone is not announced. -->
<p class="visually-hidden" role="status">{copied ? m.summary_link_copied() : said}</p>

{#if recap}
	<section class="card" aria-labelledby="link-title">
		<div class="share-link-head">
			<h2 id="link-title" tabindex="-1">{m.recap_link_title()}</h2>
			{#if !recap.active}<span class="stamp">{m.summary_link_expired()}</span>{/if}
		</div>
		{#if recap.active && (done === 'made' || done === 'changed')}
			<p class="success">{done === 'made' ? m.recap_link_ready() : m.recap_link_changed()}</p>
		{:else if recap.active && done === 'extended'}
			<p class="success">{m.recap_link_extended({ date: date(recap.expires_at) })}</p>
		{/if}
		{#if gone}<p>{gone}</p>{/if}
		<p>
			{#if !(recap.active && done === 'extended')}
				{(recap.active ? m.recap_link_until : m.recap_link_ended)({
					date: date(recap.expires_at)
				})}
			{/if}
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
			{#if data.moved}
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
		{/if}
		{#if notIn > 0 && !done}
			<p>{notIn === 1 ? m.recap_left_one() : m.recap_left({ count: notIn })}</p>
		{/if}
		{#if recap.endsSoon}
			<form class="extend" method="POST" action="?/extend" use:enhance={extending}>
				<button type="submit" class="secondary">
					{recap.active ? m.recap_link_extend() : m.recap_link_extend_again()}
				</button>
			</form>
		{/if}

		<details bind:open={changing}>
			<summary>{m.recap_change()}</summary>
			{@render page()}
		</details>
		<form
			class="off"
			method="POST"
			action="?/off"
			use:enhance={confirmed(() => m.shortlist_revoke_confirm(), ending)}
		>
			<button type="submit" class="danger">{m.recap_link_off()}</button>
		</form>
		{#if form && 'linkFailed' in form}<p class="error" role="alert">{m.error_generic()}</p>{/if}
	</section>
{:else if data.photos.length === 0}
	<section class="card">
		{#if done === 'off'}<p class="success">{m.recap_link_is_off()}</p>{/if}
		<p>{m.recap_none()}</p>
		<a class="button secondary" href={photosUrl}>{m.recap_to_photos()}</a>
	</section>
{:else}
	<section class="card" aria-labelledby="page-title">
		<h2 id="page-title" tabindex="-1">{m.recap_new()}</h2>
		{#if done === 'off'}<p class="success">{m.recap_link_is_off()}</p>{/if}
		{@render page()}
	</section>
{/if}

{#snippet page()}
	<form
		class="page"
		method="POST"
		action="?/save"
		use:enhance={(input) => {
			if (shown.length === 0 || (unseen && !checked)) {
				input.cancel();
				seen = shown.length === 0 ? 'photos' : 'checked';
				toProblem();
				return;
			}
			busy = true;
			was = recap !== null;
			sent = shown.length;
			return saving(input);
		}}
	>
		{#if restored && !sameRecap(now, saved)}
			<div>
				<p>{m.recap_unsaved()}</p>
				<button
					type="button"
					class="link tap"
					onclick={() => {
						put(saved);
						restored = false;
						document.getElementById('pick')?.focus();
					}}
				>
					{m.recap_unsaved_drop()}
				</button>
			</div>
		{/if}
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
			{#if shown.length === 0 || problem === 'gone'}
				<p class="field-error" role="alert">
					{problem === 'gone' ? m.recap_error_photos_gone() : m.recap_error_photos()}
				</p>
			{/if}
			{#if data.photos.length > 1}<p class="muted small">{m.recap_pick_hint()}</p>{/if}
			<ul class="pick" bind:this={grid}>
				{#each tiles as photo, i (photo.id)}
					{@const words = {
						n: i + 1,
						total: tiles.length,
						caption: [photo.caption, photo.badge].filter(Boolean).join(', ')
					}}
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
					{#if data.numbers.boxes && data.numbers.boxes < data.all_boxes}
						{m.recap_boxes_of({ count: data.numbers.boxes, total: data.all_boxes })}
					{/if}
				</p>
			</div>
		{:else if draft.numbers}<input type="hidden" name="numbers" value="on" />{/if}

		<div class="field">
			<label for="language">{m.shortlist_language()}</label>
			<select id="language" name="language" bind:value={() => draft.language, speak}>
				<option value="sv">{m.language_sv()}</option>
				<option value="en">{m.language_en()}</option>
			</select>
		</div>

		<details bind:open={looking}>
			<summary>{m.recap_see()}</summary>
			{#if looking}
				<div class="preview" lang={draft.language}>
					<p class="name">{m.memories_title({}, { locale: draft.language })}</p>
					<Recap
						photos={shown}
						coverId={cover}
						numbers={draft.numbers ? data.numbers : null}
						greeting={draft.greeting.trim()}
						locale={draft.language}
						title={m.memories_title({}, { locale: draft.language })}
						until={formatLongDate(recap?.active ? recap.expires_at : inThirtyDays, draft.language)}
						level={4}
						empty={m.recap_none_picked({}, { locale: draft.language })}
						{url}
					/>
				</div>
			{/if}
		</details>

		{#if unseen}
			<div class="check">
				<h3>{m.recap_check_title()}</h3>
				<ul>
					<li>{m.recap_check_people()}</li>
					<li>{m.recap_check_home()}</li>
				</ul>
				<button
					type="button"
					class="secondary"
					disabled={shown.length === 0}
					onclick={(event) => stage?.open(shown[0].id, event.currentTarget)}
				>
					{m.recap_look()}
				</button>
				<label class="switch">
					<input
						id="checked"
						type="checkbox"
						name="checked"
						aria-required="true"
						aria-invalid={problem === 'checked' ? true : undefined}
						aria-describedby={problem === 'checked' ? 'checked-error' : undefined}
						bind:checked
						onchange={() => ((corrected = true), (seen = null))}
					/>
					{m.recap_checked()}
				</label>
				{#if problem === 'checked'}
					<p class="field-error" id="checked-error" role="alert">{m.recap_error_checked()}</p>
				{/if}
			</div>
		{:else}<input type="hidden" name="checked" value="on" />{/if}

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
		{#if data.photos.length > 1}
			<button
				type="button"
				class="top"
				aria-disabled={photo.id === cover}
				onclick={() => toTop(photo.id)}
			>
				{photo.id === cover ? m.recap_is_top() : m.recap_to_top()}
			</button>
		{/if}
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

	.pick {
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
		/* In pixels: with large text it would cover the photo. */
		width: 44px;
		height: 44px;
		cursor: pointer;
	}

	input[type='checkbox'] {
		flex: none;
		width: 1.35rem;
		height: 1.35rem;
		margin: 0;
	}

	.pick input {
		width: 24px;
		height: 24px;
	}

	/* Large text must not make it wider than the photo. */
	.pick :global(.badge) {
		font-size: min(0.8rem, 14px);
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

	/* On the dark ground a ticked box is otherwise only its tick. */
	.in input {
		outline: 1px solid var(--color-shell-text);
	}

	.top {
		min-height: 2.75rem;
		background: var(--color-shell);
		border: 1px solid var(--color-shell-muted);
		color: var(--color-shell-text);
	}

	.top[aria-disabled='true'] {
		border-color: transparent;
		cursor: default;
	}

	.lead {
		max-width: 40rem;
	}

	summary {
		min-height: 2.75rem;
	}

	.extend {
		margin-block: 0.75rem;
	}

	/* Away from the button that saves. */
	.off {
		margin-top: 1rem;
		padding-top: 1rem;
		border-top: 1px solid var(--color-border);
	}

	.preview {
		/* About as wide as a phone, where most will open it. */
		max-width: 24rem;
		margin-top: 0.75rem;
	}

	/* As the page's own heading, which a heading inside this one can't be. */
	.name {
		margin: 0 0 1rem;
		padding-bottom: 0.75rem;
		border-bottom: 2px dashed var(--color-border);
		font: 700 min(2rem, 11vw) / 1.15 var(--font-label);
		letter-spacing: 0.06em;
		text-transform: uppercase;
		hyphens: auto;
	}

	/* Long words break with large text on a narrow phone. */
	form button {
		max-width: 100%;
		overflow-wrap: anywhere;
		hyphens: auto;
	}
</style>
