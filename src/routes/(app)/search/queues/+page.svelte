<script lang="ts">
	import { tick, untrack } from 'svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import { enhance } from '$app/forms';
	import { inMunicipality } from '#lib/landlords.ts';
	import { confirmed, Optimistic, sameTap } from '#lib/optimistic/optimistic.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import {
		daysBetween,
		formatQueueDate,
		formatTimeInQueue,
		groupByMember,
		nextRenewal,
		queueName,
		queueState,
		queueUrl,
		type QueueErrors
	} from '#lib/queues.ts';
	import {
		joinUrl,
		missingText,
		queueSuggestions,
		type QueueSuggestion
	} from '#lib/queue-suggestions.ts';
	import { keepVisits, readVisits } from '#lib/queue-visits.ts';
	import QueueForm from './QueueForm.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	// "Renewed" and removing a queue show at the tap: its last renewal is then
	// today, as the server will have it.
	const changes = new Optimistic<(typeof data.queues)[number] | null>();
	const queueRows = $derived(
		data.queues.map((queue) => changes.over(queue.id, queue)).filter((queue) => queue !== null)
	);

	/** What was just done, said where it was done until the next thing is. */
	type Said =
		| { kind: 'renewed'; id: string; next: string; before?: string | null }
		| { kind: 'unrenewed' | 'saved' | 'added'; id: string }
		| { kind: 'removed'; member: string; queue: string };
	function fromForm(): Said | null {
		if (!form) return null;
		if ('added' in form && form.added) return { kind: 'added', id: form.added };
		if ('saved' in form && form.saved) return { kind: 'saved', id: form.saved };
		if ('renewed' in form && form.renewed && form.next)
			return { kind: 'renewed', id: form.renewed, next: form.next };
		return null;
	}
	let said = $state.raw<Said | null>(untrack(fromForm));
	let saidNote = $state<HTMLElement>();
	/** Goes to what was just said, or to another place, clear of the bars of a phone. */
	async function show(place: () => HTMLElement | null | undefined) {
		await tick();
		const element = place();
		if (!element) return;
		element.focus({ preventScroll: true });
		const { top, bottom } = element.getBoundingClientRect();
		if (top < 80 || bottom > innerHeight - 100) element.scrollIntoView({ block: 'center' });
	}
	function say(what: Said) {
		said = what;
		void show(() => saidNote);
	}
	let handled: typeof form = untrack(() => form);
	$effect(() => {
		const answered = form;
		untrack(() => {
			if (answered === handled) return;
			handled = answered;
			const answer = fromForm();
			if (!answer) return;
			if (answer.kind === 'saved') unfolded.delete(answer.id);
			if (answer.kind === 'added') {
				if (!joining) {
					adding = false;
					addedCount += 1;
				}
				joining = null;
			}
			say(answer);
		});
	});

	/** The queue as it was, should the renewal be taken back. */
	function renew(queue: (typeof data.queues)[number]) {
		const today = data.today;
		const next = nextRenewal({ ...queue, last_renewed_on: today });
		return changes.submit({
			key: queue.id,
			change: () => (row) => row && { ...row, last_renewed_on: today },
			onstart: () =>
				next && say({ kind: 'renewed', id: queue.id, next, before: queue.last_renewed_on }),
			onfailed: () => (said = null)
		});
	}

	const unrenew = (id: string, before: string | null) =>
		changes.submit({
			key: id,
			change: () => (row) => row && { ...row, last_renewed_on: before },
			onstart: () => say({ kind: 'unrenewed', id }),
			onfailed: () => (said = null)
		});

	const remove = (id: string, member: string, queue: string) =>
		confirmed(
			() => m.queue_remove_confirm(),
			changes.submit({
				key: id,
				change: () => () => null,
				onstart: () => say({ kind: 'removed', member, queue }),
				onfailed: () => (said = null)
			})
		);

	const language = $derived(getLocale());
	const me = $derived(data.profile.id);

	/** Members as the page names them: the signed-in member first, marked "(you)". */
	const members = $derived(
		[...data.members]
			.sort((a, b) => Number(b.id === me) - Number(a.id === me))
			.map((member) => {
				const name = member.display_name || member.email;
				return { id: member.id, label: member.id === me ? m.queues_you({ name }) : name };
			})
	);
	// Renewing moves a queue's date, but not its row: the next queue's button would
	// land under the same thumb. The order is made anew when the page is opened.
	// eslint-disable-next-line svelte/prefer-svelte-reactivity
	const sortedBy = new Map<string, string | null>();
	const groups = $derived(
		groupByMember(queueRows, members, (queue) => {
			if (!sortedBy.has(queue.id)) sortedBy.set(queue.id, nextRenewal(queue));
			return sortedBy.get(queue.id) ?? null;
		})
	);
	/** Ticked in an area, or letting homes in its municipality, as the suggestions are. */
	const areaLandlords = $derived([
		...new Set([
			...data.areas.flatMap((area) => area.landlords),
			...data.landlords
				.filter((landlord) => data.municipalities.some((place) => inMunicipality(landlord, place)))
				.map(({ id }) => id)
		])
	]);

	/** The form that came back with errors or a failed save: "new", "join" or a queue's id. */
	const formId = $derived(form && 'id' in form ? form.id : null);
	const formErrors = $derived<QueueErrors>((form && 'errors' in form && form.errors) || {});
	/** Queues whose form has been opened: until then its landlord list holds only its own. */
	const opened = new SvelteSet<string>();
	/** The forms open now. */
	const unfolded = new SvelteSet<string>(untrack(() => (formId ? [formId] : [])));
	async function fillIn(id: string) {
		opened.add(id);
		unfolded.add(id);
		await tick();
		// A fold's content is shown a frame after it opens, and takes no focus before.
		await new Promise((shown) => requestAnimationFrame(() => requestAnimationFrame(shown)));
		await show(() => document.querySelector<HTMLElement>(`#queue-${id} [name='renewal']`));
	}
	/** The form for a new queue; it stands open when there are none. */
	let adding = $state(untrack(() => formId === 'new'));
	/** A new form for each queue, and a fold that is shut at once: folding would move the page. */
	let addedCount = $state(0);
	const formValues = $derived((form && 'values' in form && form.values) || null);

	/** Queues in the household's areas that someone is not in yet. */
	const hiding = new Optimistic<boolean>();
	const suggestions = $derived(
		queueSuggestions({
			catalog: data.landlords,
			municipalities: data.municipalities,
			queues: queueRows,
			members: members.map(({ id }) => id),
			hidden: data.landlords
				.filter(({ id }) => hiding.over(id, data.hiddenSuggestions.includes(id)))
				.map(({ id }) => id)
		})
	);
	const names = $derived(
		data.members.map((member) => ({ id: member.id, name: member.display_name || member.email }))
	);
	const alone = $derived(data.members.length === 1);
	/** The suggestion just hidden or brought back, said above the list. */
	let moved = $state.raw<{ name: string; away: boolean } | null>(null);
	let movedNote = $state<HTMLElement>();

	const hide = (landlord: string, name: string, away: boolean) =>
		hiding.submit({
			key: landlord,
			change: () => () => away,
			onstart: () => {
				moved = { name, away };
				// The button that was pressed is gone.
				void show(() => movedNote);
			},
			onfailed: () => (moved = null)
		});

	/** "I've joined": the suggestion whose form is open, in its own row. */
	let joining = $state<string | null>(
		untrack(() => (formId === 'join' && formValues?.landlord_id) || null)
	);
	let joinTitle = $state<HTMLElement>();
	function join({ landlord }: QueueSuggestion) {
		joining = landlord.id;
		void show(() => joinTitle);
	}
	function leaveJoin(id: string) {
		joining = null;
		void show(() => document.querySelector<HTMLElement>(`#suggestion-${id} .answers button`));
	}

	/** Pages opened from here today: to log in (`queue:id`) or to join (a landlord's id). */
	let visited = $state.raw<string[]>([]);
	$effect(() => {
		visited = readVisits(localStorage, data.today);
	});
	function visit(id: string) {
		visited = [...new Set([...visited, id])];
		keepVisits(localStorage, data.today, visited);
	}

	function dueText(due: string, state: ReturnType<typeof queueState>): string {
		const date = formatQueueDate(due, language);
		if (state === 'overdue') return m.queue_renew_overdue({ date });
		if (due === data.today) return m.queue_renew_today();
		return state === 'soon' ? m.queue_renew_soon({ date }) : m.queue_renew_ok({ date });
	}

	function stamp(due: string, state: ReturnType<typeof queueState>): string | null {
		if (state === 'overdue') return m.queue_state_overdue();
		if (state !== 'soon') return null;
		const days = daysBetween(data.today, due);
		if (days === 0) return m.queue_state_today();
		if (days === 1) return m.queue_state_soon_one();
		return m.queue_state_soon({ days });
	}

	function saidText(what: Said): string {
		if (what.kind === 'renewed')
			return m.queue_renewed({ date: formatQueueDate(what.next, language) });
		if (what.kind === 'removed') return m.queue_removed({ queue: what.queue });
		return { unrenewed: m.queue_unrenewed, saved: m.queue_saved, added: m.queue_added }[
			what.kind
		]();
	}
