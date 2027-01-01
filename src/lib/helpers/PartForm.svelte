<script lang="ts">
	// What friends are asked to help with: one part of the move, new or changed (spec 7.19).
	import { tick, untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import { INVITE_LIMITS, looksLikeCode, partName, type PartErrors } from '#lib/invite.ts';
	import { kept } from '#lib/optimistic/optimistic.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import type { InviteForm } from '#lib/server/invite-actions.ts';
	import type {
		MovePartFields,
		MovePartKind,
		MovePartPlace
	} from '#lib/supabase/database.types.ts';

	let {
		part,
		kind,
		day,
		place = null,
		addressRule,
		answered = [],
		dirty = $bindable(false),
		form,
		onsaved,
		oncancel
	}: {
		/** The part to change; none for a new one of `kind`. */
		part?: MovePartFields & MovePartPlace & { id: string };
		kind: MovePartKind;
		/** Suggested for a new one. */
		day: string;
		/** Where a new one is likely to be. */
		place?: (Pick<MovePartFields, 'town' | 'floor' | 'lift'> & MovePartPlace) | null;
		/** When friends see the address, as the household has chosen. */
		addressRule: (part: { id?: string; kind: MovePartKind; day: string }) => string;
		/** The names of those who come to it already. */
		answered?: readonly string[];
		/** Something is typed that is not saved. */
		dirty?: boolean;
		form: InviteForm | null;
		onsaved: (name: string) => void;
		oncancel: () => void;
	} = $props();

	const key = $derived(part?.id ?? 'new');
	const mine = $derived(form?.about === (part?.id ?? 'new-part') ? form : null);
	const errors = $derived<PartErrors>(mine?.partErrors ?? {});
	// Read once: what is typed stays while the page is read again.
	const from = untrack(() => part ?? place);
	let draft = $state(
		untrack(() => ({
			name: part?.name ?? '',
			day: part?.day ?? day,
			starts_at: part?.starts_at?.slice(0, 5) ?? '',
			ends_at: part?.ends_at?.slice(0, 5) ?? '',
			town: from?.town ?? '',
			street: from?.street ?? '',
			parking: from?.parking ?? '',
			floor: from?.floor?.toString() ?? '',
			lift: from?.lift === true ? 'yes' : from?.lift === false ? 'no' : '',
			needed: part?.needed?.toString() ?? ''
		}))
	);
	const before = untrack(() => JSON.stringify(draft));
	$effect(() => {
		dirty = JSON.stringify(draft) !== before;
		return () => (dirty = false);
	});
	let sending = $state(false);
	const list = $derived(new Intl.ListFormat(getLocale() === 'sv' ? 'sv-SE' : 'en-GB'));
	const shownName = $derived(partName({ kind, name: draft.name.trim() || null }, getLocale()));
	const said = {
		name: () => m.invite_part_error_name(),
		day: () => m.invite_part_error_day(),
		starts_at: () => m.invite_part_error_start(),
		ends_at: () => m.invite_part_error_end(),
		needed: () => m.invite_part_error_needed(),
		floor: () => m.invite_part_error_floor(),
		street: () => m.invite_part_error_street(),
		parking: () => m.invite_part_error_parking()
	};
	type Field = keyof typeof said;
	const describe = (field: Field, hint = '') =>
		[hint, errors[field] && `part-${key}-${field}-error`].filter(Boolean).join(' ') || undefined;
</script>

{#snippet wrong(field: Field)}
	{#if errors[field]}
		<p class="field-error" id="part-{key}-{field}-error">{said[field]()}</p>
	{/if}
{/snippet}

{#snippet named()}
	<div class="field">
		<label for="part-{key}-name">
			{kind === 'other' ? m.invite_part_name() : m.invite_part_name_own()}
		</label>
		<input
			id="part-{key}-name"
			name="name"
			maxlength={INVITE_LIMITS.partName}
			autocomplete="off"
			placeholder={kind === 'other' ? undefined : partName({ kind, name: null }, getLocale())}
			bind:value={draft.name}
			aria-invalid={errors.name ? true : undefined}
			aria-describedby={describe('name')}
		/>
		{@render wrong('name')}
	</div>
{/snippet}

<form
	class="part-form"
	method="POST"
	action="?/part"
	novalidate
	aria-label={shownName}
	use:enhance={(input) => {
		sending = true;
		return kept({
			reset: false,
			navigate: false,
			settled: () => (sending = false),
			after: (type) => {
				if (type === 'success') return onsaved(shownName);
				void tick().then(() =>
					document.querySelector<HTMLElement>('.part-form [aria-invalid="true"]')?.focus()
				);
			}
		})(input);
	}}
>
	{#if part}<input type="hidden" name="id" value={part.id} />{/if}
	<input type="hidden" name="kind" value={kind} />
	{#if kind === 'other'}{@render named()}{/if}
	{#if answered.length > 0}
		<p class="small">{m.invite_part_moved({ names: list.format(answered) })}</p>
	{/if}
	<div class="field">
		<label for="part-{key}-day">{m.invite_part_day()}</label>
		<input
			id="part-{key}-day"
			name="day"
			type="date"
			bind:value={draft.day}
			aria-invalid={errors.day ? true : undefined}
			aria-describedby={describe('day')}
		/>
		{@render wrong('day')}
	</div>
	<div class="two">
		<div class="field">
			<label for="part-{key}-from">{m.invite_part_from()}</label>
			<input
				id="part-{key}-from"
				name="starts_at"
				type="time"
				bind:value={draft.starts_at}
				aria-invalid={errors.starts_at ? true : undefined}
				aria-describedby={describe('starts_at')}
			/>
			{@render wrong('starts_at')}
		</div>
		<div class="field">
			<label for="part-{key}-to">{m.invite_part_to()}</label>
			<input
				id="part-{key}-to"
				name="ends_at"
				type="time"
				bind:value={draft.ends_at}
				aria-invalid={errors.ends_at ? true : undefined}
				aria-describedby={describe('ends_at')}
			/>
			{@render wrong('ends_at')}
		</div>
	</div>
	{#if kind === 'trip'}
		<p class="muted small">{m.invite_part_trip_hint()}</p>
	{:else}
		<div class="field">
			<label for="part-{key}-town">{m.invite_part_town()}</label>
			<input
				id="part-{key}-town"
				name="town"
				maxlength="60"
				autocomplete="off"
				bind:value={draft.town}
			/>
		</div>
		<div class="field">
			<label for="part-{key}-street">{m.invite_part_street()}</label>
			<input
				id="part-{key}-street"
				name="street"
				maxlength={INVITE_LIMITS.street}
				autocomplete="off"
				bind:value={draft.street}
				aria-invalid={errors.street ? true : undefined}
				aria-describedby={describe('street', `part-${key}-street-hint`)}
			/>
			<p class="muted small" id="part-{key}-street-hint">
				{addressRule({ id: part?.id, kind, day: draft.day })}
			</p>
			{@render wrong('street')}
		</div>
		<div class="field">
			<label for="part-{key}-parking">{m.invite_part_parking()}</label>
			<input
				id="part-{key}-parking"
				name="parking"
				maxlength={INVITE_LIMITS.parking}
				autocomplete="off"
				bind:value={draft.parking}
				aria-invalid={errors.parking ? true : undefined}
				aria-describedby={describe('parking', `part-${key}-parking-hint`)}
			/>
			<p class="muted small" id="part-{key}-parking-hint">{m.invite_part_parking_hint()}</p>
			{@render wrong('parking')}
			<p class="code" role="status">
				{#if looksLikeCode(draft.parking)}{m.invite_code_warning()}{/if}
			</p>
		</div>
		<div class="two">
			<div class="field">
				<label for="part-{key}-floor">{m.invite_part_floor()}</label>
				<!-- Not inputmode numeric: an iPhone's has no minus for a basement. -->
				<input
					id="part-{key}-floor"
					name="floor"
					maxlength="3"
					autocomplete="off"
					bind:value={draft.floor}
					aria-invalid={errors.floor ? true : undefined}
					aria-describedby={describe('floor')}
				/>
				{@render wrong('floor')}
			</div>
			<div class="field">
				<label for="part-{key}-lift">{m.invite_part_lift()}</label>
				<select id="part-{key}-lift" name="lift" bind:value={draft.lift}>
					<option value="">{m.invite_part_lift_unknown()}</option>
					<option value="yes">{m.invite_part_lift_yes()}</option>
					<option value="no">{m.invite_part_lift_no()}</option>
				</select>
			</div>
		</div>
	{/if}
	<div class="field">
		<label for="part-{key}-needed">{m.invite_part_needed()}</label>
		<input
			id="part-{key}-needed"
			name="needed"
			inputmode="numeric"
			maxlength="2"
			autocomplete="off"
			bind:value={draft.needed}
			aria-invalid={errors.needed ? true : undefined}
			aria-describedby={describe('needed')}
		/>
		{@render wrong('needed')}
	</div>
	{#if kind !== 'other'}{@render named()}{/if}
	{#if mine?.tooMany || mine?.inviteFailed}
		<p class="error" role="alert">
			{mine.tooMany ? m.invite_part_error_many() : m.error_generic()}
		</p>
	{/if}
	<div class="ways">
		<button type="submit" disabled={sending} aria-busy={sending}>{m.invite_part_save()}</button>
		<button type="button" class="secondary" onclick={oncancel}>{m.nav_cancel()}</button>
	</div>
</form>

<style>
	.part-form {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 0.75rem;
	}

	.part-form p {
		margin: 0;
	}

	.two {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 8.5rem), 1fr));
		align-items: end;
		gap: 0.75rem;
	}

	.two:has(:global(.field-error)) {
		align-items: start;
	}

	input,
	select {
		min-height: 2.75rem;
	}

	.code {
		font-weight: 700;
	}

	.ways {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem 1rem;
	}
</style>
