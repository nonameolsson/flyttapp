<script lang="ts">
	// What friends are asked to bring and eat, what nobody brings yet, and the order (spec 7.19).
	import { tick } from 'svelte';
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import {
		askedFor,
		BRING_LIMITS,
		foodOrder,
		lacking,
		orderLine,
		thingName,
		THINGS,
		type AskedItem
	} from '#lib/bring.ts';
	import { copyText } from '#lib/copy.ts';
	import type { InvitePerson } from '#lib/invite.ts';
	import { kept } from '#lib/optimistic/optimistic.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import type { InviteForm } from '#lib/server/invite-actions.ts';
	import type { MoveThing } from '#lib/supabase/database.types.ts';

	let {
		asks,
		question,
		items,
		people,
		listingId,
		form,
		onsaid
	}: {
		asks: readonly MoveThing[];
		/** About food; null when it is not asked. */
		question: string | null;
		items: readonly AskedItem[];
		people: readonly (InvitePerson & {
			brings: MoveThing[];
			brings_own: string | null;
			food: string | null;
		})[];
		listingId: string;
		form: InviteForm | null;
		onsaid: (text: string) => void;
	} = $props();

	const locale = getLocale();
	const list = new Intl.ListFormat(locale === 'sv' ? 'sv-SE' : 'en-GB');
	const wanted = $derived(askedFor(asks, items, locale));
	const missing = $derived(lacking(people, items, asks, locale).missing);
	const someone = $derived(people.some(({ parts }) => parts.length > 0));
	const order = $derived(foodOrder(people));

	let changing = $state(false);
	let sending = $state(false);
	let draft = $state({ asks: [] as MoveThing[], food: false, question: '' });
	/** What is wrong is taken away when the field is changed. */
	let fixed = $state(false);
	const wrong = $derived(!fixed && form?.about === 'asks' && form.asksProblem === true);
	const text = $derived(order.lines.map(orderLine).join('\n'));
	/** What was copied, so that a new answer can be copied again; false when the phone said no. */
	let copy = $state<string | false | null>(null);
	const copied = $derived(copy === text);

	async function change() {
		draft = {
			asks: [...asks],
			food: question !== null,
			question: question ?? m.bring_question_default()
		};
		fixed = true;
		changing = true;
		await tick();
		document.getElementById('bring-asks')?.focus();
	}
	async function stop() {
		changing = false;
		await tick();
		document.getElementById('bring-change')?.focus();
	}
	async function copyOrder() {
		const now = text;
		copy = (await copyText(now)) && now;
		onsaid(copy ? m.bring_order_copied() : '');
	}
</script>

