<script lang="ts">
	import { enhance, type SubmitFunction } from '$app/forms';
	import { resolve } from '$app/paths';
	import { formatNumber, formatRent, sourceText } from '#lib/listings/labels.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const locale = $derived(getLocale() === 'sv' ? 'sv-SE' : 'en-GB');
	const formatTime = (iso: string | null) =>
		iso
			? new Date(iso).toLocaleString(locale, {
					dateStyle: 'short',
					timeStyle: 'short',
					timeZone: 'Europe/Stockholm'
				})
			: '–';

	/** The form whose request is running: its button is disabled until the answer comes back. */
	let pending = $state<string | null>(null);

	function submitting(key: string): SubmitFunction {
		return () => {
			pending = key;
			return async ({ update }) => {
				await update({ reset: false });
				pending = null;
			};
		};
	}

	const search = (q: string) => `${resolve('/(app)/admin/listings')}?q=${encodeURIComponent(q)}`;
</script>

<svelte:head>
	<title>{m.admin_nav_listings()} · {m.admin_title()} · {m.app_name()}</title>
</svelte:head>

<h1>{m.admin_nav_listings()}</h1>
<p class="muted">{m.admin_listings_intro()}</p>

<form method="GET" class="lookup" data-sveltekit-keepfocus>
	<label>
		{m.admin_listings_query_label()}
		<input name="q" value={data.query} required autocomplete="off" maxlength="2000" />
	</label>
	<button type="submit">{m.admin_listings_find()}</button>
</form>

{#if data.loadError}
	<p class="error" role="alert">{m.error_generic()}</p>
{:else if data.listings && data.listings.length === 0}
	<p class="muted" role="status">{m.admin_listings_none()}</p>
{/if}

{#each data.listings ?? [] as listing (listing.id)}
	{@const mine = form && 'listing' in form && form.listing === listing.id}
	<section class="card" aria-labelledby={`listing-${listing.id}`}>
		<h2 id={`listing-${listing.id}`}>
			{listing.title ?? listing.address ?? m.admin_listings_untitled()}
			{#if listing.removed_by_admin_at}
				<span class="stamp">{m.admin_listings_removed_by_admin()}</span>
			{:else if listing.removed_at}
				<span class="badge muted">{m.admin_listings_removed()}</span>
			{:else}
				<span class="stamp good">{m.admin_listings_live()}</span>
			{/if}
		</h2>
		<p class="muted small"><code>{listing.id}</code></p>
		<p>
			{[
				listing.address,
				listing.area,
				listing.rooms === null
					? null
					: m.admin_listings_rooms({ rooms: formatNumber(listing.rooms) }),
				listing.size_m2 === null ? null : `${formatNumber(listing.size_m2)} m²`,
				listing.rent_sek === null ? null : formatRent(listing.rent_sek)
			]
				.filter(Boolean)
				.join(' · ')}
		</p>
		<p class="muted small">
			{m.admin_listings_meta({
				first: formatTime(listing.first_seen_at),
				last: formatTime(listing.last_seen_at),
				households: listing.households
			})}
			{#if listing.removed_at}
				· {m.admin_listings_removed_at({ at: formatTime(listing.removed_at) })}
			{/if}
			{#if listing.entered_by_hand}
				· {m.admin_listings_by_hand()}
			{/if}
		</p>

		<h3>{m.admin_listings_sources_title()}</h3>
		<ul class="sources">
			{#each listing.sources as source (source.id)}
				<li>
					<p>
						<strong>{sourceText(source.source)}</strong>
						<code class="small">{source.external_id}</code>
						{#if source.removed_at}
							<span class="badge muted">{m.admin_listings_removed()}</span>
						{/if}
					</p>
					{#if source.url}
						<p class="small url">
							<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- an external source link -->
							<a href={source.url} target="_blank" rel="noopener noreferrer">{source.url}</a>
						</p>
					{/if}
					<p class="muted small">
						{m.admin_listings_source_meta({
							first: formatTime(source.first_seen_at),
							last: formatTime(source.last_seen_at)
						})}
					</p>
					{#if listing.sources.length > 1}
						<form method="POST" action="?/split" use:enhance={submitting(`split-${source.id}`)}>
							<input type="hidden" name="listing" value={listing.id} />
							<input type="hidden" name="source" value={source.id} />
							<button type="submit" class="secondary" disabled={pending === `split-${source.id}`}>
								{m.admin_listings_split()}
							</button>
						</form>
					{/if}
				</li>
			{/each}
		</ul>
		{#if listing.sources.length > 1}
			<p class="muted small">{m.admin_listings_split_hint()}</p>
		{/if}

		{#if listing.removed_by_admin_at}
			<form method="POST" action="?/restore" use:enhance={submitting(`restore-${listing.id}`)}>
				<input type="hidden" name="id" value={listing.id} />
				<button type="submit" class="secondary" disabled={pending === `restore-${listing.id}`}>
					{m.admin_listings_restore()}
				</button>
			</form>
		{:else}
			<form method="POST" action="?/remove" use:enhance={submitting(`remove-${listing.id}`)}>
				<input type="hidden" name="id" value={listing.id} />
				<button type="submit" class="danger" disabled={pending === `remove-${listing.id}`}>
					{m.admin_listings_remove()}
				</button>
			</form>
			<p class="muted small">{m.admin_listings_remove_hint()}</p>
		{/if}

		{#if mine && form}
			{#if 'listingError' in form && form.listingError}
				<p class="error" role="alert">{form.listingError}</p>
			{:else if 'split' in form && form.split}
				<p class="success" role="status">
					{m.admin_listings_split_done()}
					<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- search() resolves the path -->
					<a href={search(form.split)}>{m.admin_listings_open_new()}</a>
				</p>
			{:else if 'done' in form && form.done === 'removed'}
				<p class="success" role="status">{m.admin_listings_removed_done()}</p>
			{:else if 'done' in form && form.done === 'restored'}
				<p class="success" role="status">{m.admin_listings_restored_done()}</p>
			{/if}
		{/if}
	</section>
{/each}

<style>
	.lookup {
		display: flex;
		flex-wrap: wrap;
		align-items: end;
		gap: 0.5rem;
		margin-block: 1rem;
	}

	.lookup label {
		flex: 1 1 18rem;
	}

	.sources {
		list-style: none;
		padding: 0;
		margin: 0 0 0.5rem;
		display: grid;
		gap: 0.75rem;
	}

	.sources p {
		margin: 0;
	}

	.url {
		overflow-wrap: anywhere;
	}

	h2 .stamp,
	h2 .badge {
		vertical-align: middle;
		margin-inline-start: 0.5rem;
	}
</style>
