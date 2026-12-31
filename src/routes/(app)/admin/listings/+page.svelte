<script lang="ts">
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import { adminTime } from '#lib/admin-dates.ts';
	import { AdminForms } from '#lib/admin-forms.svelte.ts';
	import { formatCoordinates } from '#lib/area.ts';
	import { formatNumber, formatRent, sourceText } from '#lib/listings/labels.ts';
	import { externalMapUrl } from '#lib/map/pins.ts';
	import { confirmed } from '#lib/optimistic/optimistic.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const forms = new AdminForms();
	/** Whether a listing's correction form is open, once it has been opened or closed. */
	const correcting = $state<Record<string, boolean>>({});

	/** A form's address with the search in it: without it the answer would come to an empty page. */
	const action = (name: string) => `?/${name}&q=${encodeURIComponent(data.query)}`;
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
		<input
			name="q"
			value={data.query}
			required
			autocomplete="off"
			maxlength="2000"
			placeholder={m.admin_listings_query_example()}
		/>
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
				first: adminTime(listing.first_seen_at),
				last: adminTime(listing.last_seen_at),
				households: listing.households
			})}
			{#if listing.removed_at}
				· {m.admin_listings_removed_at({ at: adminTime(listing.removed_at) })}
			{/if}
			{#if listing.entered_by_hand}
				· {m.admin_listings_by_hand()}
			{/if}
		</p>

		{#if !listing.entered_by_hand}
			{@const typed = mine && form && 'typed' in form ? form.typed : null}
			{@const wrong = Boolean(mine && form && 'positionError' in form && form.positionError)}
			{@const fix = listing.correction}
			{@const mapUrl = externalMapUrl({ ...listing, position_looked_up: true })}
			<h3>{m.admin_listings_place_title()}</h3>
			<p>
				{#if listing.lat === null || listing.lng === null}
					<strong>{m.admin_listings_place_none()}</strong>
				{:else}
					{@const place = externalMapUrl({ ...listing, position_looked_up: false })}
					<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- an external map -->
					<a href={place} target="_blank" rel="noopener noreferrer">
						{formatCoordinates({ lat: listing.lat, lng: listing.lng })}
					</a>
					· {fix?.lat != null
						? m.admin_listings_place_corrected()
						: listing.position_looked_up
							? m.admin_listings_place_looked_up()
							: m.admin_listings_place_source()}
				{/if}
			</p>
			{#if fix?.address != null}
				<p class="muted small">
					{m.admin_listings_address_corrected({
						address: fix.from ?? m.admin_listings_address_missing()
					})}
				</p>
			{/if}
			<details
				bind:open={
					() => correcting[listing.id] ?? (listing.lat === null || Boolean(typed)),
					(open) => (correcting[listing.id] = open)
				}
			>
				<summary>{m.admin_listings_correct()}</summary>
				<form
					method="POST"
					action={action('correct')}
					class="correct"
					use:enhance={forms.submit(`correct-${listing.id}`)}
				>
					<input type="hidden" name="id" value={listing.id} />
					<label>
						{m.admin_listings_address_label()}
						<input
							name="address"
							value={typed?.address ?? listing.address ?? ''}
							maxlength="200"
							autocomplete="off"
						/>
					</label>
					<label>
						{m.admin_listings_position_label()}
						<input
							name="position"
							value={typed?.position ??
								(fix?.lat != null && fix.lng != null
									? formatCoordinates({ lat: fix.lat, lng: fix.lng })
									: '')}
							autocomplete="off"
							placeholder="55.5565, 14.3532"
							aria-invalid={wrong || undefined}
							aria-describedby={`position-hint-${listing.id}${wrong ? ` position-error-${listing.id}` : ''}`}
						/>
					</label>
					{#if wrong}
						<p class="error" role="alert" id={`position-error-${listing.id}`}>
							{m.admin_listings_position_error()}
						</p>
					{/if}
					<p class="muted small" id={`position-hint-${listing.id}`}>
						{m.admin_listings_position_hint()}
						{#if mapUrl}
							<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- an external map -->
							<a href={mapUrl} target="_blank" rel="noopener noreferrer">
								{m.admin_listings_position_find()}
							</a>
						{/if}
					</p>
					<button type="submit" disabled={forms.pending === `correct-${listing.id}`}>
						{m.admin_listings_correct_save()}
					</button>
				</form>
				<p class="muted small">{m.admin_listings_correct_hint()}</p>
			</details>
			{#if fix}
				<form
					method="POST"
					action={action('uncorrect')}
					use:enhance={forms.submit(`uncorrect-${listing.id}`, { reset: true })}
				>
					<input type="hidden" name="id" value={listing.id} />
					<button
						type="submit"
						class="secondary"
						disabled={forms.pending === `uncorrect-${listing.id}`}
					>
						{m.admin_listings_uncorrect()}
					</button>
				</form>
			{/if}
			{#if mine && form && 'done' in form && form.done === 'corrected'}
				<p class="success" role="status" data-answer>{m.admin_listings_corrected_done()}</p>
			{:else if mine && form && 'done' in form && form.done === 'uncorrected'}
				<p class="success" role="status" data-answer>{m.admin_listings_uncorrected_done()}</p>
			{/if}
		{/if}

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
							first: adminTime(source.first_seen_at),
							last: adminTime(source.last_seen_at)
						})}
					</p>
					{#if listing.sources.length > 1}
						<form
							method="POST"
							action={action('split')}
							use:enhance={confirmed(
								() => m.admin_listings_split_confirm({ source: sourceText(source.source) }),
								forms.submit(`split-${source.id}`)
							)}
						>
							<input type="hidden" name="listing" value={listing.id} />
							<input type="hidden" name="source" value={source.id} />
							<button
								type="submit"
								class="secondary"
								disabled={forms.pending === `split-${source.id}`}
							>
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
			<form
				method="POST"
				action={action('restore')}
				use:enhance={forms.submit(`restore-${listing.id}`)}
			>
				<input type="hidden" name="id" value={listing.id} />
				<button
					type="submit"
					class="secondary"
					disabled={forms.pending === `restore-${listing.id}`}
				>
					{m.admin_listings_restore()}
				</button>
			</form>
		{:else}
			<form
				method="POST"
				action={action('remove')}
				use:enhance={forms.submit(`remove-${listing.id}`)}
			>
				<input type="hidden" name="id" value={listing.id} />
				<button type="submit" class="danger" disabled={forms.pending === `remove-${listing.id}`}>
					{m.admin_listings_remove()}
				</button>
			</form>
			<p class="muted small">{m.admin_listings_remove_hint()}</p>
		{/if}

		{#if mine && form}
			{#if 'listingError' in form && form.listingError}
				<p class="error" role="alert">{form.listingError}</p>
			{:else if 'split' in form && form.split}
				<p class="success" role="status" data-answer>
					{m.admin_listings_split_done()}
					<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- search() resolves the path -->
					<a href={search(form.split)}>{m.admin_listings_open_new()}</a>
				</p>
			{:else if 'done' in form && form.done === 'removed'}
				<p class="success" role="status" data-answer>{m.admin_listings_removed_done()}</p>
			{:else if 'done' in form && form.done === 'restored'}
				<p class="success" role="status" data-answer>{m.admin_listings_restored_done()}</p>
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

	.correct {
		display: grid;
		gap: 0.75rem;
		margin-block: 0.75rem;
	}

	.correct p {
		margin: 0;
	}

	.correct button {
		justify-self: start;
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
