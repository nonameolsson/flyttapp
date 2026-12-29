<script lang="ts">
	import { tick } from 'svelte';
	import { enhance, type SubmitFunction } from '$app/forms';
	import { goto } from '$app/navigation';
	import { memberPhoto } from '#lib/finance/photo.ts';
	import { joinNames } from '#lib/finance/summary.ts';
	import { confirmed, refocus, saveFailure } from '#lib/optimistic/optimistic.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';

	/**
	 * A photo of each member for landlords (spec 7.5), folded beside the
	 * introduction, or one photo that shows both. The file is made small in the
	 * browser before it is sent.
	 */
	let {
		photos,
		shown,
		withPhoto
	}: {
		photos: { id: string; name: string; src: string | null; ofBoth: boolean }[];
		/** Whether photos are among the parts chosen for the summary. */
		shown: boolean;
		/** This page's address with photos chosen as well. */
		withPhoto: string;
	} = $props();

	let any = $derived(photos.some((photo) => photo.src !== null));
	/** The photo that shows both, which stands in for each member's own. */
	let both = $derived(photos.find((photo) => photo.ofBoth && photo.src !== null));
	let everyone = $derived(
		joinNames(
			photos.map((photo) => photo.name),
			getLocale()
		)
	);
	let rows = $derived(
		photos
			// Someone without a photo of their own is in the one of both.
			.filter((photo) => !both || photo.src !== null)
			.map((photo) => ({
				...photo,
				of: photo === both ? everyone : photo.name,
				unused: both !== undefined && photo !== both
			}))
	);
	/** The member whose photo is being changed, and whether a photo is on its way. */
	let busy = $state<{ id: string; sending: boolean } | null>(null);
	let answer = $state<{
		id: string;
		kind: 'saving' | 'saved' | 'removed' | 'both' | 'single' | 'unreadable' | 'failed';
	} | null>(null);
	let ready: Blob | null = null;

	const answerText = {
		saving: m.summary_photo_saving,
		saved: m.summary_photo_saved,
		removed: m.summary_photo_removed,
		both: m.summary_photo_both_saved,
		single: m.summary_photo_single_saved,
		unreadable: m.summary_photo_unreadable,
		failed: m.summary_photo_failed
	};

	const showInSummary = () =>
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- this page with one more choice
		goto(withPhoto, { replace: true, reset: false });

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
		answer = { id, kind: 'unreadable' };
	}

	function saving(id: string, done: 'saved' | 'removed' | 'both'): SubmitFunction {
		return ({ formData, formElement, submitter, cancel }) => {
			const kind = done === 'both' && !formData.has('of_both') ? 'single' : done;
			if (done === 'saved') {
				if (!ready) return cancel();
				formData.set('photo', ready, 'photo.jpg');
				ready = null;
			}
			busy = { id, sending: done === 'saved' };
			// The button says it while a photo is sent.
			answer = busy.sending ? null : { id, kind: 'saving' };
			saveFailure.clear();
			return async ({ result, update }) => {
				// Without an answer the page stays: `update()` would show the error page.
				if (result.type !== 'error') {
					await update({ navigate: false, reset: false });
				}
				// A photo just added is meant to be seen.
				if (result.type === 'success' && done === 'saved' && !shown) await showInSummary();
				// The box says what is saved, not what was tried.
				if (result.type !== 'success' && done === 'both') formElement.reset();
				busy = null;
				answer = { id, kind: result.type === 'success' ? kind : 'failed' };
				await tick();
				void refocus(() =>
					submitter?.isConnected
						? submitter
						: document.getElementById(done === 'both' ? `photo-both-${id}` : `photo-${id}`)
				);
			};
		};
	}
</script>

