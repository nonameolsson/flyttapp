<script lang="ts">
	import { tick } from 'svelte';
	import { enhance, type SubmitFunction } from '$app/forms';
	import { goto } from '$app/navigation';
	import { memberPhoto } from '#lib/finance/photo.ts';
	import { joinNames } from '#lib/finance/summary.ts';
	import { keyboardPick } from '#lib/listings/keyboard-pick.ts';
	import { confirmed, refocus, saveFailure } from '#lib/optimistic/optimistic.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';

	/**
	 * Photos for landlords (spec 7.5), folded beside the introduction: one of
	 * both members, or one of each. The kind that is not chosen is kept. A file
	 * is made small in the browser before it is sent.
	 */
	let {
		own,
		both,
		links,
		shown,
		withPhoto
	}: {
		own: { id: string; name: string; src: string | null }[];
		both: { src: string; inUse: boolean } | null;
		/** How many links in use show photos, and how many do not. */
		links: { showing: number; without: number };
		/** Whether photos are among the parts chosen for the summary. */
		shown: boolean;
		/** This page's address with photos chosen as well. */
		withPhoto: string;
	} = $props();

	type Kind = 'both' | 'each';

	let anyOwn = $derived(own.some((photo) => photo.src !== null));
	let any = $derived(anyOwn || both !== null);
	/** As saved. Without any photo, one of both is the shorter way. */
	const savedKind = (): Kind => {
		if (own.length < 2) return 'each';
		if (both) return both.inUse ? 'both' : 'each';
		return anyOwn ? 'each' : 'both';
	};
	/** What is picked here. It stays when its photo is removed, so its place does not go away. */
	let picked = $state<Kind | null>(null);
	let kind = $derived(own.length > 1 ? (picked ?? savedKind()) : 'each');
	let slots = $derived(
		kind === 'both'
			? [
					{
						id: 'both',
						name: joinNames(
							own.map((photo) => photo.name),
							getLocale()
						),
						src: both?.src ?? null
					}
				]
			: own
	);
	/** A kind without a photo is not shown until it has one: landlords still see the other. */
	let waiting = $derived.by(() => {
		if (!shown || slots.some((slot) => slot.src !== null)) return '';
		if (kind === 'both') return anyOwn ? m.summary_photo_until_both() : '';
		return both?.inUse ? m.summary_photo_until_each() : '';
	});

	/** Whose photo is being changed, and whether a photo is on its way. */
	let busy = $state<{ id: string; sending: boolean } | null>(null);
	/** One line for the whole card, so that it stays when what was changed is gone. */
	let answer = $state<{ text: string; failed?: boolean; toPreview?: boolean } | null>(null);
	let ready: Blob | null = null;

	const showInSummary = () =>
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- this page with one more choice
		goto(withPhoto, { replace: true, reset: false });

	/** What a change means for landlords who already have a link. */
	function onLinks(added: boolean): string[] {
		const { showing, without } = links;
		const lines: string[] = [];
		if (showing > 0) {
			lines.push(
				showing === 1
					? m.summary_photo_links_showing_one()
					: m.summary_photo_links_showing({ count: showing })
			);
		}
		if (added && without > 0) {
			lines.push(
				without === 1
					? m.summary_photo_links_without_one()
					: m.summary_photo_links_without({ count: without })
			);
		}
		return lines;
	}

	async function chosen(input: HTMLInputElement, id: string) {
		const file = input.files?.[0];
		const form = input.form;
		if (!file || !form || busy) return;
		busy = { id, sending: true };
		answer = null;
		ready = await memberPhoto(file);
		// So that the same file can be picked again.
		input.value = '';
		if (ready) {
			form.requestSubmit();
			return;
		}
		busy = null;
		answer = { text: m.summary_photo_unreadable(), failed: true };
	}

	/** Sends a change; `done` says what it did once it is saved. */
	function saving(id: string, sending: boolean, done: () => string[]): SubmitFunction {
		return ({ formData, submitter, cancel }) => {
			if (sending) {
				if (!ready) return cancel();
				formData.set('photo', ready, 'photo.jpg');
				ready = null;
			}
			busy = { id, sending };
			picked = kind;
			// The button says it while a photo is sent.
			answer = sending ? null : { text: m.summary_photo_saving() };
			saveFailure.clear();
			return async ({ result, update }) => {
				// Without an answer the page stays: `update()` would show the error page.
				if (result.type !== 'error') await update({ navigate: false, reset: false });
				const saved = result.type === 'success';
				// A photo just added is meant to be seen.
				if (saved && sending && !shown) await showInSummary();
				if (!saved) picked = null;
				busy = null;
				answer = saved
					? { text: done().join(' '), toPreview: shown && slots.some((slot) => slot.src !== null) }
					: { text: m.summary_photo_failed(), failed: true };
				await tick();
				void refocus(() =>
					submitter?.isConnected
						? submitter
						: (document.getElementById(`photo-${id}`) ??
							document.getElementById(`photo-kind-${kind}`))
				);
			};
		};
	}

	let kindForm = $state<HTMLFormElement>();
	/** A kind that has a photo is saved at once; one without waits for its first photo. */
	function pick() {
		if (!kindForm) return;
		picked = new FormData(kindForm).get('kind') as Kind;
		answer = null;
		if (kind !== savedKind() && slots.some((slot) => slot.src !== null)) kindForm.requestSubmit();
	}

	const kindSaved = () => [
		!shown
			? m.summary_photo_kind_saved()
			: kind === 'both'
				? m.summary_photo_kind_both_saved()
				: m.summary_photo_kind_each_saved(),
		...onLinks(false)
	];

	const removed = (id: string) => () => [
		m.summary_photo_removed(),
		...(id === 'both' && anyOwn && shown ? [m.summary_photo_removed_own()] : [])
	];

	const removeQuestion = (slot: { id: string; name: string }) =>
		[
			m.summary_photo_remove_confirm({ name: slot.name }),
			...(slot.id === 'both' && anyOwn && (shown || links.showing > 0)
				? [m.summary_photo_remove_confirm_own()]
				: [])
		].join(' ');
