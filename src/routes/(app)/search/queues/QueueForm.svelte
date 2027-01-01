<script lang="ts">
	import { tick } from 'svelte';
	import { enhance } from '$app/forms';
	import { keptOpen } from '#lib/kept-open.ts';
	import { kept } from '#lib/optimistic/optimistic.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import {
		MAX_QUEUE_NAME,
		MAX_QUEUE_NOTE,
		MAX_RENEW_MONTHS,
		RENEW_CHOICES,
		renewalChoice,
		type QueueErrors,
		type QueueProblem,
		type Renewal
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
		joined = null,
		oncancel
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
			| 'never_renew'
			| 'last_renewed_on'
			| 'note'
		> | null;
		members: { id: string; label: string }[];
		landlords: { id: string; name: string; queue_renew_months: number | null }[];
		/** Landlords of the household's search areas, offered first. */
		areaLandlords: readonly string[];
		defaultMember: string;
		today: string;
		/** What the member typed when the form came back with errors. */
		values?: Record<string, string> | null;
		errors?: QueueErrors;
		/** The landlord whose queue was just joined ("I've joined"): it is not asked for. */
		joined?: string | null;
		oncancel?: () => void;
	} = $props();

	const key = $derived(queue?.id ?? (joined ? 'join' : 'new'));
	const known = (id: string) => landlords.find((l) => l.id === id)?.queue_renew_months ?? null;
	const filled = $derived.by((): Record<string, string> => {
		if (values) return values;
		const months = queue ? queue.renew_every_months : joined ? known(joined) : null;
		return {
			member: queue?.user_id ?? defaultMember,
			landlord_id: queue ? (queue.landlord_id ?? 'other') : (joined ?? ''),
			name: queue?.name ?? '',
			url: queue?.url ?? '',
			joined_on: queue?.joined_on ?? (joined ? today : ''),
			renewal: renewalChoice(months, queue?.never_renew),
			renew_every_months: months?.toString() ?? '',
			last_renewed_on: queue?.last_renewed_on ?? '',
			note: queue?.note ?? ''
		};
	});
	// Compared as text: the page's data is new after every save on it, and the same
	// values set again would empty what is typed here and not saved yet.
	const filledText = $derived(JSON.stringify(filled));
	const start = $derived(JSON.parse(filledText) as Record<string, string>);
	let member = $derived(start.member ?? '');
	let typedName = $derived(start.name ?? '');
	let url = $derived(start.url ?? '');
	let joinedOn = $derived(start.joined_on ?? '');
	let renewedOn = $derived(start.last_renewed_on ?? '');
	let note = $derived(start.note ?? '');
	// svelte-ignore state_referenced_locally
	let landlordId = $state(start.landlord_id ?? '');
	// svelte-ignore state_referenced_locally
	let renewal = $state((start.renewal || 'unknown') as Renewal);
	// svelte-ignore state_referenced_locally
	let months = $state(start.renew_every_months ?? '');
	/** The member has answered it, so a landlord picked afterwards leaves it alone. */
	// svelte-ignore state_referenced_locally
	let answered = $state(!!queue || !!values);

	const renewalText: Record<Renewal, () => string> = {
		'12': m.queue_renew_choice_12,
		'6': m.queue_renew_choice_6,
		'24': m.queue_renew_choice_24,
		other: m.queue_renew_choice_other,
		never: m.queue_renew_choice_never,
		unknown: m.queue_renew_choice_unknown
	};
	const choices: Renewal[] = [
		...RENEW_CHOICES.map((choice) => `${choice}` as Renewal),
		'other',
		'never',
		'unknown'
	];

	function pickLandlord() {
		if (answered) return;
		const rule = known(landlordId);
		renewal = renewalChoice(rule);
		months = rule?.toString() ?? '';
	}
	const renewHint = $derived.by(() => {
		if (renewal === 'unknown') return m.queue_form_renew_unknown();
		const rule = known(landlordId);
		const chosen = renewal === 'other' ? months : renewal;
		return rule !== null && `${chosen}` === `${rule}` ? m.queue_form_renew_known() : null;
	});

	/** One at a time: a second tap on a slow connection added the queue twice. */
	let sending = $state(false);
	const memberName = $derived(members.find(({ id }) => id === start.member)?.label ?? '');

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
	use:enhance={(input) => {
		if (sending) return input.cancel();
		sending = true;
		return kept({ reset: false, settled: () => (sending = false) })(input);
	}}
	class="queue-form"
	bind:this={element}