<details class="card choices" id="photo">
	<summary>{any ? m.summary_photo_change_title() : m.summary_photo_add_title()}</summary>
	<p class="muted small" id="photo-hint">
		{m.summary_photo_hint()}
		{#if photos.length > 1}{m.summary_photo_hint_both()}{/if}
	</p>
	<ul>
		{#each rows as photo (photo.id)}
			<li>
				{#if photo.src}
					<img src={photo.src} alt={m.summary_photo_alt({ name: photo.of })} />
				{:else}
					<span class="none" aria-hidden="true">
						<svg viewBox="0 0 24 24" width="32" height="32" fill="currentColor">
							<circle cx="12" cy="8" r="4.5" />
							<path d="M3 21.5c0-5 4-7.5 9-7.5s9 2.5 9 7.5z" />
						</svg>
					</span>
				{/if}
				<div class="member">
					<p class="name" id="photo-name-{photo.id}">{photo.of}</p>
					{#if !photo.src}<p class="muted small">{m.summary_photo_none()}</p>{/if}
					{#if photo.unused}<p class="muted small">{m.summary_photo_unused()}</p>{/if}
					<div class="buttons">
						<form
							method="POST"
							action="?/photo"
							enctype="multipart/form-data"
							use:enhance={saving(photo.id, 'saved')}
						>
							<input type="hidden" name="member" value={photo.id} />
							<input
								type="file"
								accept="image/*"
								hidden
								id="photo-file-{photo.id}"
								onchange={(event) => chosen(event.currentTarget, photo.id)}
							/>
							<button
								type="button"
								class="secondary"
								id="photo-{photo.id}"
								aria-describedby="photo-name-{photo.id} photo-hint"
								aria-disabled={busy !== null || undefined}
								onclick={() =>
									busy === null && document.getElementById(`photo-file-${photo.id}`)?.click()}
							>
								{busy?.sending && busy.id === photo.id
									? m.summary_photo_saving()
									: photo.src
										? m.summary_photo_replace()
										: m.summary_photo_choose()}
							</button>
						</form>
						{#if photo.src}
							<form
								method="POST"
								action="?/removePhoto"
								use:enhance={confirmed(
									() => m.summary_photo_remove_confirm({ name: photo.of }),
									saving(photo.id, 'removed')
								)}
							>
								<input type="hidden" name="member" value={photo.id} />
								<button
									type="submit"
									class="link"
									aria-describedby="photo-name-{photo.id}"
									disabled={busy !== null}
								>
									{m.summary_photo_remove()}
								</button>
							</form>
						{/if}
					</div>
					{#if photo.src && !photo.unused && photos.length > 1}
						<form method="POST" action="?/photoOfBoth" use:enhance={saving(photo.id, 'both')}>
							<input type="hidden" name="member" value={photo.id} />
							<label class="both">
								<input
									type="checkbox"
									name="of_both"
									id="photo-both-{photo.id}"
									checked={photo.ofBoth}
									defaultChecked={photo.ofBoth}
									aria-describedby="photo-name-{photo.id}"
									onclick={(event) => busy !== null && event.preventDefault()}
									onchange={(event) => event.currentTarget.form?.requestSubmit()}
								/>
								{m.summary_photo_both()}
							</label>
						</form>
					{/if}
					<p
						class="small answer"
						class:error={answer?.id === photo.id &&
							(answer.kind === 'unreadable' || answer.kind === 'failed')}
						role="status"
					>
						{answer?.id === photo.id ? answerText[answer.kind]() : ''}
					</p>
				</div>
			</li>
		{/each}
	</ul>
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

	ul {
		display: grid;
		gap: 1rem;
		margin: 0.75rem 0 0;
		padding: 0;
		list-style: none;
	}

	/* The text goes under the photo when it does not fit beside it. */
	li {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-start;
		gap: 0.75rem;
	}

	img,
	.none {
		flex: none;
		width: 5rem;
		border: 1px solid var(--color-border);
		border-radius: var(--radius);
	}

	.none {
		display: grid;
		place-items: center;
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

	form {
		margin: 0;
	}

	.both {
		display: inline-flex;
		align-items: center;
		gap: 0.5rem;
		min-height: 2.75rem;
		cursor: pointer;
	}

	button {
		min-height: 2.75rem;
	}
</style>
