<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { enhance } from '$app/forms';
	import { afterNavigate } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { copyText } from '#lib/copy.ts';
	import { linkState } from '#lib/finance/finance.ts';
	import { formatShortDate } from '#lib/listings/labels.ts';
	import ListingPhoto from '#lib/listings/ListingPhoto.svelte';
	import { confirmed, kept } from '#lib/optimistic/optimistic.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { SHORTLIST_LIMITS } from '#lib/shortlist.ts';
	import type { PageProps } from './$types';
	import '#lib/finance/finance.css';

	let { data, form }: PageProps = $props();

	let problem = $derived(form && 'problem' in form ? form.problem : null);
	let values = $derived(form && 'values' in form ? form.values : null);
	const date = (iso: string) => formatShortDate(iso, 'Europe/Stockholm');

	let pending = $state(false);
	let creating = kept({ reset: false, settled: () => (pending = false) });

	// Only where the phone or browser has a share menu.
	let canShare = $state(false);
	onMount(() => (canShare = 'share' in navigator));

	// The keyboard's place: the new list once it is made, the home's link when the
	// member came from that home, and the form's heading
	// after a home was taken out of it.
	afterNavigate(({ from, type }) => {
		const at = data.created ?? data.homeLink;
		if (at) document.getElementById(`list-title-${at}`)?.focus();
		else if (type === 'link' && from?.url.searchParams.has('ids'))
			document.getElementById('new-title')?.focus();
	});

	const listHref = (ids: string[]) => `${resolve('/(app)/shortlists')}?ids=${ids.join(',')}`;

	// A name of only spaces passes `required`.
	function checkName(input: HTMLInputElement) {
		input.setCustomValidity(input.value && !input.value.trim() ? m.shortlist_error_name() : '');
	}

	let copied = $state<string | null>(null);
	/** The link that could not be copied, shown to be copied by hand. */
	let uncopied = $state<string | null>(null);
	async function copy(list: { id: string; url: string }) {
		uncopied = null;
		if (await copyText(list.url)) {
			copied = list.id;
			setTimeout(() => {
				if (copied === list.id) copied = null;
			}, 2500);
			return;
		}
		uncopied = list.id;
		await tick();
		(document.getElementById(`url-${list.id}`) as HTMLInputElement | null)?.select();
	}

	async function share(list: { id: string; name: string; url: string }) {
		try {
			await navigator.share({ title: list.name, url: list.url });
		} catch (cause) {
			// Closed without sharing, or a menu already open: nothing went wrong.
			const name = cause instanceof Error ? cause.name : '';
			if (name !== 'AbortError' && name !== 'InvalidStateError') await copy(list);
		}
	}
</script>

<svelte:head><title>{m.shortlist_title()}</title></svelte:head>

<h1>{m.shortlist_title()}</h1>
<p class="muted">{m.shortlist_lede()}</p>

<!-- Said aloud: the button's new label alone is not announced. -->
<p class="visually-hidden" role="status">{copied ? m.summary_link_copied() : ''}</p>

