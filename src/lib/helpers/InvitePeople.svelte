<script lang="ts">
	// Everyone who has been asked to help with the move, and what they said (spec 7.19).
	import { tick } from 'svelte';
	import { enhance } from '$app/forms';
	import { beforeNavigate } from '$app/navigation';
	import { personBrings, type AskedItem } from '#lib/bring.ts';
	import PersonForm from '#lib/helpers/PersonForm.svelte';
	import {
		byTime,
		countPeople,
		notThen,
		partName,
		partStay,
		samePeople,
		standing,
		staySays,
		type InviteJob,
		type InvitePerson
	} from '#lib/invite.ts';
	import { formatShortDate } from '#lib/listings/labels.ts';
	import { confirmed, kept, refocus } from '#lib/optimistic/optimistic.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import type { InviteForm } from '#lib/server/invite-actions.ts';
	import type { MovePartFields, MoveThing } from '#lib/supabase/database.types.ts';

	type Person = InvitePerson & {
		answered_at: string | null;
		brings: MoveThing[];
		brings_own: string | null;
		food: string | null;
	};

	let {
		people,
		parts,
		jobs,
		items,
		asks,
		foodQuestion,
		today,
		dayUrl,
		form,
		onsaid
	}: {
		people: readonly Person[];
		parts: readonly (MovePartFields & { id: string })[];
		jobs: readonly InviteJob[];
		/** On the list "To buy", which friends can bring. */
		items: readonly AskedItem[];
		asks: readonly MoveThing[];
		foodQuestion: string | null;
		today: string;
		/** Where they are ticked as they come. */
		dayUrl: string;
		form: InviteForm | null;
		/** What was done, said aloud by the page. */
		onsaid: (text: string) => void;
	} = $props();

	const locale = $derived(getLocale());
	const ORDER = ['coming', 'waiting', 'declined'];
	const sorted = $derived(
		[...people].sort(
			(a, b) =>
				ORDER.indexOf(standing(a)) - ORDER.indexOf(standing(b)) ||
				a.name.localeCompare(b.name, 'sv')
		)
	);
	const same = $derived(samePeople(people));
	const label = {
		coming: m.invite_person_coming,
		waiting: m.invite_person_waiting,
		declined: m.invite_person_declined
	};
	const list = $derived(new Intl.ListFormat(locale === 'sv' ? 'sv-SE' : 'en-GB'));
	const counts = $derived(countPeople(people));
	/** "2 kommer, 1 har inte svarat": the whole list in a line. */
	const sum = $derived(
		[
			{ count: counts.coming, say: m.invite_coming },
			{ count: counts.waiting, say: m.invite_waiting },
			{ count: counts.declined, say: m.invite_cannot }
		]
			.filter(({ count }) => count > 0)
			.map(({ count, say }) => say({ count }))
			.join(', ')
	);
	let settling = $state(false);
	const named = (ids: readonly string[], stays: InvitePerson['stays'] = {}) =>
		list.format(
			parts
				.filter(({ id }) => ids.includes(id))
				.sort(byTime)
				.map((part) => {
					const said = stays[part.id];
					const stay = notThen(part, said) ? said : partStay(part, said);
					const name = partName(part, locale);
					return stay ? `${name} (${staySays(stay, locale)})` : name;
				})
		);

	const doing = ({ id, unconfirmed }: Person) =>
		jobs
			.filter((job) => job.helpers.includes(id) && !unconfirmed.includes(job.part_id))
			.map(({ name }) => name);

	/** The person being changed, or 'new'. */
	let changing = $state<string | null>(null);
	/** Something in the open form is not saved: asked about before it goes. */
	let dirty = $state(false);
	const stay = () => dirty && !confirm(m.settings_leave_confirm());
	beforeNavigate((navigation) => {
		if (!dirty || navigation.willUnload) {
			// Closing the tab or a full page load: the browser asks on its own.
			if (dirty) navigation.cancel();
			return;
		}
		if (stay()) navigation.cancel();
	});
	async function show(who: string | null, id: string) {
		changing = who;
		await tick();
		document.getElementById(id)?.focus();
	}
	function saved(name: string, id: string) {
		onsaid(m.invite_person_saved({ name }));
		void show(null, id);
	}
</script>

