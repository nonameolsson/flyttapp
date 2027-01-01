<script lang="ts">
	import { resolve } from '$app/paths';
	import { copyText } from '#lib/copy.ts';
	import {
		broughtItem,
		HOWS,
		MAX_LINK,
		MAX_NAME,
		MAX_NOTE,
		MAX_PRICE,
		MAX_QUANTITY,
		MAX_ROOM,
		nameProblem,
		NEEDED,
		webAddress,
		type ItemDetails,
		type MoveItem
	} from '#lib/move-lists.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { isBlank, wholeNumber } from '#lib/typed-number.ts';
	import { textProblem } from '#lib/viewing.ts';
	import { hows, kronor, needed as neededLabels } from './words.ts';

	/**
	 * One thing on a list (issue #394): ticked with one tap, and opened for what can
	 * be written about it. Each field saves itself when it is left.
	 */
	let {
		item,
		members,
		me,
		open,
		asked,
		ontick,
		onopen,
		onchange,
		onremove,
		onanswered,
		onwrite
	}: {
		item: MoveItem;
		/** The signed-in member first. */
		members: { id: string; name: string }[];
		me: string;
		open: boolean;
		/** Just sold: what did it go for? */
		asked: boolean;
		ontick: () => void;
		onopen: () => void;
		onchange: (fields: ItemDetails & { name?: string }) => void;
		onremove: () => void;
		onanswered: () => void;
		/** Leads to the ready message, on the row it is for. */
		onwrite?: () => void;
	} = $props();

	type TextField = 'name' | 'room' | 'note' | 'link';
	type NumberField = 'quantity' | 'price' | 'sold_for';

	const buying = $derived(item.list === 'buy');
	const telling = $derived(item.list === 'tell');
	const nameOf = (id: string | null) =>
		members.find((member) => member.id === id)?.name ?? m.member_unknown();

	/** What is known, in one line under the name. */
	const facts = $derived(
		item.done_at
			? [
					// Two members can have one each of the same.
					telling && item.assignee_id && nameOf(item.assignee_id),
					!buying && item.how === 'sell' && item.sold_for !== null
						? m.lists_sold({ amount: kronor(item.sold_for) })
						: null,
					item.done_by === me
						? m.lists_ticked_by_me()
						: m.lists_ticked_by({ name: nameOf(item.done_by) })
				]
			: [
					item.how && hows[item.how](),
					item.price !== null &&
						(buying ? m.lists_at_most({ amount: kronor(item.price) }) : kronor(item.price)),
					item.room,
					item.from_friends &&
						(broughtItem(item)
							? m.lists_friends_by({ name: item.bringer!.name })
							: m.lists_friends_asked()),
					item.assignee_id && nameOf(item.assignee_id)
				]
	);

	/** Says which of two with the same name. */
	const spoken = $derived(
		telling && item.assignee_id ? `${item.name} (${nameOf(item.assignee_id)})` : item.name
	);

	/** What is wrong, per field; the text stays as it was written. */
	let errors = $state<Partial<Record<TextField | NumberField, string>>>({});
	let copied = $state<boolean | null>(null);

	function saveText(field: TextField, max: number, raw: string) {
		const text = raw.trim();
		const problem = field === 'name' ? nameProblem(text) : textProblem(text, max);
		const link = field === 'link' && text ? webAddress(text) : null;
		errors[field] =
			problem === 'personnummer'
				? m.move_error_personnummer()
				: problem
					? text
						? m.lists_error_long({ max })
						: telling
							? m.lists_name_missing_tell()
							: m.lists_name_missing()
					: field === 'link' && text && !link
						? m.lists_error_link()
						: undefined;
		if (errors[field]) return;
		const value = link ?? (text || null);
		if (value !== item[field]) onchange({ [field]: value });
	}

	function saveNumber(field: NumberField, raw: string): boolean {
		const [min, max] = field === 'quantity' ? [1, MAX_QUANTITY] : [0, MAX_PRICE];
		const value = isBlank(raw) ? null : wholeNumber(raw, field === 'quantity' ? 'none' : 'money');
		const wrong = !isBlank(raw) && (value === null || value < min || value > max);
		errors[field] = wrong
			? m.lists_error_number({ min, max: new Intl.NumberFormat('sv-SE').format(max) })
			: undefined;
		if (wrong) return false;
		if (value !== item[field]) onchange({ [field]: value });
		return true;
	}

	/** Enter saves, as leaving the field does. */
	const onEnter = (event: KeyboardEvent & { currentTarget: HTMLInputElement }) => {
		if (event.key !== 'Enter' || event.isComposing) return;
		event.preventDefault();
		event.currentTarget.dispatchEvent(new Event('change', { bubbles: true }));
	};

	function askFriends(event: Event & { currentTarget: HTMLInputElement }) {
		const on = event.currentTarget.checked;
		// The one who was to bring it is not told by the app.
		if (!on && item.bringer && !confirm(m.lists_friends_stop({ name: item.bringer.name }))) {
			event.currentTarget.checked = true;
			return;
		}
		onchange({ from_friends: on });
	}

	let soldRaw = $state('');
	function answerSold(event: SubmitEvent) {
		event.preventDefault();
		if (saveNumber('sold_for', soldRaw)) onanswered();
	}

	async function copyAd() {
		const lines = [m.lists_ad({ name: item.name })];
		if (item.furniture)
			lines.push(
				m.lists_ad_size({ width: item.furniture.width_cm, depth: item.furniture.depth_cm })
			);
		if (item.price !== null) lines.push(m.lists_ad_price({ amount: kronor(item.price) }));
		copied = await copyText(lines.join('\n'));
	}
