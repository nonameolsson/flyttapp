<script lang="ts">
	import { tick, untrack } from 'svelte';
	import { enhance, type SubmitFunction } from '$app/forms';
	import { beforeNavigate } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import {
		alikeUndecided,
		CHOICES,
		goes,
		leftToDecide,
		parseChoice,
		type FurnitureChoice
	} from '#lib/furniture-choice.ts';
	import { stepBackTo } from '#lib/nav/opened-from.ts';
	import { fresh } from '#lib/optimistic/fresh.ts';
	import { confirmed, kept, Optimistic, resend } from '#lib/optimistic/optimistic.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { Removal } from '#lib/viewing/removal.svelte.ts';
	import UndoSlip from '#lib/viewing/UndoSlip.svelte';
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
	/** Where a new piece is tried: the drawing they came from, or that of the home they move to. */
	const placing = $derived(
		drawing
			? `${drawing}&pieces`
			: data.move?.placed
				? `${resolve('/(app)/listings/[id]/furniture', { id: data.move.id })}?pieces`
				: null
	);
	/** From the list of what to buy: the form is for a piece they don't have. */
	const wanting = untrack(() => page.url.searchParams.has('wanted'));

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
	type Piece = (typeof data.furniture)[number];
	/** A choice shows at the tap: there may be many pieces to go through. */
	const choices = new Optimistic<Piece>();
	const pieces = $derived(data.furniture.map((piece) => choices.over(piece.id, piece)));
	const undecided = $derived(leftToDecide(pieces));
	const placed = $derived(data.move?.placed ? new Set(data.move.placed) : null);
	const label: Record<FurnitureChoice, () => string> = {
		bring: m.furniture_choice_bring,
		sell: m.furniture_choice_sell,
		give: m.furniture_choice_give,
		throw: m.furniture_choice_throw,
		buy: m.furniture_wanted
	};
	const goneLabel: Partial<Record<FurnitureChoice, () => string>> = {
		sell: m.furniture_gone_sell,
		give: m.furniture_gone_give,
		throw: m.furniture_gone_throw
	};
	const gone = $derived(new Set(data.move?.gone));
	const here = $derived(pieces.filter(({ id }) => !gone.has(id)));
	const away = $derived(pieces.filter(({ id }) => gone.has(id)));
	let awayOpen = $state(false);

	/**
	 * Where the piece is in the move, in a few words. In a move there is always something
	 * to say, so that no row changes its height under the finger.
	 */
	function status(piece: Piece): string | null {
		if (piece.choice === 'buy') return m.furniture_wanted();
		if (gone.has(piece.id)) return goneLabel[piece.choice ?? 'buy']?.() ?? null;
		if (goes(piece.choice))
			return data.move?.hasPlan ? m.furniture_on_list() : m.furniture_not_coming();
		// Marked before there were choices, or the choice shows only when the piece is opened.
		if (!piece.choice && piece.coming === false) return m.furniture_not_coming();
		if (!data.move) return null;
		if (!placed) return piece.choice ? m.furniture_on_way() : m.furniture_undecided();
		return placed.has(piece.id) ? m.furniture_placed() : m.furniture_unplaced();
	}

	function chosen(form: FormData) {
		const value = form.get('choice');
		return parseChoice(typeof value === 'string' ? value : '') ?? null;
	}

	/** What was just done to one piece that turned into something else, or to several, with a way back. */
	type Step = { ids: string[]; back: FurnitureChoice | null; text: string };
	const undoable = new Removal<Step>(() => {});
	/** The piece chosen about last: the others like it can go the same way. */
	let last = $state<string | null>(null);
	/** The second half of a double tap must not take the choice back. */
	let tapped = { id: '', at: -Infinity };

	/** Saves a choice for one piece, or the same for several. */
	function save(ids: string[], name: string | null): SubmitFunction {
		let why: 'full' | 'gone' | null = null;
		const send = choices.submit({
			key: ids,
			change: (form) => {
				const choice = chosen(form);
				return (now) => ({ ...now, choice, coming: choice === null || choice === 'bring' });
			},
			retry: true,
			onfailed: () => undoable.take(),
			failed: () =>
				why === 'full'
					? m.furniture_lists_full()
					: why === 'gone'
						? m.furniture_gone()
						: name
							? m.save_failed_for({ name })
							: m.save_failed()
		});
		return async (input) => {
			const answered = await send(input);
			return async (outcome) => {
				const { result } = outcome;
				why =
					result.type !== 'failure'
						? null
						: result.data?.full
							? 'full'
							: result.data?.gone
								? 'gone'
								: null;
				await answered?.(outcome);
				if (why === 'gone') await dropGone();
			};
		};
	}

	function choose(piece: Piece): SubmitFunction {
		const send = save([piece.id], piece.name);
		return (input) => {
			const now = performance.now();
			if (tapped.id === piece.id && now - tapped.at < 400) return input.cancel();
			const next = chosen(input.formData);
			if (
				data.move?.written.includes(piece.id) &&
				!goes(next) &&
				!confirm(m.furniture_choice_confirm({ name: piece.name }))
			)
				return input.cancel();
			tapped = { id: piece.id, at: performance.now() };
			last = piece.id;
			if (piece.choice === 'buy')
				undoable.start({
					ids: [piece.id],
					back: 'buy',
					text: m.furniture_bought_done({ name: piece.name })
				});
			else undoable.take();
			return send(input);
		};
	}

	/** The same choice for several that nobody has decided about. */
	function chooseAll(some: Piece[], choice: FurnitureChoice, text: string) {
		const ids = some.map(({ id }) => id);
		post(ids, choice, true);
		undoable.start({ ids, back: null, text });
	}
	function post(ids: string[], choice: FurnitureChoice | null, undecidedOnly = false) {
		resend(
			new URL('?/choose', location.href),
			[
				...ids.map((id): [string, string] => ['id', id]),
				['choice', choice ?? ''],
				...(undecidedOnly ? [['undecided', '1'] as [string, string]] : [])
			],
			save(ids, null)
		);
	}
	function undo() {
		const step = undoable.take();
		if (!step) return;
		post(step.ids, step.back);
		void tick().then(() =>
			(document.getElementById(`change-${step.ids[0]}`) ?? listTitle)?.focus({
				preventScroll: true
			})
		);
	}
	function theRest() {
		const rest = here.filter(({ choice }) => !choice);
		chooseAll(
			rest,
			'bring',
			rest.length === 1
				? m.furniture_rest_one({ name: rest[0].name })
				: m.furniture_rest_done({ count: rest.length })
		);
		void tick().then(() => endLine?.focus({ preventScroll: true }));
	}
	const toList = $derived(
		data.move && `${resolve('/(app)/listings/[id]/move/lists', { id: data.move.id })}?list=part`
	);
	function sameFor(piece: Piece, alike: Piece[]) {
		if (!piece.choice) return;
		chooseAll(alike, piece.choice, m.furniture_same_done({ count: alike.length + 1 }));
		void tick().then(() =>
			document.getElementById(`change-${piece.id}`)?.focus({ preventScroll: true })
		);
	}
	let endLine = $state<HTMLElement>();

	/** The other member decides on their own phone: what they did shows when this one is looked at again. */
	function lookAgain() {
		if (document.visibilityState === 'visible' && data.move && navigator.onLine)
			void fresh(() => {});
	}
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
	const saveEdit = kept({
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

<svelte:document onvisibilitychange={lookAgain} />

<h1>{m.furniture_title()}</h1>
{#if !data.move || data.furniture.length === 0}<p class="intro">{m.furniture_empty()}</p>{/if}
{#if data.home}
	<p>
		<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved above, with a query -->
		<a class="tap" href={drawing} onclick={toDrawing}>
			← {m.furniture_back({ home: data.home.name })}
		</a>
	</p>
{/if}

{#snippet choosing(piece: Piece)}
	<form method="POST" action="?/choose" class="choosing" use:enhance={choose(piece)}>
		<input type="hidden" name="id" value={piece.id} />
		{#if piece.choice === 'buy'}
			<button
				type="submit"
				name="choice"
				value="bring"
				class="chip"
				aria-label={m.furniture_bought_label({ name: piece.name })}
			>
				{m.furniture_bought()}
			</button>
		{:else}
			<div class="chips" role="group" aria-label={m.furniture_choose({ name: piece.name })}>
				{#each CHOICES as choice (choice)}
					<!-- A tap on the chosen one takes it back. -->
					<button
						type="submit"
						name="choice"
						value={piece.choice === choice ? '' : choice}
						class="chip"
						aria-pressed={piece.choice === choice}
					>
						{label[choice]()}
					</button>
				{/each}
			</div>
		{/if}
	</form>
{/snippet}

{#snippet row(piece: Piece)}
	{@const now = status(piece)}
	{@const alike = last === piece.id && piece.choice !== 'buy' ? alikeUndecided(here, piece) : []}
	<li>
		<div class="piece">
			<p>
				<strong>{piece.name}</strong>
				<span class="muted">{pieceSize(piece)}</span>
				{#if now}
					<span class="muted status">
						{#if data.move && alike.length > 0 && piece.choice}
							<button
								type="button"
								class="link tap"
								aria-label={m.furniture_same_label({ name: piece.name, count: alike.length })}
								onclick={() => sameFor(piece, alike)}
							>
								{alike.length === 1
									? m.furniture_same_one()
									: m.furniture_same({ count: alike.length })}
							</button>
						{:else}
							{now}
						{/if}
					</span>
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
		{#if data.move}{@render choosing(piece)}{/if}
		{#if editing === piece.id}
			<div class="edit">
				<FurnitureForm
					{piece}
					{...problemsOf(piece.id)}
					submit={saveEdit}
					bind:unsaved={editUnsaved}
					oncancel={() => closeEdit(piece.id)}
				/>
				{#if formId === piece.id && form && 'saveError' in form}
					<p class="error" role="alert">
						{form.saveError === 'listFull' ? m.furniture_lists_full() : m.error_generic()}
					</p>
				{/if}
				{#if !data.move}{@render choosing(piece)}{/if}
				<form
					method="POST"
					action="?/remove"
					use:enhance={confirmed(
						() => m.furniture_remove_confirm({ name: piece.name }),
						kept({
							navigate: false,
							after: (type) => {
								if (type !== 'success') return;
								void tick().then(() => (listTitle ?? addTitle)?.focus({ preventScroll: true }));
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
{/snippet}

{#if data.furniture.length > 0 || failedAt}
	<section class="card" aria-labelledby="furniture-title">
		<h2 id="furniture-title" tabindex="-1" bind:this={listTitle}>{m.furniture_saved()}</h2>
		{#if data.move}
			<p class="left" class:going={undecided > 0} role="status">
				{undecided > 0 ? m.furniture_decide_left({ count: undecided }) : m.furniture_decide_done()}
			</p>
			<p class="muted small">
				{m.furniture_decide_hint()}
				{#if data.move.hasPlan}
					<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved in `toList` -->
					<a class="tap" href={toList}>
						{m.furniture_to_list()}
					</a>
				{/if}
			</p>
		{/if}
		{#if failedAt && formId !== editing}
			<p class="error" role="alert">
				{m.error_generic()}
			</p>
		{/if}
		<ul>
			{#each here as piece (piece.id)}{@render row(piece)}{/each}
		</ul>
		{#if data.move && here.length > 0}
			<div class="end" tabindex="-1" bind:this={endLine}>
				{#if undecided > 0}
					<button type="button" class="secondary" onclick={theRest}>{m.furniture_rest()}</button>
				{:else}
					<p>
						{m.furniture_decide_done()}
						{#if data.move.hasPlan && pieces.some(({ choice }) => goes(choice))}
							<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved in `toList` -->
							<a class="tap" href={toList}>{m.furniture_to_list()}</a>
						{/if}
					</p>
				{/if}
			</div>
		{/if}
		{#if away.length > 0}
			<details class="away" bind:open={awayOpen}>
				<summary>{m.furniture_group_gone()} <span class="count">{away.length}</span></summary>
				<ul>
					{#each away as piece (piece.id)}{@render row(piece)}{/each}
				</ul>
			</details>
		{/if}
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
				{#if placing}
					<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved above, with a query -->
					<a class="tap" href={placing} onclick={toDrawing}>{m.furniture_place_it()}</a>
				{/if}
			</p>
		{/if}
	</div>
	{#if formId === 'new' && form && 'saveError' in form}
		<p class="error" role="alert">
			{form.saveError === 'full'
				? m.furniture_full()
				: form.saveError === 'listFull'
					? m.furniture_lists_full()
					: m.error_generic()}
		</p>
	{/if}
	{#key adds}
		<FurnitureForm
			{...problemsOf('new')}
			wanting={wanting && adds === 0}
			submit={add}
			bind:unsaved={addUnsaved}
		/>
	{/key}
</section>

{#if undoable.what}
	<UndoSlip removal={undoable} text={(step: Step) => step.text} onundo={undo} />
{/if}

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
		/* With large text Change goes under, so that no word is cut in two. */
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0.25rem 0.75rem;
	}

	.piece p {
		flex: 1 1 8rem;
		min-width: 0;
		overflow-wrap: anywhere;
	}

	/* As high as a thumb, also where only its text shows. */
	.piece > .link.tap {
		flex: none;
		min-width: 2.75rem;
		margin-block: 0;
		text-align: end;
	}

	.status {
		display: block;
	}

	.choosing {
		margin: 0.35rem 0 0;
	}

	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
	}

	/* Narrow: two by two rather than one left over. */
	@media (max-width: 23rem) {
		.chips {
			display: grid;
			/* And one by one when the text is large. */
			grid-template-columns: repeat(auto-fit, minmax(min(100%, 6.5rem), 1fr));
		}

		.chips .chip {
			width: 100%;
			justify-content: center;
		}
	}

	.card .left {
		padding-block: 0.4rem;
		font-weight: 700;
	}

	/* How much is left stays in sight all the way down the list. */
	.left.going {
		position: sticky;
		top: var(--app-tabs-height);
		z-index: 2;
		background: var(--color-surface);
		border-bottom: 1px solid var(--color-keyline);
	}

	.end:focus {
		outline: none;
	}

	.away summary {
		min-height: 2.75rem;
		align-content: center;
		font-weight: 700;
		cursor: pointer;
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
