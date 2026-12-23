<script lang="ts">
	import { onMount } from 'svelte';
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import { linkState } from '#lib/finance/finance.ts';
	import { formatRent, formatShortDate, listingName } from '#lib/listings/labels.ts';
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
	let creating = kept({ reset: false, after: () => (pending = false) });

	// Only where the phone or browser has a share menu.
	let canShare = $state(false);
	onMount(() => (canShare = 'share' in navigator));

	let copied = $state<string | null>(null);
	async function copy(list: { id: string; url: string }) {
		try {
			await navigator.clipboard.writeText(list.url);
			copied = list.id;
			setTimeout(() => {
				if (copied === list.id) copied = null;
			}, 2500);
		} catch {
			// Clipboard refused: select the field so it can be copied by hand.
			(document.getElementById(`url-${list.id}`) as HTMLInputElement | null)?.select();
		}
	}

	async function share(list: { name: string; url: string }) {
		try {
			await navigator.share({ title: list.name, url: list.url });
		} catch {
			// Closed without sharing.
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
		<h2 id="new-title">{m.shortlist_new()}</h2>
		<h3 class="visually-hidden">{m.shortlist_homes()}</h3>
		<ul class="picked">
			{#each data.homes as home (home.id)}
				<li>
					{[
						listingName(home),
						home.rent_sek === null ? null : formatRent(home.rent_sek),
						home.removed_at ? m.shortlist_home_gone() : null
					]
						.filter(Boolean)
						.join(' · ')}
				</li>
			{/each}
		</ul>
		<p class="muted small">{m.shortlist_shows()}</p>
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
					defaultValue={values?.name ?? ''}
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
{:else}
	<p>
		{m.shortlist_pick_first()}
		<a href="{resolve('/(app)')}?view=saved">{m.shortlist_pick_link()}</a>
	</p>
{/if}

<section class="card" aria-labelledby="lists-title">
	<h2 id="lists-title">{m.shortlist_links()}</h2>
	{#if data.lists.length === 0}
		<p class="muted">{m.shortlist_none()}</p>
	{:else}
		<ul class="share-links">
			{#each data.lists as list (list.id)}
				{@const state = linkState(list)}
				{@const isNew = data.created === list.id}
				<li class="share-link" class:ended={state !== 'active'} class:fresh={isNew}>
					<div class="share-link-head">
						<h3 class="share-link-title" id="list-title-{list.id}">{list.name}</h3>
						<span class="stamp" class:good={state === 'active'}>
							{state === 'active'
								? m.summary_link_active()
								: state === 'expired'
									? m.summary_link_expired()
									: m.summary_link_revoked()}
						</span>
					</div>
					<p class="share-link-meta">
						{list.homes === 1 ? m.shortlist_count_one() : m.shortlist_count({ count: list.homes })} ·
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
						<p class="success" role="status">{m.shortlist_created()}</p>
					{/if}
					{#if state === 'active'}
						<div class="share-link-url">
							<label class="visually-hidden" for="url-{list.id}">{m.shortlist_url()}</label>
							<input id="url-{list.id}" class="url" value={list.url} readonly />
							<button
								type="button"
								class="secondary"
								aria-describedby="list-title-{list.id}"
								onclick={() => copy(list)}
							>
								{copied === list.id ? m.summary_link_copied() : m.summary_link_copy()}
							</button>
						</div>
					{/if}
					<div class="share-link-actions">
						{#if state === 'active'}
							{#if canShare}
								<button
									type="button"
									aria-describedby="list-title-{list.id}"
									onclick={() => share(list)}
								>
									{m.shortlist_send()}
								</button>
							{/if}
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
							<form
								method="POST"
								action="?/revoke"
								class="inline"
								use:enhance={confirmed(() => m.shortlist_revoke_confirm(), kept())}
							>
								<input type="hidden" name="id" value={list.id} />
								<button type="submit" class="danger" aria-describedby="list-title-{list.id}">
									{m.summary_link_revoke()}
								</button>
							</form>
						{:else}
							<form method="POST" action="?/remove" class="inline" use:enhance={kept()}>
								<input type="hidden" name="id" value={list.id} />
								<button type="submit" class="link" aria-describedby="list-title-{list.id}">
									{m.summary_link_delete()}
								</button>
							</form>
						{/if}
					</div>
					{#if form && 'listError' in form && form.listError === list.id}
						<p class="error" role="alert">{m.error_generic()}</p>
					{/if}
				</li>
			{/each}
		</ul>
	{/if}
</section>

<style>
	.picked {
		list-style: none;
		padding: 0;
		margin: 0 0 0.75rem;
		overflow-wrap: anywhere;
	}

	.picked li {
		padding-block: 0.35rem;
		border-bottom: 1px solid var(--color-border);
	}
</style>
