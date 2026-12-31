<script lang="ts">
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
	const formValues = $derived((form && 'values' in form && form.values) || null);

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
	<title>{m.queues_title()} · {m.search_title()} · {m.app_name()}</title>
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
							<summary aria-label={m.queue_edit_label({ queue: name })}>{m.queue_edit()}</summary>
							{#if form && 'saveError' in form && formId === queue.id}
								<p class="error" role="alert">{m.error_generic()}</p>
							{/if}
							<QueueForm
								{queue}
								{members}
								landlords={data.landlords}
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
									class="link"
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

<section class="card" aria-labelledby="add-title">
	<h2 id="add-title">{m.queue_add_title()}</h2>
	{#if form && 'added' in form && form.added}
		<p class="success" role="status">{m.queue_added({ queue: form.added })}</p>
	{/if}
	{#if form && 'saveError' in form && formId === 'new'}
		<p class="error" role="alert">
			{form.saveError === 'queue_member_not_in_household'
				? m.error_queue_member_not_in_household()
				: m.error_generic()}
		</p>
	{/if}
	{#key form && 'added' in form ? form.added : ''}
		<QueueForm
			{members}
			landlords={data.landlords}
			{areaLandlords}
			defaultMember={me}
			today={data.today}
			values={formId === 'new' ? formValues : null}
			errors={formId === 'new' ? formErrors : {}}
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

	.queue-edit {
		margin-top: 0.5rem;
	}

	.queue-edit summary {
		cursor: pointer;
		min-height: 2.75rem;
		display: inline-flex;
		align-items: center;
		color: var(--color-action);
		font-weight: 600;
	}

	.queue-edit[open] summary {
		margin-bottom: 0.5rem;
	}

	.queue-edit > form {
		margin-top: 0.75rem;
	}

	.queue-none {
		color: var(--color-muted);
	}

	.points {
		max-width: 40rem;
	}
</style>
