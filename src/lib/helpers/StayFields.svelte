<script lang="ts">
	// "I can only stay part of the time": from when to when, folded until it is needed (spec 7.19).
	import { tick, untrack } from 'svelte';
	import { partStay, staySays, wrongEnd } from '#lib/invite.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { Language, MovePartFields, MoveStay } from '#lib/supabase/database.types.ts';

	let {
		part,
		name,
		stay = $bindable(),
		label,
		wrong = null,
		locale
	}: {
		part: Pick<MovePartFields, 'starts_at' | 'ends_at'> & { id: string };
		/** The part's, for who hears the fields and not what is around them. */
		name: string;
		/** As typed; left alone it is the whole part. */
		stay: MoveStay | undefined;
		/** Said by the friend, or by a member about them. */
		label: string;
		wrong?: 'order' | 'outside' | null;
		locale: Language;
	} = $props();

	const options = $derived({ locale });
	const said = $derived(stay ? partStay(part, stay) : null);
	let open = $state(untrack(() => said !== null));
	$effect(() => {
		if (wrong) open = true;
	});
	function set(end: keyof MoveStay, value: string) {
		stay = { from: null, until: null, ...stay, [end]: value || null };
		removed = false;
	}
	let removed = $state(false);
	async function all() {
		stay = undefined;
		removed = true;
		await tick();
		document.getElementById(`from-${part.id}`)?.focus();
	}
	const clock = (time: string | null) => time?.slice(0, 5) ?? '';
	/** When the part is on, so that nobody has to look for it. */
	const outside = $derived(
		part.starts_at && part.ends_at
			? m.invite_error_stay_between(
					{ from: clock(part.starts_at), until: clock(part.ends_at) },
					options
				)
			: part.starts_at
				? m.invite_error_stay_after({ time: clock(part.starts_at) }, options)
				: m.invite_error_stay_before({ time: clock(part.ends_at) }, options)
	);
	const isWrong = (end: keyof MoveStay) =>
		wrong === 'order' || (wrong === 'outside' && !!stay && wrongEnd(part, stay) === end);
	const describe = $derived(`stay-${part.id}-hint${wrong ? ` stay-${part.id}-error` : ''}`);
</script>

{#snippet field(end: keyof MoveStay, text: string)}
	<div>
		<label for="{end}-{part.id}">{text}<span class="visually-hidden"> {name}</span></label>
		<input
			type="time"
			id="{end}-{part.id}"
			name="{end}-{part.id}"
			value={stay?.[end] ?? ''}
			oninput={({ currentTarget }) => set(end, currentTarget.value)}
			aria-invalid={isWrong(end) ? true : undefined}
			aria-describedby={describe}
		/>
	</div>
{/snippet}

<details class="stay" bind:open>
	<summary>
		{label}{#if said && !open}: {staySays(said, locale)}{/if}
		<span class="visually-hidden">{name}</span>
	</summary>
	<div class="times">
		{@render field('from', m.invite_stay_from_label({}, options))}
		{@render field('until', m.invite_stay_until_label({}, options))}
	</div>
	<p class="muted small" id="stay-{part.id}-hint">{m.invite_stay_hint({}, options)}</p>
	{#if wrong}
		<p class="field-error" id="stay-{part.id}-error" role="alert">
			{wrong === 'order' ? m.invite_error_stay_order({}, options) : outside}
		</p>
	{/if}
	<p class="visually-hidden" role="status">
		{#if removed}{m.invite_stay_removed({}, options)}{/if}
	</p>
	{#if stay?.from || stay?.until}
		<button type="button" class="link" onclick={all}>{m.invite_stay_all({}, options)}</button>
	{/if}
</details>

<style>
	summary {
		display: flex;
		align-items: center;
		min-height: 2.75rem;
		/* An extra for a few, so quieter than the part it belongs to. */
		font-family: var(--font-body);
		font-weight: 400;
		letter-spacing: normal;
		text-transform: none;
	}

	.times {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(7rem, 100%), 1fr));
		gap: 0.5rem 1rem;
		max-width: 20rem;
	}

	input {
		min-height: 2.75rem;
	}

	button {
		min-height: 2.75rem;
	}

	p {
		margin: 0.35rem 0 0;
	}
</style>
