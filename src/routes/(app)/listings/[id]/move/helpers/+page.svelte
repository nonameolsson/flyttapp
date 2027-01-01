<script lang="ts">
	import { onMount, tick, untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import { afterNavigate } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { linkState } from '#lib/finance/finance.ts';
	import { hasBoxes, helperPage, LABEL_MAX } from '#lib/helper-link.ts';
	import WhereTo from '#lib/helpers/WhereTo.svelte';
	import { formatShortDate, formatShortDateTime, listingName } from '#lib/listings/labels.ts';
	import { confirmed, kept, refocus } from '#lib/optimistic/optimistic.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { formatQueueDate } from '#lib/queues.ts';
	import type { PageProps } from './$types';
	import '#lib/finance/finance.css';

	let { data, form }: PageProps = $props();

	const boxesUrl = $derived(resolve('/(app)/listings/[id]/move/boxes', { id: data.listing.id }));
	const date = (iso: string) => formatShortDate(iso, 'Europe/Stockholm');
	/** With the time when nothing else tells two links apart. */
	const made = ({ label, created_at }: (typeof data.links)[number]) =>
		label ? date(created_at) : formatShortDateTime(created_at, 'Europe/Stockholm');
	/** What a link is called here, which the helpers never see. */
	const nameOf = (link: (typeof data.links)[number]) =>
		link.label ?? (link.language === 'sv' ? m.helpers_link_sv() : m.helpers_link_en());

	/** The day that was wrong has been changed since. */
	let corrected = $state(false);
	const problem = $derived(form && 'problem' in form && !corrected ? form.problem : null);
	// Read once: the page's data comes again when a link is revoked, and must not undo what is chosen.
	let draft = $state(
		untrack(() => ({
			until: data.days.suggested,
			language: data.language,
			label: '',
			...(form && 'values' in form ? form.values : null)
		}))
	);
	/** The link ends before the move, as when that is more than a month away. */
	const early = $derived(
		data.moveOn && draft.until && draft.until < data.moveOn && data.moveOn >= data.days.first
			? data.moveOn
			: null
	);
	const shown = $derived(helperPage(data.payload, draft.language));
	const working = $derived(data.links.some((link) => linkState(link) === 'active'));
	/** The form is folded while a link works, and never folds over what went wrong in it. */
	let making = $state(untrack(() => problem !== null));

	let pending = $state(false);
	const creating = kept({
		reset: false,
		lost: m.summary_link_create_lost,
		settled: () => (pending = false),
		after: (type) => {
			corrected = false;
			if (type !== 'failure') return;
			const wrong = problem === 'until' ? 'link-until' : 'create';
			void tick().then(() => document.getElementById(wrong)?.focus());
		}
	});
	/** What was done to a link, said aloud. */
	let said = $state('');
	/** The page lets go of the keyboard's place when a link has been revoked or deleted. */
	const ending = (id: string, lost: () => string, done: () => string) =>
		kept({
			lost,
			navigate: false,
			after: (type) => {
				said = type === 'success' ? done() : '';
				void refocus(
					() =>
						document.getElementById(`link-title-${id}`) ?? document.getElementById('links-title')
				);
			}
		});
	const extended = (link: (typeof data.links)[number]) =>
		m.helpers_extended({ date: formatQueueDate(link.lastDay, data.language) });
	const extendedNow = (id: string) => {
		const link = data.links.find((one) => one.id === id);
		return link ? extended(link) : '';
	};

	// Only where the phone or browser has a share menu.
	let canShare = $state(false);
	onMount(() => {
		canShare = 'share' in navigator;
	});

	// The keyboard's place goes to the new link once it is made.
	afterNavigate(() => {
		if (!data.created) return;
		// The next link is for someone else.
		draft.label = '';
		making = false;
		document.getElementById(`link-title-${data.created}`)?.focus();
	});

	let copied = $state<string | null>(null);
	let refused = $state<string | null>(null);
	async function copy(link: { id: string; url: string }) {
		refused = null;
		try {
			await navigator.clipboard.writeText(link.url);
			copied = link.id;
			setTimeout(() => {
				if (copied === link.id) copied = null;
			}, 2500);
		} catch {
			// Clipboard refused: select the field so it can be copied by hand.
			const field = document.getElementById(`url-${link.id}`) as HTMLInputElement | null;
			field?.focus();
			field?.select();
			refused = link.id;
		}
	}
	async function share(link: (typeof data.links)[number]) {
		try {
			await navigator.share({
				title: m.helpers_page_title({}, { locale: link.language }),
				url: link.url
			});
		} catch {
			// Closed without sharing.
		}
	}
</script>

<svelte:head>
	<title>{m.helpers_title()} · {listingName(data.listing)} · {m.app_name()}</title>
</svelte:head>

<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved in boxesUrl -->
<p class="back"><a class="tap" href={boxesUrl}>← {m.boxes_title()}</a></p>
<h1>{m.helpers_title()}</h1>
<p>{listingName(data.listing)}</p>
<p class="muted">{m.helpers_lede()}</p>

<!-- Said aloud: the button's new label alone is not announced. -->
<p class="visually-hidden" role="status">{copied ? m.summary_link_copied() : said}</p>

<!-- A link that works is what a member comes back for, so it is above the form. -->
{#if working}
	{@render links()}
	<details class="card new-fold" bind:open={making}>
		<summary><h2>{m.model_new()}</h2></summary>
		<div class="new">{@render newLink()}</div>
	</details>
{:else}
	<section class="card new" aria-labelledby="new-title">
		<h2 id="new-title">{m.model_new()}</h2>
		{@render newLink()}
	</section>
	{@render links()}
{/if}

{#snippet newLink()}
	<div class="what">
		<div>
			<h3>{m.helpers_shows_title()}</h3>
			<ul>
				<li>{m.helpers_shows_boxes()}</li>
				<li>{m.helpers_shows_names()}</li>
				<li>{m.helpers_shows_sketch()}</li>
			</ul>
		</div>
		<div>
			<h3>{m.helpers_hides_title()}</h3>
			<ul>
				<li>{m.helpers_hides_address()}</li>
				<li>{m.helpers_hides_contents()}</li>
				<li>{m.helpers_hides_drawing()}</li>
			</ul>
		</div>
	</div>
	<form
		id="new-link"
		method="POST"
		action="?/create"
		use:enhance={(input) => {
			pending = true;
			return creating(input);
		}}
	>
		<div class="field">
			<label for="link-until">{m.helpers_until()}</label>
			<input
				id="link-until"
				name="until"
				type="date"
				required
				min={data.days.first}
				max={data.days.last}
				bind:value={draft.until}
				oninput={() => (corrected = true)}
				aria-invalid={problem === 'until' ? true : undefined}
				aria-describedby="until-hint{problem === 'until' ? ' until-error' : ''}{early
					? ' until-early'
					: ''}"
			/>
			<p class="muted small" id="until-hint">{m.helpers_until_hint()}</p>
			{#if problem === 'until'}
				<p class="field-error" id="until-error" role="alert">
					{m.helpers_until_error({ last: formatQueueDate(data.days.last, data.language) })}
				</p>
			{:else if early}
				<p class="small" id="until-early">
					{m.helpers_until_early({ date: formatQueueDate(early, data.language) })}
				</p>
			{/if}
		</div>
		<div class="field">
			<label for="link-language">{m.shortlist_language()}</label>
			<select
				id="link-language"
				name="language"
				aria-describedby={draft.language === data.language ? undefined : 'language-hint'}
				bind:value={draft.language}
			>
				<option value="sv">{m.language_sv()}</option>
				<option value="en">{m.language_en()}</option>
			</select>
			{#if draft.language !== data.language}
				<p class="muted small" id="language-hint">{m.helpers_language_hint()}</p>
			{/if}
		</div>
		<div class="field">
			<label for="link-label">{m.summary_link_label()}</label>
			<input
				id="link-label"
				name="label"
				maxlength={LABEL_MAX}
				autocomplete="off"
				bind:value={draft.label}
				aria-describedby="label-hint"
			/>
			<p class="muted small" id="label-hint">{m.summary_link_label_hint()}</p>
		</div>
	</form>
	<details>
		<summary>{m.helpers_preview()}</summary>
		<div class="preview" lang={draft.language}>
			<p class="preview-name">{m.helpers_page_title({}, { locale: draft.language })}</p>
			{#if hasBoxes(shown)}<p>{m.helpers_page_lead({}, { locale: draft.language })}</p>{/if}
			<WhereTo {shown} locale={draft.language} />
		</div>
	</details>
	{#if problem === 'gone'}
		<p class="error" role="alert">{m.helpers_error_gone()}</p>
	{:else if problem === 'failed'}
		<p class="error" role="alert">{m.error_generic()}</p>
	{/if}
	<button id="create" type="submit" form="new-link" disabled={pending}>
		{m.shortlist_create()}
	</button>
	<p class="muted small">{m.helpers_follows()}</p>
{/snippet}

{#snippet links()}
	<section class="card" aria-labelledby="links-title">
		<h2 id="links-title" tabindex="-1">{m.helpers_links()}</h2>
		{#if data.links.length === 0}
			<p class="muted">{m.summary_links_none()}</p>
		{:else}
			<ul class="share-links">
				{#each data.links as link (link.id)}
					{@const state = linkState(link)}
					{@const isNew = data.created === link.id}
					{@const extendTo = link.early ? link.early.extendTo : link.longer}
					<li
						class="share-link"
						class:ended={state !== 'active'}
						class:fresh={isNew && state === 'active'}
					>
						<div class="share-link-head">
							<h3 class="share-link-title" id="link-title-{link.id}" tabindex="-1">
								{nameOf(link)}
							</h3>
							<span class="stamp" class:good={state === 'active'}>
								{state === 'active'
									? m.summary_link_active()
									: state === 'expired'
										? m.summary_link_expired()
										: m.shortlist_revoked()}
							</span>
						</div>
						<p class="share-link-meta">
							{state === 'active'
								? m.summary_link_meta({
										created: made(link),
										expires: date(link.expires_at)
									})
								: m.summary_link_meta_ended({
										created: made(link),
										ended: date(link.revoked_at ?? link.expires_at)
									})}
						</p>
						{#if link.label}
							<p class="share-link-meta">
								{link.language === 'sv' ? m.helpers_link_sv() : m.helpers_link_en()}
							</p>
						{/if}
						<p class="share-link-meta">
							{link.views.count === 0
								? m.summary_link_views_none()
								: link.views.count === 1
									? m.summary_link_views_one()
									: m.summary_link_views({ count: link.views.count })}{#if link.views.last}, {m.summary_link_last_view(
									{ date: date(link.views.last) }
								)}{/if}
						</p>
						{#if isNew && state === 'active'}
							<p class="success">
								{canShare ? m.helpers_created() : m.helpers_created_copy()}
							</p>
						{/if}
						{#if state === 'active' && ((link.early && data.moveOn) || link.longer)}
							<div class="early">
								<p>
									{#if link.early && data.moveOn}
										{@const moving = { date: formatQueueDate(data.moveOn, data.language) }}
										{extendTo ? m.helpers_ends_early(moving) : m.helpers_ends_early_far(moving)}
									{:else}
										{m.helpers_ends_soon({ date: formatQueueDate(link.lastDay, data.language) })}
									{/if}
								</p>
								{#if extendTo}
									<form
										method="POST"
										action="?/extend"
										use:enhance={ending(link.id, m.helpers_extend_lost, () => extendedNow(link.id))}
									>
										<input type="hidden" name="id" value={link.id} />
										<input type="hidden" name="until" value={extendTo} />
										<button
											type="submit"
											class={link.early ? undefined : 'secondary'}
											aria-describedby="link-title-{link.id}"
										>
											{m.helpers_extend({ date: formatQueueDate(extendTo, data.language) })}
										</button>
									</form>
								{/if}
							</div>
						{:else if state === 'active' && form && 'extended' in form && form.extended === link.id}
							<p class="success">{extended(link)}</p>
						{/if}
						{#if state === 'active'}
							<div class="share-link-url">
								<label class="visually-hidden" for="url-{link.id}">{m.helpers_url()}</label>
								<input id="url-{link.id}" class="url" value={link.url} readonly />
								<button
									type="button"
									class={isNew ? undefined : 'secondary'}
									aria-describedby="link-title-{link.id}"
									onclick={() => copy(link)}
								>
									{copied === link.id ? m.summary_link_copied() : m.summary_link_copy()}
								</button>
							</div>
							{#if refused === link.id}
								<p class="small" role="status">{m.model_copy_refused()}</p>
							{/if}
						{/if}
						<div class="share-link-actions">
							{#if state === 'active'}
								{#if canShare}
									<button
										type="button"
										class="secondary"
										aria-describedby="link-title-{link.id}"
										onclick={() => share(link)}
									>
										{m.shortlist_send()}
									</button>
								{/if}
								<!-- eslint-disable svelte/no-navigation-without-resolve -- the full share URL -->
								<a
									href={link.url}
									target="_blank"
									rel="noopener"
									aria-describedby="link-title-{link.id}"
								>
									{m.summary_link_open()}
								</a>
								<!-- eslint-enable svelte/no-navigation-without-resolve -->
							{/if}
							<!-- A form of its own for each: use:enhance keeps the handler it started with. -->
							{#key state}
								<form
									method="POST"
									action="?/{state === 'active' ? 'revoke' : 'remove'}"
									class="inline"
									use:enhance={state === 'active'
										? confirmed(
												() => m.helpers_revoke_confirm({ name: nameOf(link) }),
												ending(link.id, m.helpers_revoke_lost, () =>
													m.helpers_revoked({ name: nameOf(link) })
												)
											)
										: ending(link.id, m.request_no_answer, m.helpers_removed)}
								>
									<input type="hidden" name="id" value={link.id} />
									<button
										type="submit"
										class={state === 'active' && !isNew ? 'danger' : 'link'}
										aria-describedby="link-title-{link.id}"
									>
										{state === 'active' ? m.shortlist_revoke() : m.summary_link_delete()}
									</button>
								</form>
							{/key}
						</div>
						{#if form && 'linkError' in form && form.linkError === link.id}
							<p class="error" role="alert">{m.error_generic()}</p>
						{/if}
					</li>
				{/each}
			</ul>
		{/if}
	</section>
{/snippet}

<style>
	.new {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 0.75rem;
	}

	.new-fold > summary {
		padding-block: 0;
	}

	.new-fold > summary h2 {
		margin: 0;
	}

	.new-fold[open] > summary {
		margin-bottom: 0.75rem;
	}

	.new input,
	.new select,
	.url {
		min-height: 2.75rem;
	}

	.new > * {
		margin: 0;
	}

	.new > button {
		justify-self: start;
	}

	.what {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 15rem), 1fr));
		gap: 0.75rem 1.5rem;
	}

	.what h3 {
		margin: 0 0 0.25rem;
	}

	.what ul {
		margin: 0;
		padding-inline-start: 1.2rem;
	}

	.early {
		display: grid;
		justify-items: start;
		gap: 0.5rem;
	}

	.early p {
		margin: 0;
		font-weight: 700;
	}

	summary {
		min-height: 2.75rem;
		padding-block: 0.6rem;
		font-weight: 700;
	}

	.preview {
		max-width: 26rem;
		margin-top: 0.75rem;
		padding: 1rem;
		border: 1px dashed var(--color-keyline);
		border-radius: var(--radius);
	}

	.preview > p {
		margin: 0 0 0.75rem;
	}

	.preview-name {
		font-weight: 700;
	}

	.share-link-actions > a {
		display: inline-flex;
		align-items: center;
		min-height: 2.75rem;
	}

	/* Away from the everyday buttons. */
	.share-link-actions form {
		margin-inline-start: auto;
	}
</style>
