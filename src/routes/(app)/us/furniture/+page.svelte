<script lang="ts">
	import { tick } from 'svelte';
	import { enhance } from '$app/forms';
	import { beforeNavigate } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { stepBackTo } from '#lib/nav/opened-from.ts';
	import { fresh } from '#lib/optimistic/fresh.ts';
	import { confirmed, kept } from '#lib/optimistic/optimistic.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import FurnitureForm from './FurnitureForm.svelte';
	import type { PageProps } from './$types';

	/** The household's furniture (spec 7.21): the same in every home, so it is kept under Vi. */
	let { data, form }: PageProps = $props();

	const drawing = $derived(
		data.home &&
			`${resolve('/(app)/listings/[id]/furniture', { id: data.home.id })}?plan=${data.home.plan}`
	);
	/** When the drawing is the page behind, it is a step back to it, or its arrow would lead here. */
	function toDrawing(event: MouseEvent & { currentTarget: HTMLAnchorElement }) {
		if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
		if (stepBackTo(event.currentTarget.pathname)) event.preventDefault();
	}

	let editing = $state<string | null>(null);
	/** What is typed and not saved, in the open piece and in the form for a new one. */
	let editUnsaved = $state(false);
	let addUnsaved = $state(false);
	const open = $derived(data.furniture.find((piece) => piece.id === editing) ?? null);
	beforeNavigate((navigation) => {
		if (!(open && editUnsaved) && !addUnsaved) return;
		// Closing the tab or a full page load: the browser asks on its own.
		if (navigation.type === 'leave' || !confirm(m.settings_leave_confirm())) navigation.cancel();
	});
	function toggle(id: string) {
		if (open && editUnsaved && !confirm(m.furniture_discard({ name: open.name }))) return;
		editUnsaved = false;
		editing = editing === id ? null : id;
	}
	/** Each new piece gets an empty form; what is typed for the next one stays when another is saved. */
	let adds = $state(0);
	const formId = $derived(form && 'id' in form ? form.id : null);
	/** What could not be done with a piece: said beside its button, which may be far down the list. */
	const failedAt = $derived(form && 'actionError' in form ? form.actionError : null);
	const added = $derived(form && 'added' in form ? form.added : null);
	const comingSaved = $derived.by(() => {
		if (!form || !('comingSaved' in form)) return '';
		const name = data.furniture.find((piece) => piece.id === form.id)?.name;
		if (!name) return '';
		return form.comingSaved
			? m.furniture_coming_saved({ name })
			: m.furniture_not_coming_saved({ name });
	});
	const problemsOf = (id: string) => ({
		values: formId === id && form && 'values' in form ? form.values : null,
		errors: (formId === id && form && 'errors' in form && form.errors) || {}
	});

	const pieceSize = ({ width_cm, depth_cm, height_cm }: (typeof data.furniture)[number]) =>
		`${[width_cm, depth_cm, ...(height_cm ? [height_cm] : [])].join(' × ')} cm`;

	let listTitle = $state<HTMLElement>();
	let addTitle = $state<HTMLElement>();
	const add = kept({
		navigate: false,
		after: (type) => {
			if (type !== 'success') return;
			adds += 1;
			void tick().then(() => addTitle?.focus({ preventScroll: true }));
		}
	});
	function closeEdit(id: string) {
		editing = null;
		void tick().then(() => document.getElementById(`change-${id}`)?.focus({ preventScroll: true }));
	}
	/** The other member has removed the piece: the list follows, and a message says so. */
	async function dropGone() {
		editing = null;
		await fresh(() => {});
		await tick();
		listTitle?.focus({ preventScroll: true });
	}
	const save = kept({
		reset: false,
		navigate: false,
		after: (type) => {
			if (type === 'success' && editing) closeEdit(editing);
		}
	});
</script>

<svelte:head>
	<title>{m.furniture_title()} · {m.nav_us()} · {m.app_name()}</title>
</svelte:head>

