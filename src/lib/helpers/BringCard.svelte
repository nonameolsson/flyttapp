<script lang="ts">
	// What friends are asked to bring and eat, who brings what, and the order (spec 7.19).
	import { tick } from 'svelte';
	import { enhance } from '$app/forms';
	import { beforeNavigate } from '$app/navigation';
	import {
		askedFor,
		BRING_LIMITS,
		bringRows,
		comes,
		foodOrder,
		itemName,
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
		toBuy,
		people,
		open,
		form,
		onsaid,
		onwrite
	}: {
		asks: readonly MoveThing[];
		/** About food; null when it is not asked. */
		question: string | null;
		items: readonly AskedItem[];
		/** All that is left on the list "To buy", to choose from. */
		toBuy: readonly (AskedItem & { from_friends: boolean })[];
		people: readonly (InvitePerson & {
			brings: MoveThing[];
			brings_own: string | null;
			food: string | null;
		})[];
		/** Friends can answer now. */
		open: boolean;
		form: InviteForm | null;
		onsaid: (text: string) => void;
		/** To the message about what is missing; none while no message can be sent. */
		onwrite?: () => void;
	} = $props();

	const locale = getLocale();
	const list = new Intl.ListFormat(locale === 'sv' ? 'sv-SE' : 'en-GB');
	const wanted = $derived(askedFor(asks, items, locale));
	const rows = $derived(bringRows(people, items, asks, locale));
	const someone = $derived(people.some(comes));
	const order = $derived(foodOrder(people));

	let changing = $state(false);
	let sending = $state(false);
	let draft = $state({ asks: [] as MoveThing[], food: false, question: '', items: [] as string[] });
	/** The form as it was opened. */
	let before = $state('');
	let again = $state(true);
	const dirty = $derived(changing && JSON.stringify(draft) !== before);
	let had = $state<string[]>([]);
	const MAX_SHOWN = 12;
	/** What friends can bring already comes first; a long list is chosen from on its own page. */
	const choices = $derived([
		...toBuy.filter(({ id }) => had.includes(id)),
		...toBuy.filter(({ id }) => !had.includes(id)).slice(0, Math.max(0, MAX_SHOWN - had.length))
	]);
	/** Answers to the question as it was, when it is another now. */
	const answered = $derived(people.filter(({ food }) => food !== null).length);
	const another = $derived(
		question !== null && draft.food && draft.question.trim() !== question && answered > 0
	);
	beforeNavigate((navigation) => {
		if (!dirty) return;
		if (navigation.willUnload || !confirm(m.settings_leave_confirm())) navigation.cancel();
	});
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
			question: question ?? m.bring_question_default(),
			items: toBuy.filter(({ from_friends }) => from_friends).map(({ id }) => id)
		};
		had = [...draft.items];
		before = JSON.stringify(draft);
		again = true;
		fixed = true;
		changing = true;
		await tick();
		document.getElementById('bring-asks')?.focus();
	}
	/** Who was to bring it is not told by the app. */
	function keepOrAsk(event: Event & { currentTarget: HTMLInputElement }, item: AskedItem) {
		const who = people.find(({ id }) => id === item.brought_by)?.name;
		if (event.currentTarget.checked || !who || confirm(m.lists_friends_stop({ name: who }))) return;
		draft.items = [...draft.items, item.id];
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
						fixed = false;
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
			{#if choices.length > 0}
				<fieldset aria-describedby="bring-items-hint">
					<legend>{m.bring_from_list()}</legend>
					{#each had as id (id)}<input type="hidden" name="had-item" value={id} />{/each}
					<div class="choices">
						{#each choices as item (item.id)}
							<label>
								<input
									type="checkbox"
									name="item"
									value={item.id}
									bind:group={draft.items}
									onchange={(event) => keepOrAsk(event, item)}
								/>
								{itemName(item)}
							</label>
						{/each}
					</div>
					<p class="muted small" id="bring-items-hint">
						{m.bring_from_list_hint()}
						{#if toBuy.length > choices.length}
							{m.bring_from_list_more({ count: toBuy.length - choices.length })}
						{/if}
					</p>
				</fieldset>
			{/if}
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
				{#if another}
					<label class="again">
						<input type="checkbox" name="again" value="yes" bind:checked={again} />
						{m.bring_question_again({ count: answered })}
					</label>
				{/if}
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
		{#if someone}
			{#if rows.length > 0}
				<ul>
					{#each rows as { thing, who, needed }, at (at)}
						<li class:needed>{thing}: {who.length > 0 ? list.format(who) : m.bring_nobody()}</li>
					{/each}
				</ul>
				{#if onwrite && rows.some(({ needed }) => needed)}
					<button type="button" class="secondary" onclick={onwrite}>{m.bring_write()}</button>
				{/if}
			{:else}
				<p>{m.bring_asks_nothing()}</p>
			{/if}
		{:else}
			<p>
				{wanted.length > 0
					? m.bring_asking({ things: list.format(wanted) })
					: m.bring_asks_nothing()}
			</p>
			{#if wanted.length > 0 && open}<p>{m.bring_nobody_comes()}</p>{/if}
		{/if}
		{#if question}<p>{m.bring_asks_question({ question })}</p>{/if}
		<p class="muted small">{open ? m.bring_when() : m.bring_when_closed()}</p>
		<button type="button" class="link" id="bring-change" onclick={change}>
			{m.bring_change()}
		</button>
	{/if}
	{#if order.lines.length > 0 || (question && someone)}
		<div class="order">
			<h3>{m.bring_order()}</h3>
			{#if order.lines.length + order.none.length > 0}
				<ul>
					{#each order.lines as line (line.food)}<li>{orderLine(line)}</li>{/each}
				</ul>
				{#if order.none.length > 0}
					<p>{m.bring_order_none_for({ names: list.format(order.none) })}</p>
				{/if}
				{#if order.missing.length > 0}
					<p>{m.bring_order_missing({ names: list.format(order.missing) })}</p>
				{/if}
				{#if order.lines.length > 0}
					<p class="muted small">{m.bring_order_own()}</p>
					<button type="button" class="secondary" onclick={copyOrder}>
						{copied ? m.bring_order_copied() : m.bring_order_copy()}
					</button>
				{/if}
				{#if copy === false}<p role="alert">{m.bring_order_refused()}</p>{/if}
			{:else}
				<p>{m.bring_order_none()}</p>
			{/if}
		</div>
	{/if}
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

	.needed {
		font-weight: 700;
	}

	ul {
		display: grid;
		gap: 0.25rem;
		width: 100%;
		padding: 0;
		list-style: none;
	}

	fieldset {
		width: 100%;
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
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(min(100%, 8.5rem), 1fr));
		gap: 0 1.25rem;
		width: 100%;
	}

	.again,
	.choices label {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		min-height: 2.75rem;
		font-weight: 400;
	}

	.again input,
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