<section class="card" aria-labelledby="people-title">
	<h2 id="people-title" tabindex="-1">{m.invite_people_title()}</h2>
	{#if people.length > 1}<p>{sum}</p>{/if}
	{#if parts.some(({ id, day }) => day === today && people.some((one) => one.parts.includes(id)))}
		<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved by the page -->
		<p class="day"><a class="tap" href={dayUrl}>{m.helpers_day_link()} →</a></p>
	{/if}
	{#each same as { answer, added } (answer.id)}
		<form
			class="same"
			method="POST"
			action="?/same"
			aria-labelledby="same-{answer.id}"
			use:enhance={(input) => {
				settling = true;
				const yes = input.formData.get('same') === 'yes';
				return kept({
					navigate: false,
					settled: () => (settling = false),
					after: (type) => {
						if (type !== 'success') return;
						onsaid(yes ? m.invite_same_merged({ name: answer.name }) : m.invite_same_apart());
						void refocus(() => document.getElementById('people-title'));
					}
				})(input);
			}}
		>
			<h3 id="same-{answer.id}">{m.invite_same_title({ name: answer.name })}</h3>
			<p>{m.invite_same_body({ name: answer.name })}</p>
			<input type="hidden" name="answer" value={answer.id} />
			<input type="hidden" name="added" value={added.id} />
			<div class="ways">
				<button type="submit" name="same" value="yes" class="secondary" disabled={settling}>
					{m.invite_same_yes()}
				</button>
				<button type="submit" name="same" value="no" class="secondary" disabled={settling}>
					{m.invite_same_no()}
				</button>
			</div>
			{#if form?.about === answer.id && form.inviteFailed}
				<p class="error" role="alert">{m.error_generic()}</p>
			{/if}
		</form>
	{/each}
	{#if sorted.length === 0}
		<p class="muted">{m.invite_people_none()}</p>
	{:else}
		<ul>
			{#each sorted as person (person.id)}
				{@const is = standing(person)}
				<li>
					{#if changing === person.id}
						<h3>{person.name}</h3>
						<PersonForm
							{person}
							{parts}
							{items}
							{asks}
							{foodQuestion}
							{today}
							bind:dirty
							{form}
							onsaved={(name: string) => saved(name, `person-${person.id}`)}
							oncancel={() => show(null, `person-${person.id}`)}
						/>
						<form
							method="POST"
							action="?/removePerson"
							use:enhance={confirmed(
								() => m.invite_person_remove_confirm({ name: person.name }),
								kept({
									navigate: false,
									after: (type) => {
										if (type !== 'success') return;
										changing = null;
										onsaid(m.invite_person_removed({ name: person.name }));
										void refocus(() => document.getElementById('people-title'));
									}
								})
							)}
						>
							<input type="hidden" name="id" value={person.id} />
							<button type="submit" class="link">{m.invite_part_remove()}</button>
						</form>
					{:else}
						<div class="head">
							<h3>{person.name}</h3>
							<button
								type="button"
								class="link"
								id="person-{person.id}"
								aria-label="{m.invite_part_change()}: {person.name}"
								onclick={() => {
									if (!stay()) void show(person.id, `person-${person.id}-name`);
								}}
							>
								{m.invite_part_change()}
							</button>
						</div>
						{#if is !== 'waiting' || person.parts.length === 0}
							<p>
								<strong>
									{is === 'waiting' && person.answered_at ? m.invite_person_left() : label[is]()}
								</strong>{#if is === 'coming'}: {named(
										person.parts.filter((id) => !person.unconfirmed.includes(id)),
										person.stays
									)}{/if}
							</p>
						{/if}
						{#each (person.onDay ?? []).filter(({ part_id }) => !person.unconfirmed.includes(part_id)) as { part_id, late } (part_id)}
							<p>
								{late
									? m.helpers_day_late({ part: named([part_id]), time: late })
									: m.helpers_day_here({ part: named([part_id]) })}
							</p>
						{/each}
						{#if person.unconfirmed.length > 0}
							<p>
								{m.invite_person_unconfirmed({ parts: named(person.unconfirmed) })}
							</p>
						{/if}
						{#if person.moved.length > 0}
							<p>{m.invite_person_moved({ parts: named(person.moved) })}</p>
						{/if}
						{#if doing(person).length > 0}
							<p>{m.invite_jobs_of({ jobs: list.format(doing(person)) })}</p>
						{/if}
						{#if personBrings(person, items, locale).length > 0}
							<p>
								{m.bring_person_brings({
									things: list.format(personBrings(person, items, locale))
								})}
							</p>
						{/if}
						{#if person.food}
							<p>{m.bring_person_eats({ food: person.food })}</p>
						{:else if person.food === '' && foodQuestion !== null}
							<p>{m.bring_person_eats_nothing()}</p>
						{/if}
						{#if form?.savedPerson === person.id && (form.lost || form.bringsFailed)}
							<p class="error" role="alert">
								{form.lost
									? m.bring_person_lost({ things: list.format(form.lost) })
									: m.bring_person_failed()}
							</p>
						{/if}
						{#if person.message}<p>”{person.message}”</p>{/if}
						{#if person.note}<p>{m.invite_person_noted({ note: person.note })}</p>{/if}
						{#if person.answered_at}
							<p class="muted small">
								{(person.corrected ? m.invite_person_link_corrected : m.invite_person_link)({
									date: formatShortDate(person.answered_at, 'Europe/Stockholm')
								})}
							</p>
						{/if}
					{/if}
				</li>
			{/each}
		</ul>
	{/if}
	{#if changing === 'new'}
		<h3>{m.invite_person_add()}</h3>
		<PersonForm
			{parts}
			{items}
			{asks}
			{foodQuestion}
			{today}
			bind:dirty
			{form}
			onsaved={(name: string) => saved(name, 'add-person')}
			oncancel={() => show(null, 'add-person')}
		/>
	{:else if changing === null}
		<button
			type="button"
			class="secondary"
			id="add-person"
			onclick={() => show('new', 'person-new-name')}
		>
			{m.invite_person_add()}
		</button>
	{/if}
</section>

<style>
	.day {
		margin-bottom: 0.75rem;
	}

	section,
	.same {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		justify-items: start;
		gap: 0.75rem;
		overflow-wrap: anywhere;
	}

	section > :global(*),
	.same > * {
		margin: 0;
	}

	section > :global(.person-form),
	ul {
		width: 100%;
	}

	.same {
		width: 100%;
		padding: 0.75rem;
		border: 1px dashed var(--color-keyline);
		border-radius: var(--radius);
	}

	.ways {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
	}

	ul {
		padding: 0;
		list-style: none;
	}

	li {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 0.15rem;
		margin: 0;
		padding-block: 0.75rem;
		border-top: 1px solid var(--color-border);
	}

	li:first-child {
		padding-top: 0;
		border-top: none;
	}

	h3,
	li p,
	li form {
		margin: 0;
	}

	.head {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 1rem;
	}

	button {
		min-height: 2.75rem;
	}

	.head .link {
		flex: none;
		margin-block: -0.6rem;
	}

	h2:focus {
		outline: none;
	}
</style>
