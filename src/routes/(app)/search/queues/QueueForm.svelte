<script lang="ts">
	import { tick } from 'svelte';
	import { enhance } from '$app/forms';
	import { keptOpen } from '#lib/kept-open.ts';
	import { m } from '#lib/paraglide/messages.js';
	import {
		MAX_QUEUE_NAME,
		MAX_QUEUE_NOTE,
		MAX_RENEW_MONTHS,
		type QueueErrors,
		type QueueProblem
	} from '#lib/queues.ts';
	import type { HousingQueueRow } from '#lib/supabase/database.types.ts';

	/**
	 * Adds a housing queue, or edits one (spec 7.14). The landlord comes from
	 * the catalog, the household's own areas' landlords first; a queue that
	 * is not there (a municipal housing agency) is typed by name.
	 */
	let {
		queue = null,
		members,
		landlords,
		areaLandlords,
		defaultMember,
		today,
		values = null,
		errors = {},
		renewHint = null
	}: {
		queue?: Pick<
			HousingQueueRow,
			| 'id'
			| 'user_id'
			| 'landlord_id'
			| 'name'
			| 'url'
			| 'joined_on'
			| 'renew_every_months'
			| 'last_renewed_on'
			| 'note'
		> | null;
		members: { id: string; label: string }[];
		landlords: { id: string; name: string }[];
		/** Landlords ticked in the household's search areas, offered first. */
		areaLandlords: readonly string[];
		defaultMember: string;
		today: string;
		/** What the member typed when the form came back with errors. */
		values?: Record<string, string> | null;
		errors?: QueueErrors;
		/** What to say under the renewal in place of the usual hint. */
		renewHint?: string | null;
	} = $props();

	const key = $derived(queue?.id ?? 'new');
	const start = $derived(
		values ?? {
			member: queue?.user_id ?? defaultMember,
			landlord_id: queue?.landlord_id ?? '',
			name: queue?.name ?? '',
			url: queue?.url ?? '',
			joined_on: queue?.joined_on ?? '',
			renew_every_months: queue?.renew_every_months?.toString() ?? '',
			last_renewed_on: queue?.last_renewed_on ?? '',
			note: queue?.note ?? ''
		}
	);
	// svelte-ignore state_referenced_locally
	let landlordId = $state(start.landlord_id ?? '');

	const stayOpen = keptOpen();
	/** Something is filled in, or wrong, among the fields that are folded away. */
	const hasMore = $derived(
		[start.last_renewed_on, start.url, start.note].some((value) => !!value) ||
			!!(errors.last_renewed_on || errors.url || errors.note)
	);

	/** A browser cannot point at a wrong field that is folded away: open, then ask again. */
	function unfold(event: Event & { currentTarget: HTMLDetailsElement }) {
		const field = event.target;
		if (event.currentTarget.open || !(field instanceof HTMLInputElement)) return;
		event.currentTarget.open = true;
		setTimeout(() => {
			field.focus();
			field.reportValidity();
		});
	}

	/** What a field is described by: its hint, and its error while there is one. */
	const about = (error: unknown, name: string, hint?: string) =>
		[hint && `queue-${hint}-hint-${key}`, error && `queue-${name}-error-${key}`]
			.filter(Boolean)
			.join(' ') || undefined;

	let element = $state<HTMLFormElement>();
	$effect(() => {
		// The form came back: go to the first field that is wrong, which can be above the screen.
		if (!Object.values(errors).some(Boolean)) return;
		void tick().then(() => {
			const field = element?.querySelector<HTMLElement>('[aria-invalid="true"]');
			field?.focus({ preventScroll: true });
			field?.scrollIntoView({ block: 'center' });
		});
	});

	const local = $derived(landlords.filter((l) => areaLandlords.includes(l.id)));
	const others = $derived(landlords.filter((l) => !areaLandlords.includes(l.id)));

	function dateText(problem: QueueProblem | undefined): string | null {
		if (!problem) return null;
		return problem === 'future' ? m.queue_error_future() : m.queue_error_joined();
	}
</script>

<form
	method="POST"
	action={queue ? '?/save' : '?/add'}
	use:enhance
	class="queue-form"
	bind:this={element}
