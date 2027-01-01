<script lang="ts">
	import { tick } from 'svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import { enhance } from '$app/forms';
	import { confirmed, Optimistic } from '#lib/optimistic/optimistic.svelte.ts';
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
	import QueueForm from './QueueForm.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	// "Renewed" and removing a queue show at the tap: its last renewal is then
	// today, as the server will have it.
	const changes = new Optimistic<(typeof data.queues)[number] | null>();
	const queueRows = $derived(
		data.queues.map((queue) => changes.over(queue.id, queue)).filter((queue) => queue !== null)
	);
	/** What was just done, until the next thing is. */
	let done = $state<{ renewed: string } | 'removed' | null>(null);
	$effect(() => {
		void form;
		done = null;
	});

	function renew(id: string) {
		const today = data.today;
		const after = queueRows.find((queue) => queue.id === id);
		const next = after && nextRenewal({ ...after, last_renewed_on: today });
		return changes.submit({
			key: id,
			change: () => (queue) => queue && { ...queue, last_renewed_on: today },
			onstart: () => (done = next ? { renewed: next } : null),
			onfailed: () => (done = null)
		});
	}

	const remove = (id: string) =>
		confirmed(
			() => m.queue_remove_confirm(),
			changes.submit({
				key: id,
				change: () => () => null,
				onstart: () => (done = 'removed'),
				onfailed: () => (done = null)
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
	const groups = $derived(groupByMember(queueRows, members));
	const areaLandlords = $derived([...new Set(data.areas.flatMap((area) => area.landlords))]);

	/** The form that came back with errors or a failed save: "new" or a queue's id. */
	const formId = $derived(form && 'id' in form ? form.id : null);
	const formErrors = $derived<QueueErrors>((form && 'errors' in form && form.errors) || {});
	/** Queues whose form has been opened: until then its landlord list holds only its own. */
	const opened = new SvelteSet<string>();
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
	/** The landlord just hidden, said where its row was. */
	let hidden = $state<string | null>(null);
	let hiddenNote = $state<HTMLElement>();
	let suggestTitle = $state<HTMLElement>();

	const hide = (landlord: string, name: string, away: boolean) =>
		hiding.submit({
			key: landlord,
			change: () => () => away,
			onstart: () => {
				hidden = away ? name : null;
				// The button that was pressed is gone.
				void tick().then(() => (hiddenNote ?? suggestTitle)?.focus());
			},
			onfailed: () => (hidden = null)
		});

	/** "I've joined": the form below, filled in with the landlord, the member and today. */
	let joining = $state.raw<Record<string, string> | null>(null);
	/** Landlords whose page to join was opened from here. */
	let visited = $state<string[]>([]);
	let addTitle = $state<HTMLElement>();
	let addAnswer = $state<HTMLElement>();
	function goTo(place: HTMLElement | undefined) {
		place?.focus({ preventScroll: true });
		addTitle?.scrollIntoView({ block: 'start' });
	}
	async function join({ landlord, missing }: QueueSuggestion) {
		joining = {
			member: missing[0],
			landlord_id: landlord.id,
			joined_on: data.today,
			renew_every_months: landlord.queue_renew_months?.toString() ?? ''
		};
		await tick();
		goTo(addTitle);
	}
	const renewHint = $derived(
		joining &&
			(joining.renew_every_months ? m.queue_form_renew_known() : m.queue_form_renew_unknown())
	);
	$effect(() => {
		// The form's own answer takes over from what was filled in.
		if (form && ('added' in form || ('id' in form && form.id === 'new'))) joining = null;
	});
	$effect(() => {
		// Whether the queue was added is said above the form, and the button is below it.
		if (form && ('added' in form || ('saveError' in form && form.id === 'new'))) {
			void tick().then(() => goTo(addAnswer));
		}
	});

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
</script>

<svelte:head>
	<title>{m.queues_title()} · {m.nav_us()} · {m.app_name()}</title>
</svelte:head>

<h1>{m.queues_title()}</h1>
<p class="intro">{m.queues_intro()}</p>

{#if done && done !== 'removed'}
	<p class="success" role="status">
		{m.queue_renewed({ date: formatQueueDate(done.renewed, language) })}
	</p>
{:else if form && 'renewed' in form && form.renewed && form.next}
	<p class="success" role="status">
		{m.queue_renewed({ date: formatQueueDate(form.next, language) })}
	</p>
{/if}
{#if done === 'removed' || (form && 'removed' in form && form.removed)}
	<p class="success" role="status">{m.queue_removed()}</p>
{/if}
{#if form && 'saved' in form && form.saved}
	<p class="success" role="status">{m.queue_saved()}</p>
{/if}
{#if form && 'actionError' in form && form.actionError}
	<p class="error" role="alert">{m.error_generic()}</p>
{/if}

{#if queueRows.length === 0}
	<section class="card empty">
		<p>{m.queues_empty()}</p>
	</section>
{:else}
	{#each groups as { member, queues } (member.id)}
		<section class="card" aria-labelledby="member-{member.id}">
			<h2 id="member-{member.id}">{member.label}</h2>
			<ul class="queue-list">
				{#each queues as queue (queue.id)}
					{@const name = queueName(queue, data.landlords)}
					{@const url = queueUrl(queue, data.landlords)}
					{@const due = nextRenewal(queue)}
					{@const state = queueState(queue, data.today)}
					{@const tag = due ? stamp(due, state) : null}
					<li class="queue" class:overdue={state === 'overdue'} class:soon={state === 'soon'}>
						<div class="queue-head">
							<span class="queue-name">{name}</span>
							{#if tag}
								<span class={state === 'overdue' ? 'badge warn' : 'badge'}>{tag}</span>
							{/if}
						</div>
						<p class="queue-time">
							{m.queue_in_queue({ time: formatTimeInQueue(queue.joined_on, data.today) })}
							<span class="muted">
								{m.queue_since({ date: formatQueueDate(queue.joined_on, language) })}
							</span>
						</p>
						<p class="queue-due">{due ? dueText(due, state) : m.queue_renew_never()}</p>
						{#if queue.note}<p class="queue-note">{queue.note}</p>{/if}

						<div class="queue-actions">
							{#if url}
								<a
									class="button secondary"
									href={url}
									target="_blank"
									rel="noopener noreferrer external"
									aria-label={m.queue_login_label({ queue: name })}
								>
									{m.queue_login()}
								</a>
							{/if}
							{#if due}
								<form
									method="POST"
									action="?/renew"
									use:enhance={(input) => renew(queue.id)(input)}
								>
									<input type="hidden" name="id" value={queue.id} />
									<button
										type="submit"
										class={state === 'ok' ? 'secondary' : ''}
										aria-label={m.queue_renewed_label({ queue: name })}
									>
										{m.queue_renewed_button()}
									</button>
								</form>
							{/if}
						</div>

						<details class="queue-edit" open={formId === queue.id}>
							<summary
								aria-label={m.queue_edit_label({ queue: name })}
								onclick={() => opened.add(queue.id)}
							>
								{m.queue_edit()}
							</summary>
							{#if form && 'saveError' in form && formId === queue.id}
								<p class="error" role="alert">{m.error_generic()}</p>
							{/if}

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
							<form method="POST" action="?/remove" use:enhance={remove(queue.id)}>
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
		<h2 id="suggest-title" tabindex="-1" bind:this={suggestTitle}>
			{alone ? m.queue_suggest_title_alone() : m.queue_suggest_title()}
		</h2>
		{#if hidden}
			<!-- No live region on a text that gets focus: it would be read out twice. -->
			<p class="success" tabindex="-1" bind:this={hiddenNote}>
				{m.queue_suggest_hidden({ queue: hidden })}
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
					<li class="queue">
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
									aria-label={m.queue_suggest_join_label({ queue: landlord.name })}
									onclick={() => (visited = [...visited, landlord.id])}
								>
									{m.queue_suggest_join()}
								</a>
							{/if}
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
						</div>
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

<section class="card" aria-labelledby="add-title">
	<h2 id="add-title" class="add-title" tabindex="-1" bind:this={addTitle}>
		{m.queue_add_title()}
	</h2>
	{#if form && 'added' in form && form.added}
		<p class="success" tabindex="-1" bind:this={addAnswer}>
			{m.queue_added({ queue: form.added })}
		</p>
	{/if}
	{#if form && 'saveError' in form && formId === 'new'}
		<p class="error" tabindex="-1" bind:this={addAnswer}>
			{form.saveError === 'queue_member_not_in_household'
				? m.error_queue_member_not_in_household()
				: m.error_generic()}
		</p>
	{/if}
	{#key joining ?? (form && 'added' in form ? form.added : '')}
		<QueueForm
			{members}
			landlords={data.landlords}
			{areaLandlords}
			defaultMember={me}
			today={data.today}
			values={joining ?? (formId === 'new' ? formValues : null)}
			errors={formId === 'new' && !joining ? formErrors : {}}
			{renewHint}
		/>
	{/key}
</section>

<p class="muted small points">{m.queues_points_note()}</p>

<style>
	.intro {
		margin: 0 0 1rem;
		max-width: 40rem;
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
		gap: 0.5rem;
		margin-top: 0.6rem;
	}

	.queue-actions form {
		margin: 0;
	}

	/* The answers stay together when they wrap under the button, clear of it. */
	.suggest-actions {
		gap: 0.25rem 1rem;
	}

	.answers {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0 1.25rem;
	}

	.answers .tap {
		margin-block: 0;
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
		margin: 0;
		max-width: 40rem;
	}

	/* Clear of the phone's top bar when "I've joined" goes here. */
	.add-title {
		scroll-margin-top: 5rem;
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

	.points {
		max-width: 40rem;
	}
</style>
