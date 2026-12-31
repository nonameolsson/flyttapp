<script lang="ts">
	import type { Snippet } from 'svelte';
	import { resolve } from '$app/paths';
	import { formatNumber } from '#lib/listings/labels.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { SETTINGS_LIMITS } from '#lib/preferences.ts';
	import type { VisitorTown } from '#lib/server/visitor-towns.ts';
	import type { Town } from '#lib/towns.ts';
	import { RENT_MIN, ROOM_CHOICES, weightFields } from '#lib/visitor.ts';
	import TownPicker from '../(app)/search/TownPicker.svelte';
	import type { Sentence, SentencePlace } from './sentence.svelte.ts';

	/** The search as a sentence with three fields in it, and what follows it in the form. */
	let {
		sentence,
		place,
		children
	}: { sentence: Sentence; place: SentencePlace; children: Snippet } = $props();

	const id = (field: string) => `${place}-${field}`;

	let rentBlank: HTMLElement;
	let rentField: HTMLInputElement;
	let roomsField: HTMLSelectElement;
	let form: HTMLFormElement;

	/** The other sentence says the rent is wrong too, but it is asked about once. */
	const problem = $derived(sentence.place === place ? sentence.rentWrong : null);

	/** The question stands under the rent, wherever the sentence has broken its lines. */
	let sayWidth = $state(0);
	let rentAt = $state(0);
	$effect(() => {
		if (problem === null) return;
		void [sayWidth, sentence.town, sentence.roomsMin, sentence.rentText];
		rentAt = rentBlank.offsetLeft;
	});

	const roomChoices = $derived(
		(ROOM_CHOICES as readonly number[]).includes(sentence.roomsMin)
			? ROOM_CHOICES
			: [...ROOM_CHOICES, sentence.roomsMin]
	);

	export function focusRent() {
		rentField.focus();
	}

	/**
	 * Pressing the button does not leave the rent field first: the question about
	 * a wrong rent would move the button away before it is let go.
	 */
	function onmousedown(event: MouseEvent) {
		if (event.target instanceof Element && event.target.closest('button[type=submit]')) {
			event.preventDefault();
		}
	}

	/** Enter answers the last field too; the button that sends is next. */
	function onkeydown(event: KeyboardEvent) {
		if (event.key !== 'Enter') return;
		event.preventDefault();
		sentence.leaveRent();
		if (sentence.rent !== null) form.querySelector<HTMLElement>('button[type=submit]')?.focus();
	}

	/** A wrong rent is asked about before anything is sent. */
	function onsubmit(event: SubmitEvent) {
		sentence.place = place;
		if (sentence.rent !== null) return;
		event.preventDefault();
		sentence.rentLeft = true;
		focusRent();
	}
</script>

<!-- The press is only kept from taking the focus: the button is what answers it. -->
<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<form
	id={place}
	bind:this={form}
	method="POST"
	action="?/start"
	{onsubmit}
	{onmousedown}
	onfocusin={() => (sentence.place = place)}
