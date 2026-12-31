<script lang="ts">
	import { untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import { formatShortDate, listingName } from '#lib/listings/labels.ts';
	import { kept, refocus } from '#lib/optimistic/optimistic.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import SendLink from '#lib/SendLink.svelte';
	import { SHORTLIST_LIMITS } from '#lib/shortlist.ts';
	import type { HomePart } from '#lib/supabase/database.types.ts';
	import { itemLabel } from '#lib/viewing.ts';
	import type { PageProps } from './$types';
	import '#lib/finance/finance.css';

	let { data, form }: PageProps = $props();

	const partLabel: Record<HomePart, () => string> = {
		photos: m.home_page_part_photos,
		facts: m.home_page_part_facts,
		description: m.home_page_part_description,
		ad: m.home_page_part_ad
	};
	const day = (iso: string) => formatShortDate(iso, 'Europe/Stockholm');

	// Read once: what is ticked stays when the page's data comes again.
	let chosen = $state(untrack(() => structuredClone(data.chosen)));
	let photoIds = $derived(data.photos.map(({ id }) => id));
	let noteIds = $derived(data.notes.map(({ id }) => id));
	/** Whether a tick has changed. What the other member has removed meanwhile does not count. */
	const changed = (all: string[], now: string[], saved: string[]) =>
		all.some((one) => now.includes(one) !== saved.includes(one));
	let unsaved = $derived(
		changed(data.offered, chosen.parts, data.chosen.parts) ||
			changed(photoIds, chosen.photo, data.chosen.photo) ||
			changed(noteIds, chosen.note, data.chosen.note) ||
			chosen.greeting.trim() !== data.chosen.greeting
	);

	let pending = $state(false);
	/** The last try was saved. */
	let done = false;
	let saveButton = $state<HTMLButtonElement>();
	let saving = kept({
		reset: false,
		navigate: false,
		settled: () => {
			pending = false;
			// Off while it waited, the button let go of the keyboard's place. After a
			// save, sending the link is next, and it stands below what was chosen.
			void refocus(() => (done ? document.getElementById('link-title') : saveButton));
		},
		after: (type) => (done = type === 'success')
	});
	let problem = $derived(form && 'problem' in form ? form.problem : null);
</script>

<svelte:head>
	<title>{m.home_page_title()} · {listingName(data.listing)} · {m.app_name()}</title>
</svelte:head>

<p class="back">
	<a class="tap" href={resolve('/(app)/listings/[id]', { id: data.listing.id })}>
		← {m.shortlist_home_back()}
	</a>
</p>
<h1>{m.home_page_title()}</h1>
<p>{listingName(data.listing)}</p>
<p class="muted">{m.home_page_lede()}</p>

{#snippet all(name: 'photo' | 'note', ids: string[], title: string)}
	{#if ids.length > 1}
		{@const every = ids.every((id) => chosen[name].includes(id))}
		<button
			type="button"
			class="link all"
			aria-describedby={title}
			onclick={() => (chosen[name] = every ? [] : [...ids])}
		>
			{every ? m.home_page_no() : m.home_page_all()}
		</button>
	{/if}
{/snippet}

<form
	method="POST"
	class="card"
	use:enhance={(input) => {
		pending = true;
		done = false;
		return saving(input);
	}}
>
	<fieldset class="plain">
		<legend>{m.home_page_ad()}</legend>
		<div class="choice-grid">
			{#each data.offered as part (part)}
				<label class="checkbox">
					<input type="checkbox" name="part" value={part} bind:group={chosen.parts} />
					{partLabel[part]()}
				</label>
			{/each}
		</div>
		<!-- A part the ad lacks now is kept, should it come later. -->
		{#each data.chosen.parts.filter((part) => !data.offered.includes(part)) as part (part)}
			<input type="hidden" name="part" value={part} />
		{/each}
		{#if data.textLeftOut}<p class="muted small">{m.share_page_no_text()}</p>{/if}
	</fieldset>

	<fieldset class="plain">
		<legend id="photos-title">{m.home_page_photos()}</legend>
		{#if data.photos.length === 0}
			<p class="muted small">{m.home_page_photos_none()}</p>
		{:else}
			{@render all('photo', photoIds, 'photos-title')}
			<ul class="photos">
				{#each data.photos as photo, i (photo.id)}
					<li>
						<label>
							<input
								type="checkbox"
								name="photo"
								value={photo.id}
								bind:group={chosen.photo}
								aria-label={m.home_page_photo({
									n: i + 1,
									caption: photo.item ? itemLabel(photo.item) : day(photo.created_at)
								})}
							/>
							<img
								src="{resolve('/(app)/listings/[id]/photos/[photo]', {
									id: data.listing.id,
									photo: photo.id
								})}?size=small"
								alt=""
								loading="lazy"
								decoding="async"
							/>
						</label>
					</li>
				{/each}
			</ul>
		{/if}
	</fieldset>

	<fieldset class="plain">
		<legend id="notes-title">{m.home_page_notes()}</legend>
		{#if data.notes.length === 0}
			<p class="muted small">{m.home_page_notes_none()}</p>
		{:else}
			<p class="muted small">{m.home_page_notes_hint()}</p>
			{@render all('note', noteIds, 'notes-title')}
			<ul class="own-notes">
				{#each data.notes as note (note.id)}
					<li>
						<label class="checkbox">
							<input type="checkbox" name="note" value={note.id} bind:group={chosen.note} />
							<span>
								<span class="body">{note.body}</span>
								<span class="muted small">
									{m.viewing_changed_by({
										who: (note.author_id && data.members[note.author_id]) || m.member_unknown(),
										time: day(note.created_at)
									})}
								</span>
							</span>
						</label>
					</li>
				{/each}
			</ul>
		{/if}
	</fieldset>
	<p class="muted small">{m.home_page_later()}</p>

	<div class="field">
		<label for="greeting">{m.shortlist_greeting()}</label>
		<textarea
			id="greeting"
			name="greeting"
			rows="3"
			maxlength={SHORTLIST_LIMITS.greeting}
			bind:value={chosen.greeting}
			aria-invalid={problem === 'greeting' ? true : undefined}
			aria-describedby="greeting-hint{problem === 'greeting' ? ' greeting-error' : ''}"></textarea>
		<p class="muted small" id="greeting-hint">{m.shortlist_greeting_hint()}</p>
		{#if problem === 'greeting'}
			<p class="field-error" id="greeting-error" role="alert">{m.shortlist_error_greeting()}</p>
		{/if}
	</div>

	{#if data.link}<p class="muted small">{m.home_page_live()}</p>{/if}
	{#if problem === 'failed'}<p class="error" role="alert">{m.home_page_failed()}</p>{/if}
	<button type="submit" bind:this={saveButton} disabled={pending}>
		{data.link ? m.home_page_save() : m.shortlist_create()}
	</button>
</form>

{#if data.link}
	<section class="card" aria-labelledby="link-title">
		<h2 id="link-title" tabindex="-1">{m.home_page_link()}</h2>
		<!-- Always there, so a screen reader hears what is put in it. -->
		<p class="small" class:success={!unsaved} role="status">
			{unsaved ? m.home_page_unsaved() : form && 'saved' in form ? m.home_page_saved() : ''}
		</p>
		{#if !unsaved}
			<SendLink url={data.link.url} name={data.link.name} describedby="link-title" main />
			<!-- eslint-disable svelte/no-navigation-without-resolve -- the full share URL -->
			<a class="row" href={data.link.url} target="_blank" rel="noopener">{m.share_page_see()}</a>
			<!-- eslint-enable svelte/no-navigation-without-resolve -->
		{/if}
		<a class="row" href="{resolve('/(app)/shortlists')}?home={data.listing.id}">
			{m.home_page_manage()}
		</a>
	</section>
{/if}

<style>
	form {
		display: grid;
		gap: 1.25rem;
	}

	form > p,
	fieldset p,
	section p {
		margin: 0;
	}

	form > button {
		justify-self: start;
	}

	.all {
		justify-self: start;
		min-height: 2.75rem;
	}

	.photos,
	.own-notes {
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.photos {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(6.5rem, 1fr));
		gap: 0.5rem;
	}

	.photos label {
		position: relative;
		display: block;
		overflow: hidden;
		aspect-ratio: 1;
		margin: 0;
		border: 1px solid var(--color-keyline);
		border-radius: var(--radius);
		cursor: pointer;
	}

	.photos label:has(:checked) {
		outline: 3px solid var(--color-accent);
		outline-offset: -1px;
	}

	.photos label:has(:focus-visible) {
		outline: 3px solid currentColor;
		outline-offset: 2px;
	}

	.photos img {
		display: block;
		width: 100%;
		height: 100%;
		object-fit: cover;
	}

	/* On a plate of its own, so it shows on any photo. */
	.photos input {
		position: absolute;
		top: 0.35rem;
		left: 0.35rem;
		width: 1.5rem;
		height: 1.5rem;
		margin: 0;
		box-shadow: 0 0 0 0.2rem var(--color-surface);
		border-radius: 0.15rem;
	}

	.own-notes li {
		margin: 0;
		border-bottom: 1px solid var(--color-border);
	}

	.own-notes label.checkbox {
		min-height: 2.75rem;
		gap: 0.75rem;
		padding-block: 0.6rem;
	}

	.own-notes input {
		flex: none;
		width: 1.25rem;
		height: 1.25rem;
		margin: 0.1rem 0 0;
	}

	.own-notes label > span {
		min-width: 0;
		overflow-wrap: anywhere;
	}

	.own-notes .body {
		display: block;
		white-space: pre-line;
	}

	section {
		display: grid;
		gap: 0.6rem;
	}

	section h2 {
		margin: 0;
	}

	section [role='status']:empty {
		display: none;
	}

	.row {
		display: inline-flex;
		align-items: center;
		justify-self: start;
		min-height: 2.75rem;
	}
</style>