</script>

{#snippet text(field: TextField, label: string, max: number, type = 'text')}
	<div class="field">
		<label for="{field}-{item.id}">{label}</label>
		<input
			id="{field}-{item.id}"
			type="text"
			inputmode={type === 'url' ? 'url' : undefined}
			autocapitalize={type === 'url' ? 'none' : 'sentences'}
			autocomplete="off"
			enterkeyhint="done"
			value={item[field] ?? ''}
			aria-invalid={errors[field] ? 'true' : undefined}
			aria-describedby={errors[field] ? `${field}-error-${item.id}` : undefined}
			onchange={(event) => saveText(field, max, event.currentTarget.value)}
			onkeydown={onEnter}
		/>
		{#if errors[field]}
			<p class="field-error" role="alert" id="{field}-error-{item.id}">{errors[field]}</p>
		{/if}
	</div>
{/snippet}

{#snippet number(field: NumberField, label: string)}
	<div class="field number">
		<label for="{field}-{item.id}">{label}</label>
		<input
			id="{field}-{item.id}"
			type="text"
			inputmode="numeric"
			autocomplete="off"
			enterkeyhint="done"
			value={item[field] ?? ''}
			aria-invalid={errors[field] ? 'true' : undefined}
			aria-describedby={errors[field] ? `${field}-error-${item.id}` : undefined}
			onchange={(event) => saveNumber(field, event.currentTarget.value)}
			onkeydown={onEnter}
		/>
		{#if errors[field]}
			<p class="field-error" role="alert" id="{field}-error-{item.id}">{errors[field]}</p>
		{/if}
	</div>
{/snippet}

<!-- A tap on the chosen one takes it back. -->
{#snippet choices(
	label: string,
	options: { value: string; label: string }[],
	chosen: string | null,
	pick: (value: string | null) => void
)}
	<div class="field" role="group" aria-label={label}>
		<span class="label" aria-hidden="true">{label}</span>
		<div class="chips">
			{#each options as option (option.value)}
				<button
					type="button"
					class="chip"
					aria-pressed={option.value === chosen}
					onclick={() => pick(option.value === chosen ? null : option.value)}
				>
					{option.label}
				</button>
			{/each}
		</div>
	</div>
{/snippet}

<li class="item" class:done={item.done_at} id="item-{item.id}">
	<button
		type="button"
		class="tick"
		id="tick-{item.id}"
		aria-label={item.done_at ? m.lists_untick({ name: spoken }) : m.lists_tick({ name: spoken })}
		onclick={ontick}
	>
		<span class="box">
			{#if item.done_at}
				<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 6.5 5 9l4.5-6" /></svg>
			{/if}
		</span>
	</button>
	<div class="body">
		<button type="button" class="name" id="open-{item.id}" aria-expanded={open} onclick={onopen}>
			<span class="lines">
				<span class="what">
					{item.name}{#if (item.quantity ?? 1) > 1}<span class="times">× {item.quantity}</span>{/if}
				</span>
				{#if facts.some(Boolean)}<span class="facts">{facts.filter(Boolean).join(' · ')}</span>{/if}
				{#if item.note && !open}<span class="facts">{item.note}</span>{/if}
			</span>
			<span class="chev" aria-hidden="true"></span>
		</button>

		{#if item.link && !open && !item.done_at}
			<!-- eslint-disable svelte/no-navigation-without-resolve -- a shop's or an ad's own page -->
			<a
				class="link-out small"
				href={item.link}
				target="_blank"
				rel="noopener noreferrer"
				aria-label={m.lists_link_of({ name: item.name })}
			>
				{m.lists_open_link()}
			</a>
			<!-- eslint-enable svelte/no-navigation-without-resolve -->
		{/if}

		{#if asked}
			<form class="sold" onsubmit={answerSold} novalidate>
				<label for="sold-{item.id}">{m.lists_ask_sold()}</label>
				<div class="sold-row">
					<input
						id="sold-{item.id}"
						type="text"
						inputmode="numeric"
						autocomplete="off"
						placeholder="kr"
						bind:value={soldRaw}
						aria-invalid={errors.sold_for ? 'true' : undefined}
						aria-describedby={errors.sold_for ? `sold-error-${item.id}` : undefined}
					/>
					<button type="submit">{m.lists_save()}</button>
					<button type="button" class="link" onclick={onanswered}>{m.lists_ask_sold_skip()}</button>
				</div>
				{#if errors.sold_for}
					<p class="field-error" role="alert" id="sold-error-{item.id}">{errors.sold_for}</p>
				{/if}
			</form>
		{/if}

		{#if open}
			<div class="details">
				{#if onwrite}
					<div class="write">
						<button type="button" class="secondary" onclick={onwrite}>
							{m.lists_message_write()}
						</button>
					</div>
				{/if}
				{#if buying}
					{@render choices(
						m.lists_needed(),
						NEEDED.map((value) => ({ value, label: neededLabels[value]() })),
						item.needed,
						(value) => onchange({ needed: value as MoveItem['needed'] })
					)}
				{:else if !telling}
					{@render choices(
						m.lists_how(),
						HOWS.map((value) => ({ value, label: hows[value]() })),
						item.how,
						// A piece of furniture is always on its way somewhere while it is on this list:
						// taking the choice back takes it off, as on the furniture's own page.
						(value) =>
							value || !item.furniture_id ? onchange({ how: value as MoveItem['how'] }) : onremove()
					)}
				{/if}
				{#if members.length > 1}
					{@render choices(
						buying ? m.lists_who_buy() : telling ? m.lists_who_tell() : m.lists_who_part(),
						members.map(({ id, name }) => ({ value: id, label: name })),
						item.assignee_id,
						(value) => onchange({ assignee_id: value })
					)}
				{/if}
				{#if buying && !item.done_at}
					<div class="friends">
						<label>
							<input
								type="checkbox"
								checked={item.from_friends}
								aria-describedby="friends-hint-{item.id}"
								onchange={askFriends}
							/>
							{m.lists_friends_ask()}
						</label>
						<p class="muted small" id="friends-hint-{item.id}">{m.lists_friends_hint()}</p>
					</div>
				{/if}
				{#if buying}
					<div class="pair">
						{@render number('quantity', m.lists_quantity())}
						{@render number('price', m.lists_price_buy())}
					</div>
					{@render text('room', m.lists_room(), MAX_ROOM)}
					{@render text('link', m.lists_link_buy(), MAX_LINK, 'url')}
				{:else}
					{#if item.how === 'sell'}
						{@render number('price', m.lists_price_part())}
						{#if !item.done_at}
							<div>
								<button type="button" class="secondary" onclick={() => void copyAd()}>
									{m.lists_copy_ad()}
								</button>
								<p class="small" role="status">
									{copied === null ? '' : copied ? m.lists_copied() : m.lists_copy_failed()}
								</p>
							</div>
						{/if}
						{#if item.done_at}{@render number('sold_for', m.lists_sold_for())}{/if}
						{@render text('link', m.lists_link_part(), MAX_LINK, 'url')}
					{/if}
					<div class="field">
						<label for="note-{item.id}">{m.lists_note()}</label>
						<textarea
							id="note-{item.id}"
							rows="2"
							value={item.note ?? ''}
							aria-invalid={errors.note ? 'true' : undefined}
							aria-describedby="note-hint-{item.id}{errors.note ? ` note-error-${item.id}` : ''}"
							onchange={(event) => saveText('note', MAX_NOTE, event.currentTarget.value)}
						></textarea>
						<p class="muted small" id="note-hint-{item.id}">
							{telling ? m.lists_note_hint_tell() : m.lists_note_hint()}
						</p>
						{#if errors.note}
							<p class="field-error" role="alert" id="note-error-{item.id}">{errors.note}</p>
						{/if}
					</div>
				{/if}
				{#if item.furniture_id}
					<p class="small">
						{m.lists_furniture_own()}
						<a class="tap" href={resolve('/(app)/us/furniture')}>{m.lists_furniture()} →</a>
					</p>
				{:else}
					{@render text('name', telling ? m.lists_name_tell() : m.lists_name(), MAX_NAME)}
				{/if}
				<div class="ways">
					<button type="button" class="secondary" onclick={onopen}>{m.lists_close()}</button>
					<button type="button" class="link" onclick={onremove}>{m.lists_remove()}</button>
				</div>
				<p class="muted small">{m.autosave_idle()}</p>
			</div>
		{/if}
	</div>
</li>

<style>
	.item {
		display: grid;
		grid-template-columns: 2.75rem minmax(0, 1fr);
		gap: 0 0.25rem;
		margin: 0 0 0 -0.6rem;
		padding: 0.25rem 0;
	}

	.item + :global(.item) {
		border-top: 1px dashed var(--color-keyline);
	}

	/* The whole square is the target; the box inside is what is seen. */
	.tick {
		display: grid;
		place-items: center;
		width: 2.75rem;
		height: 2.75rem;
		min-height: 0;
		padding: 0;
		border: 0;
		background: none;
	}

	.box {
		display: grid;
		place-items: center;
		width: 1.4rem;
		height: 1.4rem;
		border: 2px solid var(--color-accent);
		border-radius: var(--radius);
		background: var(--color-surface);
	}

	.done .box {
		border-color: var(--color-success);
	}

	.box svg {
		width: 1rem;
		height: 1rem;
		fill: none;
		stroke: var(--color-success);
		stroke-width: 2;
	}

	.body {
		container-type: inline-size;
		min-width: 0;
		overflow-wrap: anywhere;
	}

	.name {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem;
		width: 100%;
		min-height: 2.75rem;
		padding: 0.3rem 0;
		border: 0;
		background: none;
		color: var(--color-text);
		font-family: var(--font-body);
		font-size: 1rem;
		font-weight: 400;
		letter-spacing: 0;
		text-align: left;
		text-transform: none;
	}

	.lines {
		display: flex;
		flex-direction: column;
		min-width: 0;
	}

	/* As on the tasks of the moving plan. */
	.chev {
		flex: none;
		width: 0.75rem;
		height: 0.5rem;
		background: var(--chevron) no-repeat center / contain;
		transform: rotate(-90deg);
		transition: transform 150ms ease-out;
	}

	[aria-expanded='true'] .chev {
		transform: none;
	}

	/* With very large text the words need the room. */
	@container (max-width: 9rem) {
		.chev {
			display: none;
		}
	}

	/* As high as a finger, and clear of the row above and the one below. */
	.link-out {
		display: inline-flex;
		align-items: center;
		min-height: 2.75rem;
	}

	.what {
		font-weight: 700;
	}

	.times {
		margin-left: 0.4em;
		font-family: var(--font-carbon);
		color: var(--color-carbon);
	}

	.done .what {
		font-weight: 400;
		color: var(--color-muted);
		text-decoration: line-through;
	}

	.facts {
		font-size: 0.95rem;
		color: var(--color-muted);
	}

	@media (hover: hover) {
		.tick:hover,
		.name:hover {
			background: none;
		}

		.tick:hover .box {
			background: color-mix(in srgb, var(--color-accent) 12%, var(--color-surface));
		}

		.name:hover .what {
			text-decoration: underline;
			text-underline-offset: 0.15em;
		}
	}

	.details {
		display: grid;
		gap: 0.9rem;
		max-width: 30rem;
		padding: 0.35rem 0 0.9rem;
	}

	.field {
		display: grid;
		gap: 0.3rem;
		margin: 0;
	}

	.field p,
	.details p {
		margin: 0;
	}

	.field label,
	.label,
	.sold label {
		font-weight: 700;
	}

	.friends label {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		min-height: 2.75rem;
		font-weight: 700;
	}

	.friends input {
		flex: none;
		width: 1.35rem;
		height: 1.35rem;
		margin: 0;
	}

	.number input {
		max-width: 10rem;
	}

	.pair {
		display: flex;
		flex-wrap: wrap;
		align-items: end;
		gap: 0.9rem;
	}

	.pair .number:first-child input {
		width: 5.5rem;
	}

	.chips,
	.ways,
	.sold-row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem;
	}

	.ways {
		gap: 0.5rem 1.5rem;
	}

	.ways .link,
	.sold-row .link {
		min-height: 2.75rem;
	}

	.sold {
		display: grid;
		gap: 0.3rem;
		margin: 0.25rem 0 0.75rem;
	}

	.sold-row input {
		width: 7rem;
	}
</style>