>
	{#if queue}<input type="hidden" name="id" value={queue.id} />{/if}
	{#if joined}<input type="hidden" name="join" value="true" />{/if}

	{#if members.length > 1}
		<label>
			{m.queue_form_member()}
			<select
				name="member"
				bind:value={member}
				aria-invalid={errors.member ? true : undefined}
				aria-describedby={about(errors.member, 'member')}
			>
				{#each members as member (member.id)}
					<option value={member.id}>{member.label}</option>
				{/each}
			</select>
		</label>
	{:else}
		<input type="hidden" name="member" bind:value={member} />
	{/if}
	{#if errors.member}<p class="error" role="alert" id="queue-member-error-{key}">
			{m.queue_error_member()}
		</p>{/if}

	{#if joined}
		<input type="hidden" name="landlord_id" value={joined} />
	{:else}
		<label>
			{m.queue_form_landlord()}
			<select
				name="landlord_id"
				bind:value={landlordId}
				onchange={pickLandlord}
				aria-invalid={errors.queue ? true : undefined}
				aria-describedby={about(errors.queue, 'queue')}
			>
				<option value="">{m.queue_form_landlord_choose()}</option>
				<option value="other">{m.queue_form_landlord_other()}</option>
				{#if local.length > 0}
					<optgroup
						label={members.length > 1
							? m.queue_form_landlord_areas()
							: m.queue_form_landlord_areas_alone()}
					>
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
	{/if}

	{#if landlordId === 'other'}
		<label>
			{m.queue_form_name()}
			<input
				name="name"
				bind:value={typedName}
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
			{errors.queue === 'exists'
				? m.queue_error_exists({ name: memberName })
				: m.queue_error_queue()}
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
					bind:value={joinedOn}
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
				<select
					name="renewal"
					bind:value={renewal}
					onchange={() => (answered = true)}
					aria-describedby={renewHint ? `queue-renew-hint-${key}` : undefined}
				>
					{#each choices as choice (choice)}
						<option value={choice}>{renewalText[choice]()}</option>
					{/each}
				</select>
			</label>
			{#if renewHint}<p class="hint" id="queue-renew-hint-{key}">{renewHint}</p>{/if}
			{#if renewal === 'other'}
				<label>
					{m.queue_form_renew_months()}
					<input
						type="number"
						name="renew_every_months"
						bind:value={() => months, (typed) => (months = `${typed ?? ''}`)}
						min="1"
						max={MAX_RENEW_MONTHS}
						required
						inputmode="numeric"
						aria-invalid={errors.renew_every_months ? true : undefined}
						aria-describedby={about(errors.renew_every_months, 'renew')}
					/>
				</label>
				{#if errors.renew_every_months}
					<p class="error" role="alert" id="queue-renew-error-{key}">{m.queue_error_renew()}</p>
				{/if}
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
					bind:value={renewedOn}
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
					bind:value={url}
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
					bind:value={note}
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

	<div class="send">
		<button type="submit" aria-disabled={sending}>
			{#if sending}
				{queue ? m.queue_saving() : m.queue_adding()}
			{:else}
				{queue ? m.queue_save() : m.queue_add()}
			{/if}
		</button>
		{#if oncancel}
			<button type="button" class="link tap" onclick={oncancel}>{m.nav_cancel()}</button>
		{/if}
	</div>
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

	.send {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem 1.25rem;
	}

	.send .tap {
		margin-block: 0;
	}
</style>