<section class="card" aria-labelledby="bring-title">
	<h2 id="bring-title">{m.bring_title()}</h2>
	{#if changing}
		<form
			method="POST"
			action="?/asks"
			novalidate
			use:enhance={(input) => {
				sending = true;
				fixed = false;
				return kept({
					reset: false,
					navigate: false,
					settled: () => (sending = false),
					after: (type) => {
						if (type === 'success') {
							onsaid(m.bring_asks_saved());
							void stop();
							return;
						}
						if (wrong) void tick().then(() => document.getElementById('bring-question')?.focus());
					}
				})(input);
			}}
		>
			<fieldset id="bring-asks" tabindex="-1">
				<legend>{m.bring_asks()}</legend>
				<div class="choices">
					{#each THINGS as thing (thing)}
						<label>
							<input type="checkbox" name="ask" value={thing} bind:group={draft.asks} />
							{thingName(thing, locale)}
						</label>
					{/each}
				</div>
			</fieldset>
			<div class="choices">
				<label>
					<input type="checkbox" name="food" value="yes" bind:checked={draft.food} />
					{m.bring_asks_food()}
				</label>
			</div>
			{#if draft.food}
				<div class="field">
					<label for="bring-question">{m.bring_question()}</label>
					<input
						id="bring-question"
						name="question"
						autocomplete="off"
						maxlength={BRING_LIMITS.question}
						bind:value={draft.question}
						oninput={() => (fixed = true)}
						aria-invalid={wrong ? true : undefined}
						aria-describedby="bring-question-hint{wrong ? ' bring-question-error' : ''}"
					/>
					<p class="muted small" id="bring-question-hint">{m.bring_question_hint()}</p>
					{#if wrong}
						<p class="field-error" id="bring-question-error" role="alert">
							{m.bring_question_error()}
						</p>
					{/if}
				</div>
			{/if}
			{#if form?.about === 'asks' && form.inviteFailed}
				<p class="error" role="alert">{m.error_generic()}</p>
			{/if}
			<div class="ways">
				<button type="submit" disabled={sending} aria-busy={sending}>{m.invite_part_save()}</button>
				<button type="button" class="secondary" onclick={stop}>{m.nav_cancel()}</button>
			</div>
		</form>
	{:else}
		<p>
			{wanted.length > 0 ? m.bring_asking({ things: list.format(wanted) }) : m.bring_asks_nothing()}
		</p>
		{#if missing.length > 0 && missing.length === wanted.length}
			<p>{m.bring_missing_all()}</p>
		{:else if missing.length > 0}
			<p><strong>{m.bring_missing({ things: list.format(missing) })}</strong></p>
		{:else if someone && wanted.length > 0}
			<p>{m.bring_all()}</p>
		{/if}
		{#if question}<p>{m.bring_asks_question({ question })}</p>{/if}
		<button type="button" class="link" id="bring-change" onclick={change}>
			{m.bring_change()}
		</button>
	{/if}
	{#if order.lines.length > 0 || (question && someone)}
		<div class="order">
			<h3>{m.bring_order()}</h3>
			{#if order.lines.length > 0}
				<ul>
					{#each order.lines as line (line.food)}<li>{orderLine(line)}</li>{/each}
				</ul>
				{#if order.missing.length > 0}
					<p>{m.bring_order_missing({ names: list.format(order.missing) })}</p>
				{/if}
				<button type="button" class="secondary" onclick={copyOrder}>
					{copied ? m.bring_order_copied() : m.bring_order_copy()}
				</button>
				{#if copy === false}<p role="alert">{m.bring_order_refused()}</p>{/if}
			{:else}
				<p>{m.bring_order_none()}</p>
			{/if}
		</div>
	{/if}
	<p class="muted small">
		{m.bring_from_list()}
		<!-- eslint-disable svelte/no-navigation-without-resolve -- resolved, with the list to open -->
		<a class="tap" href="{resolve('/(app)/listings/[id]/move/lists', { id: listingId })}?list=buy">
			{m.bring_to_list()}
		</a>
		<!-- eslint-enable svelte/no-navigation-without-resolve -->
	</p>
</section>

<style>
	section,
	form,
	.order {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		justify-items: start;
		gap: 0.75rem;
		width: 100%;
		overflow-wrap: anywhere;
		hyphens: auto;
	}

	section > *,
	.order > *,
	p {
		margin: 0;
	}

	.order {
		padding-top: 0.75rem;
		border-top: 1px solid var(--color-border);
	}

	h3 {
		font-size: 1.15rem;
	}

	ul {
		padding: 0;
		list-style: none;
	}

	fieldset {
		min-width: 0;
		margin: 0;
		padding: 0;
		border: none;
	}

	fieldset:focus {
		outline: none;
	}

	legend {
		padding: 0;
		font-weight: 700;
	}

	.choices {
		display: flex;
		flex-wrap: wrap;
		gap: 0 1.25rem;
	}

	.choices label {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		min-height: 2.75rem;
		font-weight: 400;
	}

	.choices input {
		flex: none;
		width: 1.35rem;
		height: 1.35rem;
		margin: 0;
	}

	.field {
		width: 100%;
		margin: 0;
	}

	.field input,
	button {
		min-height: 2.75rem;
	}

	.ways {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem 1rem;
	}
</style>