{#if data.homes.length > 0}
	<section class="card" aria-labelledby="new-title">
		<h2 id="new-title" tabindex="-1">{m.shortlist_new()}</h2>
		<h3 class="visually-hidden">{m.shortlist_homes()}</h3>
		<!-- As the other person will see them. -->
		<ul class="picked">
			{#each data.homes as home (home.id)}
				<li>
					{#if home.image}<ListingPhoto src={home.image} class="thumb" />{/if}
					<div class="about">
						<p class="name">{home.name}</p>
						<p class="small">{[home.rent, ...home.facts].filter(Boolean).join(' · ')}</p>
						{#if home.gone}
							<p class="small muted">{m.shortlist_home_gone()}</p>
						{:else if !home.url}
							<p class="small muted">{m.shortlist_no_ad()}</p>
						{/if}
						{#if data.homes.length > 1}
							<!-- eslint-disable svelte/no-navigation-without-resolve -- resolved in listHref -->
							<a
								class="drop"
								href={listHref(data.homes.filter((other) => other.id !== home.id).map((o) => o.id))}
								data-sveltekit-noscroll
								data-sveltekit-replacestate
							>
								{m.shortlist_drop()}<span class="visually-hidden">: {home.name}</span>
							</a>
							<!-- eslint-enable svelte/no-navigation-without-resolve -->
						{/if}
					</div>
				</li>
			{/each}
		</ul>
		<p class="muted small shows">{m.shortlist_shows()}<br />{m.shortlist_hides()}</p>
		<!-- The ids stay in the address, so a failed try keeps the homes and the form. -->
		<form
			method="POST"
			action="?/create&ids={data.homes.map((home) => home.id).join(',')}"
			use:enhance={(input) => {
				pending = true;
				return creating(input);
			}}
		>
			<input type="hidden" name="ids" value={data.homes.map((home) => home.id).join(',')} />
			<div class="field">
				<label for="list-name">{m.shortlist_name()}</label>
				<input
					id="list-name"
					name="name"
					required
					maxlength={SHORTLIST_LIMITS.name}
					defaultValue={values?.name ?? data.defaultName}
					oninput={(event) => checkName(event.currentTarget)}
					aria-describedby="name-hint{problem === 'name' ? ' name-error' : ''}"
					aria-invalid={problem === 'name' ? true : undefined}
				/>
				<p class="muted small" id="name-hint">{m.shortlist_name_hint()}</p>
				{#if problem === 'name'}
					<p class="field-error" id="name-error" role="alert">{m.shortlist_error_name()}</p>
				{/if}
			</div>
			<div class="field">
				<label for="list-greeting">{m.shortlist_greeting()}</label>
				<textarea
					id="list-greeting"
					name="greeting"
					rows="3"
					maxlength={SHORTLIST_LIMITS.greeting}
					aria-invalid={problem === 'greeting' ? true : undefined}
					aria-describedby={problem === 'greeting' ? 'greeting-error' : undefined}
					defaultValue={values?.greeting ?? ''}></textarea>
				{#if problem === 'greeting'}
					<p class="field-error" id="greeting-error" role="alert">{m.shortlist_error_greeting()}</p>
				{/if}
			</div>
			<div class="field">
				<label for="list-days">{m.shortlist_days()}</label>
				<input
					id="list-days"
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
				<label for="list-language">{m.shortlist_language()}</label>
				<select id="list-language" name="language" value={values?.language ?? data.language}>
					<option value="sv">{m.language_sv()}</option>
					<option value="en">{m.language_en()}</option>
				</select>
			</div>
			{#if problem === 'homes'}<p class="error" role="alert">{m.shortlist_error_homes()}</p>{/if}
			{#if problem === 'failed'}<p class="error" role="alert">{m.error_generic()}</p>{/if}
			<button type="submit" disabled={pending}>{m.shortlist_create()}</button>
		</form>
	</section>
{/if}

{#snippet again(list: (typeof data.lists)[number])}
	{#if list.listingIds.length > 0}
		<!-- eslint-disable svelte/no-navigation-without-resolve -- resolved in listHref -->
		<a href={listHref(list.listingIds)} aria-describedby="list-title-{list.id}">
			{m.shortlist_again()}
		</a>
		<!-- eslint-enable svelte/no-navigation-without-resolve -->
	{/if}
{/snippet}

{#if data.home && !data.homeLink}
	<p>
		{m.shortlist_home_no_link()}
		<a class="tap" href={resolve('/(app)/listings/[id]', { id: data.home })}>
			{m.shortlist_home_back()}
		</a>
	</p>
{/if}

<section aria-labelledby="lists-title">
	<!-- The page's own title says it when nothing else stands above. -->
	<h2 id="lists-title" class:visually-hidden={data.homes.length === 0}>{m.shortlist_links()}</h2>
	{#if data.lists.length === 0}
		<p class="muted">{m.shortlist_none()}</p>
	{:else}
		<ul class="share-links">
			{#each data.lists as list (list.id)}
				{@const state = linkState(list)}
				{@const isNew = data.created === list.id}
				{@const cameFor = data.homeLink === list.id}
				<li class="share-link" class:ended={state !== 'active'} class:fresh={isNew || cameFor}>
					<div class="share-link-head">
						<h3 class="share-link-title" id="list-title-{list.id}" tabindex="-1">{list.name}</h3>
						<span class="stamp" class:good={state === 'active'}>
							{state === 'active'
								? m.summary_link_active()
								: state === 'expired'
									? m.summary_link_expired()
									: m.shortlist_revoked()}
						</span>
					</div>
					<!-- One home's page is called by its address already. -->
					{#if list.names.length > 0 && !list.whole_home}
						<p class="share-link-meta">{list.names.join(', ')}</p>
					{/if}
					<p class="share-link-meta">
						{list.listingIds.length === 1
							? m.shortlist_count_one()
							: m.shortlist_count({ count: list.listingIds.length })} ·
						{state === 'active'
							? m.summary_link_meta({
									created: date(list.created_at),
									expires: date(list.expires_at)
								})
							: m.summary_link_meta_ended({
									created: date(list.created_at),
									ended: date(list.revoked_at ?? list.expires_at)
								})}
					</p>
					<p class="share-link-meta">
						{list.views.count === 0
							? m.summary_link_views_none()
							: list.views.count === 1
								? m.summary_link_views_one()
								: m.summary_link_views({ count: list.views.count })}{#if list.views.last}, {m.summary_link_last_view(
								{ date: date(list.views.last) }
							)}{/if}
					</p>
					{#if isNew && state === 'active'}
						<p class="success">
							{canShare ? m.shortlist_created() : m.shortlist_created_copy()}
						</p>
					{/if}
					<div class="share-link-actions">
						{#if state === 'active'}
							<div class="send">
								{#if canShare}
									<button
										type="button"
										class={isNew ? undefined : 'secondary'}
										aria-describedby="list-title-{list.id}"
										onclick={() => share(list)}
									>
										{m.shortlist_send()}
									</button>
								{/if}
								<button
									type="button"
									class="secondary"
									aria-describedby="list-title-{list.id}"
									onclick={() => copy(list)}
								>
									{copied === list.id ? m.summary_link_copied() : m.summary_link_copy()}
								</button>
							</div>
							<!-- eslint-disable svelte/no-navigation-without-resolve -- the full share URL -->
							<a
								href={list.url}
								target="_blank"
								rel="noopener"
								aria-describedby="list-title-{list.id}"
							>
								{m.summary_link_open()}
							</a>
							<!-- eslint-enable svelte/no-navigation-without-resolve -->
							{#if !list.whole_home}{@render again(list)}{/if}
							<form
								method="POST"
								action="?/revoke"
								class="inline"
								use:enhance={confirmed(() => m.shortlist_revoke_confirm(), kept())}
							>
								<input type="hidden" name="id" value={list.id} />
								<button type="submit" class="danger" aria-describedby="list-title-{list.id}">
									{m.shortlist_revoke()}
								</button>
							</form>
						{:else}
							{#if !list.whole_home}{@render again(list)}{/if}
							<form method="POST" action="?/remove" class="inline" use:enhance={kept()}>
								<input type="hidden" name="id" value={list.id} />
								<button type="submit" class="link" aria-describedby="list-title-{list.id}">
									{m.summary_link_delete()}
								</button>
							</form>
						{/if}
					</div>
					{#if state === 'active' && uncopied === list.id}
						<label class="by-hand">
							<span class="error small" role="alert">{m.share_copy_failed()}</span>
							<input id="url-{list.id}" value={list.url} readonly />
						</label>
					{/if}
					{#if state === 'active' && list.whole_home}
						<details open={cameFor}>
							<summary>{m.shortlist_greeting_edit()}</summary>
							<form
								method="POST"
								action="?/greet"
								use:enhance={kept({ reset: false, navigate: false })}
							>
								<input type="hidden" name="id" value={list.id} />
								<label class="visually-hidden" for="greeting-{list.id}">
									{m.shortlist_greeting_edit()}
								</label>
								<textarea
									id="greeting-{list.id}"
									name="greeting"
									rows="3"
									maxlength={SHORTLIST_LIMITS.greeting}
									aria-describedby="greeting-hint-{list.id}"
									defaultValue={list.greeting ?? ''}></textarea>
								<p class="muted small" id="greeting-hint-{list.id}">
									{m.shortlist_greeting_hint()}
								</p>
								<button type="submit" class="secondary">{m.shortlist_greeting_save()}</button>
								<!-- Always there, so a screen reader hears what is put in it. -->
								<p class="small success" role="status">
									{form && 'greeted' in form && form.greeted === list.id
										? form.empty
											? m.shortlist_greeting_removed()
											: m.shortlist_greeting_saved()
										: ''}
								</p>
								{#if form && 'greetError' in form && form.greetError === list.id}
									<p class="field-error" role="alert">
										{form.tooLong ? m.shortlist_error_greeting() : m.error_generic()}
									</p>
								{/if}
							</form>
						</details>
					{/if}
					{#if form && 'listError' in form && form.listError === list.id}
						<p class="error" role="alert">{m.error_generic()}</p>
					{/if}
				</li>
			{/each}
		</ul>
	{/if}
</section>

{#if data.homes.length === 0}
	<p class="more">
		{m.shortlist_pick_first()}
		<a class="tap" href={resolve('/(app)/ongoing')}>{m.shortlist_pick_link()}</a>
	</p>
{/if}

<style>
	.picked {
		list-style: none;
		padding: 0;
		margin: 0 0 0.75rem;
		overflow-wrap: anywhere;
	}

	.picked li {
		display: flex;
		gap: 0.75rem;
		padding-block: 0.5rem;
		border-bottom: 1px solid var(--color-border);
	}

	.picked :global(.thumb) {
		flex: none;
		width: 4.5rem;
		height: 3.5rem;
		object-fit: cover;
		border-radius: var(--radius);
	}

	.shows {
		margin-top: 0;
	}

	.about {
		min-width: 0;
	}

	.about p {
		margin: 0;
	}

	.name {
		font-weight: 700;
	}

	.drop,
	.share-link-actions > a {
		display: inline-flex;
		align-items: center;
		min-height: 2.75rem;
	}

	.send {
		display: flex;
		flex: 1 1 100%;
		flex-wrap: wrap;
		gap: 0.5rem;
	}

	.send button {
		flex: 1 1 8rem;
		max-width: 16rem;
	}

	.share-link-actions .inline button {
		margin: 0;
	}

	.by-hand input {
		width: 100%;
	}

	details summary {
		display: flex;
		align-items: center;
		min-height: 2.75rem;
	}

	details textarea {
		width: 100%;
	}

	details p {
		margin: 0.25rem 0 0.6rem;
	}

	details [role='status']:empty {
		display: none;
	}

	.more {
		margin-top: 1.25rem;
	}

	/* Away from the everyday buttons. */
	.share-link-actions form {
		margin-inline-start: auto;
	}
</style>