>
	{#if queue}<input type="hidden" name="id" value={queue.id} />{/if}

	{#if members.length > 1}
		<label>
			{m.queue_form_member()}
			<select
				name="member"
				value={start.member}
				aria-invalid={errors.member ? true : undefined}
				aria-describedby={about(errors.member, 'member')}
			>
				{#each members as member (member.id)}
					<option value={member.id}>{member.label}</option>
				{/each}
			</select>
		</label>
	{:else}
		<input type="hidden" name="member" value={start.member} />
	{/if}
	{#if errors.member}<p class="error" role="alert" id="queue-member-error-{key}">
			{m.queue_error_member()}
		</p>{/if}

	<label>
		{m.queue_form_landlord()}
		<select
			name="landlord_id"
			bind:value={landlordId}
			aria-invalid={errors.queue ? true : undefined}
			aria-describedby={about(errors.queue, 'queue')}
		>
			<option value="">{m.queue_form_landlord_other()}</option>
			{#if local.length > 0}
				<optgroup label={m.queue_form_landlord_areas()}>
					{#each local as landlord (landlord.id)}
						<option value={landlord.id}>{landlord.name}</option>
					{/each}
				</optgroup>
				<optgroup label={m.queue_form_landlord_all()}>
					{#each others as landlord (landlord.id)}
						<option value={landlord.id}>{landlord.name}</option>
					{/each}
				</optgroup>
			{:else}
				{#each others as landlord (landlord.id)}
					<option value={landlord.id}>{landlord.name}</option>
				{/each}
			{/if}
		</select>
	</label>

	{#if landlordId === ''}
		<label>
			{m.queue_form_name()}
			<input
				name="name"
				value={start.name}
				maxlength={MAX_QUEUE_NAME}
				autocomplete="off"
				aria-invalid={errors.queue || errors.name ? true : undefined}
				aria-describedby={about(
					errors.queue || errors.name,
					errors.queue ? 'queue' : 'name',
					'name'
				)}
			/>
		</label>
		<p class="hint" id="queue-name-hint-{key}">{m.queue_form_name_hint()}</p>
	{/if}
	{#if errors.queue}<p class="error" role="alert" id="queue-queue-error-{key}">
			{m.queue_error_queue()}
		</p>{/if}
	{#if errors.name}<p class="error" role="alert" id="queue-name-error-{key}">
			{m.queue_error_name()}
		</p>{/if}

	<div class="queue-row">
		<div class="field">
			<label>
				{m.queue_form_joined()}
				<input
					type="date"
					name="joined_on"
					value={start.joined_on}
					max={today}
					required
					aria-invalid={errors.joined_on ? true : undefined}
					aria-describedby={about(errors.joined_on, 'joined')}
				/>
			</label>
			{#if errors.joined_on}
				<p class="error" role="alert" id="queue-joined-error-{key}">{dateText(errors.joined_on)}</p>
			{/if}
		</div>
		<div class="field">
			<label>
				{m.queue_form_renew()}
				<input
					type="number"
					name="renew_every_months"
					value={start.renew_every_months}
					min="1"
					max={MAX_RENEW_MONTHS}
					inputmode="numeric"
					aria-invalid={errors.renew_every_months ? true : undefined}
					aria-describedby={about(errors.renew_every_months, 'renew', 'renew')}
				/>
			</label>
			<p class="hint" id="queue-renew-hint-{key}">{renewHint ?? m.queue_form_renew_hint()}</p>
			{#if errors.renew_every_months}
				<p class="error" role="alert" id="queue-renew-error-{key}">{m.queue_error_renew()}</p>
			{/if}
		</div>
	</div>

	<!-- Nobody needs these to add a queue, so they do not stand before the button. -->
	<details class="more" open={stayOpen('more', hasMore)} oninvalidcapture={unfold}>
		<summary>{m.queue_form_more()}</summary>
		<div class="more-fields">
			<label>
				{m.queue_form_renewed()}
				<input
					type="date"
					name="last_renewed_on"
					value={start.last_renewed_on}
					max={today}
					aria-invalid={errors.last_renewed_on ? true : undefined}
					aria-describedby={about(errors.last_renewed_on, 'renewed', 'renewed')}
				/>
			</label>
			<p class="hint" id="queue-renewed-hint-{key}">{m.queue_form_renewed_hint()}</p>
			{#if errors.last_renewed_on}
				<p class="error" role="alert" id="queue-renewed-error-{key}">
					{errors.last_renewed_on === 'future' ? m.queue_error_future() : m.queue_error_renewed()}
				</p>
			{/if}

			<label>
				{m.queue_form_url()}
				<input
					type="url"
					name="url"
					value={start.url}
					maxlength="300"
					inputmode="url"
					autocomplete="url"
					placeholder="https://"
					aria-invalid={errors.url ? true : undefined}
					aria-describedby={about(errors.url, 'url', 'url')}
				/>
			</label>
			<p class="hint" id="queue-url-hint-{key}">{m.queue_form_url_hint()}</p>
			{#if errors.url}<p class="error" role="alert" id="queue-url-error-{key}">
					{m.queue_error_url()}
				</p>{/if}

			<label>
				{m.queue_form_note()}
				<textarea
					name="note"
					rows="2"
					maxlength={MAX_QUEUE_NOTE}
					value={start.note}
					aria-invalid={errors.note ? true : undefined}
					aria-describedby={about(errors.note, 'note', 'note')}></textarea>
			</label>
			<p class="hint" id="queue-note-hint-{key}">{m.queue_form_note_hint()}</p>
			{#if errors.note}
				<p class="error" role="alert" id="queue-note-error-{key}">
					{errors.note === 'personnummer' ? m.queue_error_personnummer() : m.queue_error_note()}
				</p>
			{/if}
		</div>
	</details>

	<button type="submit">{queue ? m.queue_save() : m.queue_add()}</button>
</form>

<style>
	.queue-form {
		display: grid;
		gap: 0.5rem;
		max-width: 36rem;
	}

	.more summary {
		display: inline-flex;
		align-items: center;
		min-height: 2.75rem;
		cursor: pointer;
		color: var(--color-accent);
		font-weight: 600;
	}

	.more-fields {
		display: grid;
		gap: 0.5rem;
		padding-bottom: 0.5rem;
	}

	.queue-form label {
		display: grid;
		gap: 0.2rem;
	}

	.queue-row {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem 0.75rem;
	}

	.field {
		flex: 1 1 12rem;
		display: grid;
		gap: 0.5rem;
		align-content: start;
	}

	.hint {
		margin: -0.25rem 0 0;
		font-size: 0.875rem;
		color: var(--color-muted);
	}

	.queue-form button {
		justify-self: start;
	}
</style>