</script>

<details class="card choices" id="photo">
	<summary>{any ? m.summary_photo_change_title() : m.summary_photo_add_title()}</summary>
	<p class="muted small">{m.summary_photo_hint()}</p>
	{#if own.length > 1}
		<form
			method="POST"
			action="?/photoKind"
			bind:this={kindForm}
			onchange={pick}
			use:enhance={saving('kind', false, kindSaved)}
		>
			<fieldset disabled={busy?.sending} {@attach keyboardPick(pick)}>
				<legend class="visually-hidden">{m.summary_photo_kind()}</legend>
				<label>
					<input
						type="radio"
						name="kind"
						value="both"
						id="photo-kind-both"
						checked={kind === 'both'}
					/>
					{m.summary_photo_kind_both()}
				</label>
				<label>
					<input
						type="radio"
						name="kind"
						value="each"
						id="photo-kind-each"
						checked={kind === 'each'}
					/>
					{m.summary_photo_kind_each()}
				</label>
			</fieldset>
		</form>
	{/if}
	{#if slots.some((slot) => slot.src === null)}
		<p class="muted small">{m.summary_photo_advice()}</p>
	{/if}
	<ul>
		{#each slots as slot (slot.id)}
			<li class:wide={slot.id === 'both'}>
				{#if slot.src}
					<img src={slot.src} alt={m.summary_photo_alt({ name: slot.name })} />
				{:else}
					<span class="none" aria-hidden="true">
						<svg viewBox="0 0 24 24" width="32" height="32" fill="currentColor">
							<circle cx="12" cy="8" r="4.5" />
							<path d="M3 21.5c0-5 4-7.5 9-7.5s9 2.5 9 7.5z" />
						</svg>
						{#if slot.id === 'both'}
							<svg viewBox="0 0 24 24" width="32" height="32" fill="currentColor">
								<circle cx="12" cy="8" r="4.5" />
								<path d="M3 21.5c0-5 4-7.5 9-7.5s9 2.5 9 7.5z" />
							</svg>
						{/if}
					</span>
				{/if}
				<div class="member">
					<p class="name" id="photo-name-{slot.id}">{slot.name}</p>
					{#if !slot.src}<p class="muted small">{m.summary_photo_none()}</p>{/if}
					<div class="buttons">
						<form
							method="POST"
							action="?/photo"
							enctype="multipart/form-data"
							use:enhance={saving(slot.id, true, () => [m.summary_photo_saved(), ...onLinks(true)])}
						>
							<input type="hidden" name="member" value={slot.id} />
							<input
								type="file"
								accept="image/*"
								hidden
								id="photo-file-{slot.id}"
								onchange={(event) => chosen(event.currentTarget, slot.id)}
							/>
							<button
								type="button"
								class="secondary"
								id="photo-{slot.id}"
								aria-describedby="photo-name-{slot.id}"
								aria-disabled={busy !== null || undefined}
								onclick={() =>
									busy === null && document.getElementById(`photo-file-${slot.id}`)?.click()}
							>
								{busy?.sending && busy.id === slot.id
									? m.summary_photo_saving()
									: slot.src
										? m.summary_photo_replace()
										: m.summary_photo_choose()}
							</button>
						</form>
						{#if slot.src}
							<form
								method="POST"
								action="?/removePhoto"
								use:enhance={confirmed(
									() => removeQuestion(slot),
									saving(slot.id, false, removed(slot.id))
								)}
							>
								<input type="hidden" name="member" value={slot.id} />
								<button
									type="submit"
									class="link"
									aria-describedby="photo-name-{slot.id}"
									disabled={busy !== null}
								>
									{m.summary_photo_remove()}
								</button>
							</form>
						{/if}
					</div>
				</div>
			</li>
		{/each}
	</ul>
	<p class="small" class:error={answer?.failed} role="status">{answer?.text ?? waiting}</p>
	{#if answer?.toPreview}<a class="small to-preview" href="#preview">
			{m.summary_to_preview()}
		</a>{/if}
	{#if any && !shown}
		<p class="small">
			{m.summary_photo_not_shown()}
			<button type="button" class="link" onclick={showInSummary}>{m.summary_photo_show()}</button>
		</p>
	{/if}
</details>

<style>
	summary {
		display: flex;
		align-items: center;
		min-height: 2.75rem;
		cursor: pointer;
		font-weight: 700;
	}

	.card {
		display: block;
		padding-block: 0.25rem;
	}

	.card[open] {
		padding-bottom: 1rem;
	}

	p {
		margin: 0;
		max-width: 65ch;
	}

	form {
		margin: 0;
	}

	fieldset {
		display: flex;
		flex-wrap: wrap;
		gap: 0 1.5rem;
		margin: 0.25rem 0;
		padding: 0;
		border: 0;
		background: none;
	}

	label {
		display: inline-flex;
		align-items: center;
		gap: 0.5rem;
		min-height: 2.75rem;
		cursor: pointer;
	}

	input[type='radio'] {
		margin: 0;
	}

	ul {
		display: grid;
		gap: 1rem;
		margin: 0.75rem 0;
		padding: 0;
		list-style: none;
	}

	/* The text goes under the photo when it does not fit beside it. */
	li {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-start;
		gap: 0.75rem;
		margin: 0;
	}

	img,
	.none {
		flex: none;
		width: 5rem;
		border: 1px solid var(--color-border);
		border-radius: var(--radius);
	}

	/* Two faces need the room of two. */
	.wide img,
	.wide .none {
		width: min(10rem, 100%);
	}

	.none {
		display: flex;
		align-items: center;
		justify-content: center;
		height: 6rem;
		color: var(--color-muted);
		border-style: dashed;
		border-color: var(--color-keyline);
	}

	.member {
		flex: 1 1 min(100%, 8.5rem);
		min-width: 0;
	}

	.name {
		font-weight: 700;
		overflow-wrap: anywhere;
	}

	.buttons {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.25rem 0.75rem;
		margin-top: 0.25rem;
	}

	button,
	.to-preview {
		min-height: 2.75rem;
	}

	.to-preview {
		display: inline-flex;
		align-items: center;
	}
</style>