</script>

{#snippet note()}
	{#if said}
		<div class="said">
			<p class="success" tabindex="-1" bind:this={saidNote}>{saidText(said)}</p>
			{#if said.kind === 'renewed' && said.before !== undefined}
				{@const { id, before } = said}
				{@const queue = queueRows.find((row) => row.id === id)}
				<form
					method="POST"
					action="?/unrenew"
					use:enhance={(input) => (sameTap() ? input.cancel() : unrenew(id, before)(input))}
				>
					<input type="hidden" name="id" value={id} />
					<input type="hidden" name="last_renewed_on" value={before ?? ''} />
					<button
						type="submit"
						class="link tap"
						aria-label={m.queue_renewed_undo_label({
							queue: queue ? queueName(queue, data.landlords) : ''
						})}
					>
						{m.feed_undo()}
					</button>
				</form>
			{/if}
		</div>
	{/if}
{/snippet}

{#snippet saveFailed(id: string)}
	{#if form && 'saveError' in form && formId === id}
		<p class="error" role="alert">
			{form.saveError === 'queue_member_not_in_household'
				? m.error_queue_member_not_in_household()
				: m.error_generic()}
		</p>
	{/if}
{/snippet}

{#snippet addForm()}
	{@render saveFailed('new')}
	<QueueForm
		{members}
		landlords={data.landlords}
		{areaLandlords}
		defaultMember={me}
		today={data.today}
		values={formId === 'new' ? formValues : null}
		errors={formId === 'new' ? formErrors : {}}
	/>
{/snippet}

<svelte:head>
	<title>{m.queues_title()} · {m.nav_us()} · {m.app_name()}</title>
</svelte:head>

<h1>{m.queues_title()}</h1>

{#if form && 'actionError' in form && form.actionError}
	<p class="error" role="alert">{m.error_generic()}</p>
{/if}

{#if queueRows.length === 0}
	<p class="intro">{alone ? m.queues_intro_alone() : m.queues_intro()}</p>
	{#if said?.kind === 'removed'}{@render note()}{/if}
	<section class="card" aria-labelledby="add-title">
		<h2 id="add-title">{m.queue_add_title()}</h2>
		{@render addForm()}
	</section>
{:else}
	{#key addedCount}
		<details class="card add" bind:open={adding}>
			<summary>{m.queue_add_title()}</summary>
			{@render addForm()}
		</details>
	{/key}
	{#each groups as { member, queues } (member.id)}
		<section class="card" aria-labelledby="member-{member.id}">
			<h2 id="member-{member.id}">{member.label}</h2>
			{#if said?.kind === 'removed' && said.member === member.id}{@render note()}{/if}
			<ul class="queue-list">
				{#each queues as queue (queue.id)}
					{@const name = queueName(queue, data.landlords)}
					{@const url = queueUrl(queue, data.landlords)}
					{@const due = nextRenewal(queue)}
					{@const state = queueState(queue, data.today)}
					{@const tag = due ? stamp(due, state) : null}
					{@const now = state === 'soon' || state === 'overdue'}
					<!-- Logging in comes before "I've renewed", which leads once the page was opened. -->
					{@const ready = now && (!url || visited.includes(`queue:${queue.id}`))}
					{@const mine = member.id === me}
					{@const other = names.find(({ id }) => id === member.id)?.name ?? ''}
					<li
						class="queue"
						id="queue-{queue.id}"
						class:overdue={state === 'overdue'}
						class:soon={state === 'soon'}
					>
						<div class="queue-head">
							<span class="queue-name">{name}</span>
							{#if tag}
								<span class={state === 'overdue' ? 'badge warn' : 'badge'}>{tag}</span>
							{:else if !due && !queue.never_renew}
								<span class="badge muted">{m.queue_renew_unknown_badge()}</span>
							{/if}
						</div>
						<p class="queue-time">
							{formatTimeInQueue(queue.joined_on, data.today)}
							<span class="muted">
								{m.queue_since({ date: formatQueueDate(queue.joined_on, language) })}
							</span>
						</p>
						<p class="queue-due">
							{#if due}
								{dueText(due, state)}
							{:else if queue.never_renew}
								{m.queue_renew_never()}
							{:else}
								{m.queue_renew_unknown()}
							{/if}
						</p>
						{#if queue.note}<p class="queue-note">{queue.note}</p>{/if}

						{#if said && 'id' in said && said.id === queue.id}{@render note()}{/if}

						<!-- Buttons only when something is due; a queue that can wait stays quiet. -->
						<div class="queue-actions">
							{#if url}
								<a
									class={!now ? 'text tap' : ready ? 'button secondary' : 'button'}
									href={url}
									target="_blank"
									rel="noopener noreferrer external"
									aria-label={m.queue_login_label({ queue: name })}
									onclick={() => visit(`queue:${queue.id}`)}
								>
									{m.queue_login()}
								</a>
							{/if}
							{#if due}
								<form
									method="POST"
									action="?/renew"
									use:enhance={(input) => (sameTap() ? input.cancel() : renew(queue)(input))}
								>
									<input type="hidden" name="id" value={queue.id} />
									<button
										type="submit"
										class={ready ? '' : 'link tap'}
										aria-label={mine
											? m.queue_renewed_label({ queue: name })
											: m.queue_renewed_label_other({ name: other, queue: name })}
									>
										{mine
											? m.queue_renewed_button()
											: m.queue_renewed_button_other({ name: other })}
									</button>
								</form>
							{:else if !queue.never_renew}
								<button
									type="button"
									class="link tap"
									aria-label={m.queue_renew_fill_label({ queue: name })}
									onclick={() => fillIn(queue.id)}
								>
									{m.queue_renew_fill()}
								</button>
							{/if}
							<details
								class="queue-edit"
								bind:open={
									() => unfolded.has(queue.id),
									(open) => void (open ? unfolded.add(queue.id) : unfolded.delete(queue.id))
								}
							>
								<summary
									aria-label={m.queue_edit_label({ queue: name })}
									onclick={() => opened.add(queue.id)}
								>
									{m.queue_edit()}
								</summary>
								{@render saveFailed(queue.id)}
								<QueueForm
									{queue}
									{members}
									landlords={opened.has(queue.id) || formId === queue.id
										? data.landlords
										: data.landlords.filter(({ id }) => id === queue.landlord_id)}
									{areaLandlords}
									defaultMember={me}
									today={data.today}
									values={formId === queue.id ? formValues : null}
									errors={formId === queue.id ? formErrors : {}}
								/>
								<form
									method="POST"
									action="?/remove"
									use:enhance={remove(queue.id, member.id, name)}
								>
									<input type="hidden" name="id" value={queue.id} />
									<button
										type="submit"
										class="link tap"
										aria-label={m.queue_remove_label({ queue: name })}
									>
										{m.queue_remove()}
									</button>
								</form>
							</details>
						</div>
					</li>
				{:else}
					<li class="queue-none">{m.queues_member_none()}</li>
				{/each}
			</ul>
		</section>
	{/each}
{/if}

{#if suggestions.shown.length > 0 || suggestions.hidden.length > 0}
	<section class="card" aria-labelledby="suggest-title">
		<h2 id="suggest-title">
			{alone ? m.queue_suggest_title_alone() : m.queue_suggest_title()}
		</h2>
		{#if moved}
			<!-- No live region on a text that gets focus: it would be read out twice. -->
			<p class="success" tabindex="-1" bind:this={movedNote}>
				{moved.away
					? m.queue_suggest_hidden({ queue: moved.name })
					: m.queue_suggest_restored({ queue: moved.name })}
			</p>
		{/if}
		{#if suggestions.shown.length > 0}
			<p class="suggest-intro">{alone ? m.queue_suggest_intro_alone() : m.queue_suggest_intro()}</p>
			<ul class="queue-list">
				{#each suggestions.shown as suggestion (suggestion.landlord.id)}
					{@const { landlord, missing } = suggestion}
					{@const url = joinUrl(landlord)}
					{@const who = missingText(missing, me, names)}
					{@const other = names.find(({ id }) => id === missing[0])?.name ?? ''}
					<li class="queue" id="suggestion-{landlord.id}">
						<span class="queue-name">{landlord.name}</span>
						{#if who}<p>{who}</p>{/if}
						{#if landlord.queue_costs}<p>{m.queue_suggest_costs()}</p>{/if}
						<div class="queue-actions suggest-actions">
							{#if url}
								<a
									class="button secondary"
									href={url}
									target="_blank"
									rel="noopener noreferrer external"
									aria-label={missing[0] === me
										? m.queue_suggest_join_label({ queue: landlord.name })
										: m.queue_suggest_join_other_label({ name: other, queue: landlord.name })}
									onclick={() => visit(landlord.id)}
								>
									{missing[0] === me
										? m.queue_suggest_join()
										: m.queue_suggest_join_other({ name: other })}
								</a>
							{/if}
							{#if joining !== landlord.id}
								<div class="answers">
									<!-- The next step once the landlord's page has been opened, so then it leads. -->
									<button
										type="button"
										class={visited.includes(landlord.id) ? '' : 'link tap'}
										aria-label={missing[0] === me
											? m.queue_suggest_joined_label({ queue: landlord.name })
											: m.queue_suggest_joined_other_label({ name: other, queue: landlord.name })}
										onclick={() => join(suggestion)}
									>
										{missing[0] === me
											? m.queue_suggest_joined()
											: m.queue_suggest_joined_other({ name: other })}
									</button>
									<form
										method="POST"
										action="?/suggestion"
										use:enhance={(input) => hide(landlord.id, landlord.name, true)(input)}
									>
										<input type="hidden" name="landlord" value={landlord.id} />
										<input type="hidden" name="hidden" value="true" />
										<button
											type="submit"
											class="link tap"
											aria-label={m.queue_suggest_hide_label({ queue: landlord.name })}
										>
											{m.queue_suggest_hide()}
										</button>
									</form>
								</div>
							{/if}
						</div>
						{#if joining === landlord.id}
							<h3 tabindex="-1" bind:this={joinTitle}>{m.queue_join_check()}</h3>
							{@render saveFailed('join')}
							<QueueForm
								members={members.filter(({ id }) => missing.includes(id))}
								landlords={data.landlords}
								{areaLandlords}
								defaultMember={missing[0]}
								today={data.today}
								joined={landlord.id}
								values={formId === 'join' && formValues?.landlord_id === landlord.id
									? formValues
									: null}
								errors={formId === 'join' ? formErrors : {}}
								oncancel={() => leaveJoin(landlord.id)}
							/>
						{/if}
					</li>
				{/each}
			</ul>
		{/if}
		{#if suggestions.hidden.length > 0}
			<details class="queue-edit">
				<summary>{m.queue_suggest_hidden_list({ count: suggestions.hidden.length })}</summary>
				<ul class="hidden-list">
					{#each suggestions.hidden as { landlord } (landlord.id)}
						<li>
							<span>{landlord.name}</span>
							<form
								method="POST"
								action="?/suggestion"
								use:enhance={(input) => hide(landlord.id, landlord.name, false)(input)}
							>
								<input type="hidden" name="landlord" value={landlord.id} />
								<input type="hidden" name="hidden" value="false" />
								<button
									type="submit"
									class="link tap"
									aria-label={m.queue_suggest_show_label({ queue: landlord.name })}
								>
									{m.queue_suggest_show()}
								</button>
							</form>
						</li>
					{/each}
				</ul>
			</details>
		{/if}
	</section>
{/if}

<p class="muted small points">
	{alone ? m.queues_points_note_alone() : m.queues_points_note()}
</p>

<style>
	/* About 70 characters a line, whatever the size of the text. */
	.intro,
	.suggest-intro,
	.points {
		max-width: 34em;
	}

	.intro {
		margin: 0 0 1rem;
	}

	/* One line while it is folded. */
	.add {
		row-gap: 0;
		padding-block: 0.25rem;
	}

	.add[open] {
		row-gap: 0.25rem;
		padding-bottom: 1rem;
	}

	.add summary {
		min-height: 2.75rem;
		margin: 0;
	}

	.said {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0 1rem;
	}

	.said .success {
		margin: 0.5rem 0;
	}

	.said form {
		margin: 0;
	}

	h3 {
		margin: 0.75rem 0 0.5rem;
	}

	.queue-list {
		list-style: none;
		margin: 0;
		padding: 0;
	}

	.queue {
		margin: 0;
		padding: 0.75rem 0;
	}

	.queue:first-child {
		padding-top: 0.25rem;
	}

	/* The last control's height is space enough above the card's edge. */
	.queue:last-child {
		padding-bottom: 0;
	}

	.queue + .queue {
		border-top: 1px dashed var(--color-keyline);
	}

	.queue-head {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0.25rem 0.75rem;
	}

	.queue-name {
		font-weight: 700;
		font-size: 1.05rem;
		overflow-wrap: anywhere;
	}

	.queue p {
		margin: 0.15rem 0 0;
	}

	.queue-time .muted {
		font-size: 0.875rem;
	}

	.queue-due {
		font-variant-numeric: tabular-nums;
	}

	.overdue .queue-due {
		color: var(--color-error);
		font-weight: 700;
	}

	.soon .queue-due {
		font-weight: 700;
	}

	.queue-note {
		font-size: 0.875rem;
		color: var(--color-muted);
		overflow-wrap: anywhere;
	}

	.queue-actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.25rem 1.25rem;
		margin-top: 0.35rem;
	}

	.queue-actions .tap {
		margin-block: 0;
	}

	.queue-actions a.text {
		color: var(--color-accent);
		font-size: 0.875rem;
	}

	/* Beside the other actions while folded, across the row when open. */
	.queue-actions .queue-edit {
		margin: 0;
	}

	.queue-actions .queue-edit[open] {
		flex-basis: 100%;
	}

	.queue-actions form {
		margin: 0;
	}

	/* The answers stay together when they wrap under the button, clear of it. */
	.suggest-actions {
		gap: 0.5rem 1rem;
	}

	.answers {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0 1.25rem;
	}

	.queue-edit {
		margin-top: 0.5rem;
	}

	.queue-edit summary {
		cursor: pointer;
		min-height: 2.75rem;
		display: inline-flex;
		align-items: center;
		color: var(--color-accent);
		font-weight: 600;
	}

	.queue-edit[open] summary {
		margin-bottom: 0.5rem;
	}

	/* Room for a thumb on "Remove", clear of "Save" above it. */
	.queue-edit > form {
		margin-block: 1.25rem 0.5rem;
	}

	.queue-none {
		color: var(--color-muted);
	}

	.suggest-intro {
		margin: 0 0 0.5rem;
	}

	.hidden-list {
		list-style: none;
		margin: 0;
		padding: 0;
	}

	.hidden-list li {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0 0.75rem;
	}

	.hidden-list form {
		margin: 0;
	}
</style>
