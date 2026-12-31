<script lang="ts">
	import { onMount, tick, untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import { afterNavigate } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { linkState } from '#lib/finance/finance.ts';
	import { formatShortDate, listingName } from '#lib/listings/labels.ts';
	import { MAX_MODEL_LINK_GREETING, MAX_MODEL_LINK_NAME, sharedHome } from '#lib/model-link.ts';
	import { confirmed, kept, refocus } from '#lib/optimistic/optimistic.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import SharedHome from '../SharedHome.svelte';
	import type { Language } from '#lib/supabase/database.types.ts';
	import type { PageProps } from './$types';
	import '#lib/finance/finance.css';

	let { data, form }: PageProps = $props();

	/** The field that was wrong has been changed since. */
	let corrected = $state(false);
	const problem = $derived(form && 'problem' in form && !corrected ? form.problem : null);
	const values = $derived(form && 'values' in form ? form.values : null);
	const date = (iso: string) => formatShortDate(iso, 'Europe/Stockholm');
	const planUrl = $derived(
		`${resolve('/(app)/listings/[id]/furniture', { id: data.listing.id })}?plan=${data.open + 1}`
	);

	const readyName = (locale: Language) => m.model_default_name({}, { locale });
	/** What the preview follows as it is changed. */
	const empty = () => ({
		name: readyName(data.language),
		greeting: '',
		language: data.language,
		ad: false
	});
	// Read once: the page's data comes again when a link is revoked, and must not undo what is typed.
	let draft = $state(untrack(() => ({ ...empty(), ...values })));
	const { name, greeting, language, ad: showsAd } = $derived(draft);

	// The link never shows the drawing, so it is told the drawing's shape once, here.
	let ratio = $state<number | null>(null);
	let missing = $state(false);
	onMount(() => {
		canShare = 'share' in navigator;
		if (!data.plan || !data.model) return;
		const drawing = new Image();
		drawing.onload = () => (ratio = drawing.naturalWidth / drawing.naturalHeight || null);
		drawing.onerror = () => (missing = true);
		drawing.src = data.plan.picture;
	});
	const shown = $derived(data.model && ratio ? sharedHome(data.model, ratio, language) : null);
	/** Known before the drawing's shape is. */
	const ready = $derived(Array.isArray(data.model?.rooms) && data.model.rooms.length > 0);

	let pending = $state(false);
	/** What can be wrong in a field of its own. */
	const fields = { name: true, greeting: true, days: true };
	const creating = kept({
		reset: false,
		lost: m.summary_link_create_lost,
		settled: () => (pending = false),
		after: (type) => {
			corrected = false;
			if (type !== 'failure') return;
			const wrong = problem && problem in fields ? `link-${problem}` : 'create';
			void tick().then(() => document.getElementById(wrong)?.focus());
		}
	});
	/** The page lets go of the keyboard's place when a link has been revoked or deleted. */
	const ending = (id: string, lost: () => string) =>
		kept({
			lost,
			navigate: false,
			after: () =>
				void refocus(
					() =>
						document.getElementById(`link-title-${id}`) ?? document.getElementById('links-title')
				)
		});
	// Only where the phone or browser has a share menu.
	let canShare = $state(false);

	// The keyboard's place goes to the new link once it is made.
	afterNavigate(() => {
		if (!data.created) return;
		draft = empty();
		document.getElementById(`link-title-${data.created}`)?.focus();
	});

	// A title of only spaces passes `required`.
	const checkName = (input: HTMLInputElement) =>
		input.setCustomValidity(input.value && !input.value.trim() ? m.model_error_name() : '');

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
	async function share(link: { name: string; url: string }) {
		try {
			await navigator.share({ title: link.name, url: link.url });
		} catch {
			// Closed without sharing.
		}
	}
</script>

<svelte:head>
	<title>{m.model_share()} · {listingName(data.listing)} · {m.app_name()}</title>
</svelte:head>

<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved in planUrl -->
<p class="back"><a class="tap" href={planUrl}>← {m.fit_title()}</a></p>
<h1>{m.model_share()}</h1>
<p>{listingName(data.listing)}</p>
<!-- `fit-page` lets the page use the whole width on a computer (src/app.css). -->
<p class="muted fit-page">{m.model_share_lede()}</p>

<!-- Said aloud: the button's new label alone is not announced. -->
<p class="visually-hidden" role="status">{copied ? m.summary_link_copied() : ''}</p>

{#if ready && data.plan}
	<section class="card new" aria-labelledby="new-title">
		<div class="fields">
			<h2 id="new-title">{m.model_new()}</h2>
			<p class="small intro">{m.model_follows()}</p>
			<p class="muted small intro">{m.model_shows()}<br />{m.model_hides()}</p>
			<form
				id="new-link"
				method="POST"
				action="?/create&plan={data.open + 1}"
				oninput={(event) => {
					if ((event.target as HTMLInputElement).name === problem) corrected = true;
				}}
				use:enhance={(input) => {
					pending = true;
					return creating(input);
				}}
			>
				<input type="hidden" name="plan" value={data.plan.url} />
				<input type="hidden" name="ratio" value={ratio ?? ''} />
				<div class="field">
					<label for="link-name">{m.model_name()}</label>
					<input
						id="link-name"
						name="name"
						required
						maxlength={MAX_MODEL_LINK_NAME}
						bind:value={draft.name}
						oninput={(event) => checkName(event.currentTarget)}
						aria-describedby="name-hint{problem === 'name' ? ' name-error' : ''}"
						aria-invalid={problem === 'name' ? true : undefined}
					/>
					<p class="muted small" id="name-hint">{m.model_name_hint()}</p>
					{#if problem === 'name'}
						<p class="field-error" id="name-error" role="alert">{m.model_error_name()}</p>
					{/if}
				</div>
				<div class="field">
					<label for="link-greeting">{m.shortlist_greeting()}</label>
					<textarea
						id="link-greeting"
						name="greeting"
						rows="2"
						maxlength={MAX_MODEL_LINK_GREETING}
						bind:value={draft.greeting}
						aria-describedby="greeting-hint{problem === 'greeting' ? ' greeting-error' : ''}"
						aria-invalid={problem === 'greeting' ? true : undefined}></textarea>
					<p class="muted small" id="greeting-hint">{m.model_greeting_hint()}</p>
					{#if problem === 'greeting'}
						<p class="field-error" id="greeting-error" role="alert">
							{m.shortlist_error_greeting()}
						</p>
					{/if}
				</div>
				<div class="field">
					<label for="link-days">{m.shortlist_days()}</label>
					<input
						id="link-days"
						name="days"
						type="number"
						inputmode="numeric"
						required
						min={data.days.min}
						max={data.days.max}
						defaultValue={values?.days ?? String(data.days.default)}
						aria-invalid={problem === 'days' ? true : undefined}
						aria-describedby={problem === 'days' ? 'days-error' : undefined}
					/>
					{#if problem === 'days'}
						<p class="field-error" id="days-error" role="alert">
							{m.shortlist_error_days({ min: data.days.min, max: data.days.max })}
						</p>
					{/if}
				</div>
				<div class="field">
					<label for="link-language">{m.shortlist_language()}</label>
					<select
						id="link-language"
						name="language"
						aria-describedby={language === data.language ? undefined : 'language-hint'}
						bind:value={
							() => draft.language,
							(to) => {
								// A title that was written stays.
								if (draft.name === readyName(draft.language)) draft.name = readyName(to);
								draft.language = to;
							}
						}
					>
						<option value="sv">{m.language_sv()}</option>
						<option value="en">{m.language_en()}</option>
					</select>
					{#if language !== data.language}
						<p class="muted small" id="language-hint">{m.model_language_hint()}</p>
					{/if}
				</div>
				{#if data.model?.ad}
					<div class="field">
						<label class="switch">
							<input type="checkbox" name="ad" bind:checked={draft.ad} aria-describedby="ad-hint" />
							{m.model_ad()}
						</label>
						<p class="muted small" id="ad-hint">{m.model_ad_hint()}</p>
					</div>
				{/if}
			</form>
		</div>
		{#if !missing}
			<div class="seen">
				<h3>{m.model_preview()}</h3>
				<!-- The link needs the drawing's shape too, so it cannot be made before the preview is here. -->
				{#if shown}
					<p class="muted small">{m.model_preview_hint()}</p>
					<div class="preview" lang={language}>
						<p class="preview-name">{name}</p>
						{#if greeting.trim()}<p class="greeting">{greeting.trim()}</p>{/if}
						<p class="muted">
							{(greeting.trim() ? m.model_lead_greeted : m.model_lead)({}, { locale: language })}
						</p>
						<SharedHome {shown} locale={language} ad={showsAd ? (data.model?.ad ?? null) : null} />
					</div>
				{:else}
					<p id="preview-wait" role="status">{m.model_preview_wait()}</p>
				{/if}
			</div>
		{/if}
		<div class="send">
			{#if missing || problem === 'drawing'}
				<p class="error" role="alert">{m.model_error_drawing()}</p>
			{:else if problem === 'gone'}
				<p class="error" role="alert">{m.model_error_gone()}</p>
			{:else if problem === 'failed'}
				<p class="error" role="alert">{m.error_generic()}</p>
			{/if}
			<button
				id="create"
				type="submit"
				form="new-link"
				disabled={pending || !ratio}
				aria-describedby={ratio || missing ? undefined : 'preview-wait'}
			>
				{m.shortlist_create()}
			</button>
		</div>
	</section>
{:else}
	<section class="card">
		<p>{m.model_not_ready()}</p>
		<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved in planUrl -->
		<a class="button secondary" href={planUrl}>{m.model_to_plan()}</a>
	</section>
{/if}

<section class="card" aria-labelledby="links-title">
	<h2 id="links-title" tabindex="-1">{m.model_links()}</h2>
	{#if data.links.length === 0}
		<p class="muted">{m.summary_links_none()}</p>
	{:else}
		<ul class="share-links">
			{#each data.links as link (link.id)}
				{@const state = linkState(link)}
				{@const isNew = data.created === link.id}
				<li
					class="share-link"
					class:ended={state !== 'active'}
					class:fresh={isNew && state === 'active'}
				>
					<div class="share-link-head">
						<h3 class="share-link-title" id="link-title-{link.id}" tabindex="-1">{link.name}</h3>
						<span class="stamp" class:good={state === 'active'}>
							{state === 'active'
								? m.summary_link_active()
								: state === 'expired'
									? m.summary_link_expired()
									: m.summary_link_revoked()}
						</span>
					</div>
					<p class="share-link-meta">
						{state === 'active'
							? m.summary_link_meta({
									created: date(link.created_at),
									expires: date(link.expires_at)
								})
							: m.summary_link_meta_ended({
									created: date(link.created_at),
									ended: date(link.revoked_at ?? link.expires_at)
								})}
						{#if link.show_ad}· {m.model_with_ad()}{/if}
					</p>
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
							{canShare ? m.shortlist_created() : m.shortlist_created_copy()}
						</p>
					{/if}
					{#if state === 'active'}
						<div class="share-link-url">
							<label class="visually-hidden" for="url-{link.id}">{m.model_url()}</label>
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
						<form
							method="POST"
							action="?/{state === 'active' ? 'revoke' : 'remove'}&plan={data.open + 1}"
							class="inline"
							use:enhance={state === 'active'
								? confirmed(
										() => m.shortlist_revoke_confirm(),
										ending(link.id, () => m.summary_link_revoke_lost({ name: link.name }))
									)
								: ending(link.id, m.request_no_answer)}
						>
							<input type="hidden" name="id" value={link.id} />
							<button
								type="submit"
								class={state === 'active' && !isNew ? 'danger' : 'link'}
								aria-describedby="link-title-{link.id}"
							>
								{state === 'active' ? m.summary_link_revoke() : m.summary_link_delete()}
							</button>
						</form>
					</div>
					{#if form && 'linkError' in form && form.linkError === link.id}
						<p class="error" role="alert">{m.error_generic()}</p>
					{/if}
				</li>
			{/each}
		</ul>
	{/if}
</section>

<style>
	.switch {
		display: flex;
		align-items: center;
		gap: 0.6rem;
		min-height: 2.75rem;
	}

	.switch input {
		flex: none;
		width: 1.15em;
		height: 1.15em;
		margin: 0;
	}

	/* What is chosen, how it looks, and then the button: beside each other on a computer. */
	.new {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 1rem;
	}

	.new h2,
	.new h3,
	.seen > p,
	.send > * {
		margin: 0;
	}

	.fields,
	.seen,
	.send {
		display: grid;
		align-content: start;
		gap: 0.75rem;
	}

	.fields form {
		margin-top: 0.25rem;
	}

	.intro {
		margin: 0;
	}

	.send button {
		justify-self: start;
	}

	/* Lines of a comfortable length. */
	.small {
		max-width: 65ch;
	}

	.preview p {
		margin: 0 0 0.75rem;
		overflow-wrap: anywhere;
	}

	.preview .preview-name {
		font-weight: 700;
	}

	.greeting {
		white-space: pre-line;
	}

	@media (min-width: 40rem) {
		.preview {
			padding: 1rem;
			border: 1px dashed var(--color-keyline);
			border-radius: var(--radius);
		}
	}

	@media (min-width: 64rem) {
		.new {
			grid-template-columns: minmax(0, 26rem) minmax(0, 1fr);
			grid-template-rows: auto 1fr;
			column-gap: 2rem;
		}

		.seen {
			grid-area: 1 / 2 / span 2;
		}

		.send {
			grid-column: 1;
		}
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