<h1>{m.furniture_title()}</h1>
<p class="intro">{m.furniture_empty()}</p>
{#if data.home}
	<p>
		<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved above, with a query -->
		<a class="tap" href={drawing} onclick={toDrawing}>
			← {m.furniture_back({ home: data.home.name })}
		</a>
	</p>
{/if}

<!-- The row and its button show it too; this is for those who listen. -->
<p class="visually-hidden" role="status">{comingSaved}</p>
{#if data.furniture.length > 0 || failedAt}
	<section class="card" aria-labelledby="furniture-title">
		<h2 id="furniture-title" tabindex="-1" bind:this={listTitle}>{m.furniture_saved()}</h2>
		{#if failedAt && formId !== editing}
			<p class="error" role="alert">
				{failedAt === 'gone' ? m.furniture_gone() : m.error_generic()}
			</p>
		{/if}
		<ul>
			{#each data.furniture as piece (piece.id)}
				<li>
					<div class="piece">
						<p>
							<strong>{piece.name}</strong>
							<span class="muted">{pieceSize(piece)}</span>
							{#if piece.coming === false}
								<span class="muted not-coming">{m.furniture_not_coming()}</span>
							{/if}
						</p>
						<button
							type="button"
							class="link tap"
							id="change-{piece.id}"
							aria-expanded={editing === piece.id}
							aria-label={m.furniture_edit_label({ name: piece.name })}
							onclick={() => toggle(piece.id)}
						>
							{m.furniture_edit()}
						</button>
					</div>
					{#if editing === piece.id}
						<div class="edit">
							<FurnitureForm
								{piece}
								{...problemsOf(piece.id)}
								submit={save}
								bind:unsaved={editUnsaved}
								oncancel={() => closeEdit(piece.id)}
							/>
							{#if formId === piece.id && form && 'saveError' in form}
								<p class="error" role="alert">{m.error_generic()}</p>
							{/if}
							<!-- Saved at once, so apart from the name and size above. -->
							<form
								method="POST"
								action="?/coming"
								use:enhance={kept({
									reset: false,
									navigate: false,
									// A save moves the focus to the top of the page: back to the button.
									after: (type) => {
										if (failedAt === 'gone') return void dropGone();
										if (type !== 'success') return;
										void tick().then(() =>
											document
												.getElementById(`coming-change-${piece.id}`)
												?.focus({ preventScroll: true })
										);
									}
								})}
							>
								<input type="hidden" name="id" value={piece.id} />
								<input type="hidden" name="coming" value={piece.coming === false ? 'yes' : 'no'} />
								<p class="muted small" id="coming-{piece.id}">{m.furniture_coming_hint()}</p>
								<button
									type="submit"
									class="secondary"
									id="coming-change-{piece.id}"
									aria-describedby="coming-{piece.id}"
								>
									{piece.coming === false ? m.furniture_coming_yes() : m.furniture_coming_no()}
								</button>
								{#if formId === piece.id && failedAt === 'coming'}
									<p class="error" role="alert">{m.error_generic()}</p>
								{/if}
							</form>
							<form
								method="POST"
								action="?/remove"
								use:enhance={confirmed(
									() => m.furniture_remove_confirm({ name: piece.name }),
									kept({
										navigate: false,
										after: (type) => {
											if (type !== 'success') return;
											void tick().then(() =>
												(listTitle ?? addTitle)?.focus({ preventScroll: true })
											);
										}
									})
								)}
							>
								<input type="hidden" name="id" value={piece.id} />
								<button type="submit" class="danger">{m.furniture_remove()}</button>
								{#if formId === piece.id && failedAt === 'remove'}
									<p class="error" role="alert">{m.error_generic()}</p>
								{/if}
							</form>
						</div>
					{/if}
				</li>
			{/each}
		</ul>
	</section>
{/if}

<section class="card" aria-labelledby="add-title">
	<h2 id="add-title" tabindex="-1" bind:this={addTitle}>{m.furniture_add_title()}</h2>
	<div role="status">
		{#if added}
			<p class="success">
				{added.ids.length > 1
					? m.furniture_added_many({ count: added.ids.length, name: added.name })
					: m.furniture_added({ name: added.name })}
				{#if data.home}
					<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved above, with a query -->
					<a class="tap" href="{drawing}&pieces" onclick={toDrawing}>{m.furniture_place_it()}</a>
				{/if}
			</p>
		{/if}
	</div>
	{#if formId === 'new' && form && 'saveError' in form}
		<p class="error" role="alert">
			{form.saveError === 'full' ? m.furniture_full() : m.error_generic()}
		</p>
	{/if}
	{#key adds}
		<FurnitureForm {...problemsOf('new')} submit={add} bind:unsaved={addUnsaved} />
	{/key}
</section>

<style>
	.card {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 0.75rem;
	}

	h2,
	.card p {
		margin: 0;
	}

	ul {
		margin: 0;
		padding: 0;
		list-style: none;
	}

	li {
		margin: 0;
		padding: 0.6rem 0;
	}

	li + li {
		border-top: 1px dashed var(--color-keyline);
	}

	.piece {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.25rem 0.75rem;
	}

	.piece p {
		min-width: 0;
		overflow-wrap: anywhere;
	}

	/* As high as a thumb, also where only its text shows. */
	.piece .link.tap {
		flex: none;
		min-width: 2.75rem;
		margin-block: 0;
		text-align: end;
	}

	.not-coming {
		display: block;
	}

	.edit {
		display: grid;
		gap: 0.75rem;
		margin-top: 0.5rem;
	}

	.edit form {
		margin: 0;
	}

	/* Said when it fills; until then it takes no row, but is there for screen readers. */
	div[role='status']:not(:has(*)) {
		position: absolute;
	}
</style>