>
	<input type="hidden" name="town_id" value={sentence.townId ?? ''} />
	{#each weightFields(sentence.weights) as [name, value] (name)}
		<input type="hidden" {name} {value} />
	{/each}
	<div class="say" bind:clientWidth={sayWidth}>
		<span>{m.welcome_say_town()}</span>
		<span class="blank town" data-width={sentence.town || m.welcome_town_placeholder()}>
			<label class="visually-hidden" for={id('town')}>{m.welcome_town_label()}</label>
			<TownPicker
				id={id('town')}
				bind:value={sentence.town}
				required={false}
				pickonleave
				placeholder={m.welcome_town_placeholder()}
				endpoint={resolve('/welcome/towns')}
				nonetext={m.welcome_town_none()}
				failedtext={m.welcome_town_failed()}
				onpick={(choice: Town) => sentence.pick(choice as VisitorTown)}
				ontype={() => sentence.unpick()}
				onshared={() => (sentence.unsure = 'shared')}
				onenter={() => roomsField.focus()}
				onunknown={() => (sentence.unsure = 'unknown')}
				onfailed={() => (sentence.unsure = 'failed')}
				onsearching={(slow: boolean) => (sentence.searching = slow)}
			/>
		</span>
		<span>{m.welcome_say_rooms()}</span>
		<span class="blank rooms">
			<label class="visually-hidden" for={id('rooms')}>{m.settings_rooms_min()}</label>
			<select
				bind:this={roomsField}
				id={id('rooms')}
				name="rooms_min"
				bind:value={sentence.roomsMin}
			>
				{#each roomChoices as rooms (rooms)}
					<option value={rooms}>
						{rooms === 1 ? m.welcome_room_one() : m.listing_rooms({ rooms: String(rooms) })}
					</option>
				{/each}
			</select>
		</span>
		<span>{m.welcome_say_rent()}</span>
		<span
			class="blank rent"
			class:wrong={sentence.rentWrong !== null}
			data-width={sentence.rentText.padEnd(2, '0')}
			bind:this={rentBlank}
		>
			<label class="visually-hidden" for={id('rent')}>{m.settings_rent_max()}</label>
			<input
				id={id('rent')}
				name="rent_max"
				inputmode="numeric"
				enterkeyhint="next"
				{onkeydown}
				autocomplete="off"
				maxlength="12"
				bind:this={rentField}
				bind:value={sentence.rentText}
				aria-invalid={sentence.rentWrong !== null}
				aria-describedby={problem ? id('rent-error') : undefined}
				oninput={() => sentence.typeRent()}
				onblur={() => sentence.leaveRent()}
			/>
			<span class="unit">{m.welcome_rent_unit()}</span>
		</span>
		{#if problem}
			<div class="rent-error" role="alert" style:--rent-at="{rentAt}px">
				<p id={id('rent-error')}>
					{#if problem.kind === 'low'}
						{problem.meant
							? m.welcome_rent_meant({
									typed: formatNumber(problem.typed),
									meant: formatNumber(problem.meant)
								})
							: m.welcome_rent_low({ min: formatNumber(RENT_MIN) })}
					{:else if problem.kind === 'high'}
						{m.welcome_rent_high({ max: formatNumber(SETTINGS_LIMITS.rent.max) })}
					{:else}
						{m.welcome_rent_error()}
					{/if}
				</p>
				{#if problem.kind === 'low' && problem.meant}
					{@const meant = problem.meant}
					<button
						type="button"
						class="link live"
						onclick={() => {
							sentence.useRent(meant);
							focusRent();
						}}
					>
						{m.welcome_rent_use({ meant: formatNumber(meant) })}
					</button>
				{/if}
			</div>
		{/if}
	</div>
	{@render children()}
</form>

<style>
	.say {
		position: relative;
		/* Large already, so with large text it grows only as far as its longest word fits. */
		--say: min(clamp(2.2rem, 1rem + 4.5vw, 5rem), 14vw);
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.16em 0.24em;
		font-family: var(--font-label);
		font-size: var(--say);
		font-weight: 700;
		line-height: 1.08;
	}

	/* What the visitor fills in: paper let into the shell, typed on. Its width is
	   that of what stands in it, drawn unseen underneath. */
	.blank {
		position: relative;
		display: inline-grid;
		align-items: center;
		max-width: 100%;
		/* Never too low to hit with a thumb. */
		min-height: 2.75rem;
		border-radius: var(--radius);
		border: 1px solid var(--color-keyline);
		border-bottom: max(3px, 0.055em) solid var(--color-rule);
		background: var(--color-surface);
		color: var(--color-carbon);
		font-family: var(--font-carbon);
		line-height: 1.2;
	}

	/* The field inside the paper's borders is what the thumb has to hit. */
	@media (pointer: coarse) {
		.blank {
			min-height: calc(2.75rem + 1px + max(3px, 0.055em));
		}
	}

	.blank > :global(*) {
		grid-area: 1 / 1;
	}

	.blank[data-width]::before {
		content: attr(data-width);
		grid-area: 1 / 1;
		visibility: hidden;
		overflow: hidden;
		padding: 0.09em 0.24em 0;
		font-size: 0.8em;
		white-space: pre;
	}

	.blank :global(input) {
		display: block;
		width: 0;
		min-width: 100%;
	}

	.blank :global(input),
	.blank select {
		height: 100%;
		margin: 0;
		padding: 0.09em 0.24em 0;
		border: 0;
		background-color: transparent;
		color: inherit;
		font: inherit;
		font-size: 0.8em !important;
	}

	.blank :global(input::placeholder) {
		color: var(--color-muted);
	}

	.blank:focus-within {
		outline: 3px solid var(--color-light);
		outline-offset: 3px;
	}

	.blank :global(:is(input, select):focus-visible) {
		outline: none;
	}

	.blank.wrong {
		border-bottom-color: var(--color-error);
	}

	.town {
		min-width: 5.2em;
	}

	.town :global(.town-picker) {
		height: 100%;
	}

	.town :global(.towns) {
		top: calc(100% + 0.6rem);
		right: auto;
		width: max(100%, min(22rem, calc(100vw - 2 * var(--gutter))));
		color: var(--color-text);
		font-family: var(--font-body);
		font-size: 1rem;
		font-weight: 400;
		line-height: 1.4;
	}

	.rooms select {
		appearance: none;
		padding-right: 1.15em;
		background: var(--chevron) right 0.3em center / 0.5em no-repeat;
		cursor: pointer;
	}

	.rooms option {
		font-size: 1rem;
	}

	/* The unit stands after the figure, on the same paper. */
	.rent {
		grid-template-columns: auto auto;
	}

	.rent .unit {
		position: relative;
		/* A field sets its text a pixel lower than a span does. */
		top: 1px;
		grid-area: 1 / 2;
		padding: 0.09em 0.3em 0 0.22em;
		font-size: 0.8em;
	}

	/* It lies over what comes next, so that nothing moves when it is asked. */
	.rent-error {
		position: absolute;
		z-index: 3;
		top: calc(100% + 0.6rem);
		left: max(0px, min(var(--rent-at), 100% - 22rem));
		width: fit-content;
		max-width: 100%;
		padding: 0.55rem 0.75rem;
		border: 1px solid var(--color-error);
		border-radius: var(--radius);
		background: var(--color-warn-tint);
		color: var(--color-text);
		font-family: var(--font-body);
		font-size: 1.0625rem;
		font-weight: 400;
		line-height: 1.5;
	}

	.rent-error p {
		margin: 0;
	}

	.rent-error button {
		min-height: 2.75rem;
	}

	/* On a phone it is as wide as the sentence, and the text it lies over is put
	   away: half words and half lines would show around it. */
	@media (max-width: 45rem) {
		.rent-error {
			left: 0;
			width: 100%;
		}

		.say:has(.rent-error) + :global(p) {
			opacity: 0;
		}
	}

	/* Without JavaScript nothing answers the button. */
	@media (scripting: none) {
		.live {
			display: none;
		}
	}
</style>
