<script lang="ts">
	// What is heavy to carry, which friends see before they answer (spec 7.19).
	import { tick } from 'svelte';
	import { enhance } from '$app/forms';
	import { beforeNavigate } from '$app/navigation';
	import { INVITE_LIMITS } from '#lib/invite.ts';
	import { kept } from '#lib/optimistic/optimistic.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { InviteForm } from '#lib/server/invite-actions.ts';

	type Heavy = { id: string; name: string; furniture_id: string | null };

	let {
		heavy,
		furniture,
		form,
		onsaid
	}: {
		heavy: readonly Heavy[];
		/** The household's own that comes along. */
		furniture: readonly { id: string; name: string }[];
		form: InviteForm | null;
		onsaid: (text: string) => void;
	} = $props();

	/** What was wrong is being corrected, or the form has been opened anew. */
	let fixed = $state(false);
	const wrong = $derived(form?.about === 'heavy' && !fixed ? (form.heavyProblem ?? null) : null);
	let changing = $state(false);
	let sending = $state(false);
	/** What this form started from: only what was changed on it is saved. */
	let had = $state.raw<readonly Heavy[]>([]);
	let ticked = $state<string[]>([]);
	let written = $state('');
	const choices = $derived([
		...furniture.map(({ id, name }) => ({ value: `f:${id}`, name })),
		...had.filter((one) => !one.furniture_id).map(({ id, name }) => ({ value: `w:${id}`, name }))
	]);
	const valueOf = ({ id, furniture_id }: Heavy) => (furniture_id ? `f:${furniture_id}` : `w:${id}`);
	const dirty = $derived(
		changing &&
			(written.trim() !== '' || [...ticked].sort().join() !== had.map(valueOf).sort().join())
	);
	beforeNavigate((navigation) => {
		if (!dirty) return;
		// Closing the tab or a full page load: the browser asks on its own.
		if (navigation.willUnload || !confirm(m.settings_leave_confirm())) navigation.cancel();
	});

	async function change() {
		had = heavy;
		ticked = heavy.map(valueOf);
		written = '';
		fixed = true;
		changing = true;
		await tick();
		document.getElementById(choices.length > 0 ? 'heavy-things' : 'heavy-written')?.focus();
	}
	async function stop() {
		changing = false;
		await tick();
		document.getElementById('heavy-change')?.focus();
	}
</script>

<div class="heavy">
	<h3>{m.invite_heavy_title()}</h3>
	{#if changing}
		<form
			method="POST"
			action="?/heavy"
			use:enhance={(input) => {
				sending = true;
				fixed = false;
				return kept({
					reset: false,
					navigate: false,
					settled: () => (sending = false),
					after: (type) => {
						if (type === 'success') {
							onsaid(m.invite_heavy_saved());
							void stop();
							return;
						}
						void tick().then(() => document.getElementById('heavy-written')?.focus());
					}
				})(input);
			}}
		>
			{#each had as one (one.id)}<input type="hidden" name="had" value={valueOf(one)} />{/each}
			{#if choices.length > 0}
				<fieldset id="heavy-things" tabindex="-1">
					<legend class="visually-hidden">{m.invite_heavy_pick()}</legend>
					<div class="choices">
						{#each choices as { value, name } (value)}
							<label>
								<input type="checkbox" name="thing" {value} bind:group={ticked} />
								{name}
							</label>
						{/each}
					</div>
				</fieldset>
			{/if}
			<div class="field">
				<label for="heavy-written">
					{choices.length > 0 ? m.invite_heavy_other() : m.invite_heavy_own()}
				</label>
				<input
					id="heavy-written"
					name="written"
					autocomplete="off"
					bind:value={written}
					oninput={() => (fixed = true)}
					aria-invalid={wrong ? true : undefined}
					aria-describedby="heavy-hint{wrong ? ' heavy-error' : ''}"
				/>
				<p class="muted small" id="heavy-hint">{m.invite_heavy_hint()}</p>
				{#if wrong}
					<p class="field-error" id="heavy-error" role="alert">
						{wrong === 'many'
							? m.invite_heavy_many({ count: INVITE_LIMITS.heavy })
							: m.invite_heavy_wrong()}
					</p>
				{/if}
			</div>
			{#if form?.about === 'heavy' && form.inviteFailed}
				<p class="error" role="alert">{m.error_generic()}</p>
			{/if}
			<div class="ways">
				<button type="submit" disabled={sending} aria-busy={sending}>{m.invite_part_save()}</button>
				<button type="button" class="secondary" onclick={stop}>{m.nav_cancel()}</button>
			</div>
		</form>
	{:else}
		<p>
			{heavy.length > 0 ? heavy.map(({ name }) => name).join(' · ') : m.invite_heavy_none()}
		</p>
		<button type="button" class="link" id="heavy-change" onclick={change}>
			{heavy.length > 0 ? m.invite_heavy_change() : m.invite_heavy_choose()}
		</button>
	{/if}
</div>

<style>
	.heavy,
	form {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		justify-items: start;
		gap: 0.25rem;
		width: 100%;
	}

	.heavy {
		padding-top: 0.75rem;
		border-top: 1px solid var(--color-border);
	}

	form {
		gap: 0.75rem;
	}

	.field {
		width: 100%;
	}

	h3,
	p {
		margin: 0;
	}

	/* Not one more part of the move. */
	h3 {
		margin-bottom: 0.25rem;
		font-size: 1.15rem;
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
		width: 1.35rem;
		height: 1.35rem;
		margin: 0;
	}

	#heavy-written,
	button {
		min-height: 2.75rem;
	}

	.ways {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem 1rem;
	}
</style>
