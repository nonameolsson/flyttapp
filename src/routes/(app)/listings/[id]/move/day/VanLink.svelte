<script lang="ts">
	// Where the van is: the driver's own link from Google Maps, for the friends (issue #456).
	import { tick, untrack } from 'svelte';
	import { enhance, type SubmitFunction } from '$app/forms';
	import { kept } from '#lib/optimistic/optimistic.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';

	let {
		van,
		seen,
		form,
		onsaid
	}: {
		van: string | null;
		/** Whether friends see the link today, and if not why. */
		seen: 'shown' | 'hidden' | 'nobody' | 'no_street';
		form: { about?: string; vanProblem?: 'link' | 'over' | 'failed'; text?: string } | null;
		onsaid: (text: string) => void;
	} = $props();

	const problem = $derived(form?.about === 'van' ? form.vanProblem : undefined);
	let sending = $state(false);
	/** Most homes have no need of it, so the field comes when it is asked for. */
	let adding = $state(untrack(() => form?.about === 'van' && !van));
	let text = $state(untrack(() => (form?.about === 'van' ? (form.text ?? '') : '')));
	const says = {
		shown: () => m.day_van_shown(),
		hidden: () => m.day_van_hidden(),
		nobody: () => m.day_van_nobody(),
		no_street: () => m.day_van_no_street()
	};
	const wrong = {
		link: () => m.day_van_error_link(),
		over: () => m.day_van_error_over(),
		failed: () => m.error_generic()
	};
	const submit =
		(done: () => string): SubmitFunction =>
		(input) => {
			sending = true;
			const pressed = input.submitter;
			return kept({
				reset: false,
				navigate: false,
				settled: () => {
					sending = false;
					// The button was off while it was sent, which takes the keyboard's place away.
					void tick().then(() => {
						if (document.activeElement === document.body) pressed?.focus();
					});
				},
				after: (type) => {
					if (type === 'success') {
						onsaid(done());
						text = '';
						adding = false;
					}
					void tick().then(() =>
						(
							(type !== 'success' && document.getElementById('van-link')) ||
							document.getElementById('van-title')
						)?.focus()
					);
				}
			})(input);
		};
</script>

<section class="card" aria-labelledby="van-title">
	<h2 id="van-title" tabindex="-1">{m.day_van_title()}</h2>
	{#if van}
		<p>{says[seen]()}</p>
		<div class="ways">
			<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- Google Maps -->
			<a class="button secondary" href={van} target="_blank" rel="external noreferrer">
				{m.day_van_open()}
			</a>
			<form method="POST" action="?/van" use:enhance={submit(m.day_van_removed)}>
				<button type="submit" class="link" name="remove" value="yes" disabled={sending}>
					{m.day_van_remove()}
				</button>
			</form>
		</div>
		{#if problem}<p class="error" role="alert">{wrong[problem]()}</p>{/if}
	{:else if !adding}
		<p>{m.day_van_offer()}</p>
		<button
			type="button"
			class="link"
			onclick={async () => {
				adding = true;
				await tick();
				document.getElementById('van-link')?.focus();
			}}
		>
			{m.day_van_add()}
		</button>
	{:else}
		<p id="van-how">{m.day_van_how()}</p>
		<form method="POST" action="?/van" novalidate use:enhance={submit(m.day_van_saved)}>
			<label for="van-link">{m.day_van_field()}</label>
			<input
				id="van-link"
				name="van"
				inputmode="url"
				autocomplete="off"
				autocapitalize="none"
				spellcheck="false"
				bind:value={text}
				aria-invalid={problem === 'link' ? true : undefined}
				aria-describedby="van-who{problem ? ' van-error' : ''}"
			/>
			{#if problem}
				<p class="field-error" id="van-error" role="alert">{wrong[problem]()}</p>
			{/if}
			<button type="submit" class="secondary" disabled={sending}>{m.day_van_save()}</button>
		</form>
		<p class="small muted" id="van-who">{m.day_van_who()}</p>
	{/if}
</section>

<style>
	section {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 0.6rem;
	}

	section > *,
	form > p {
		margin: 0;
	}

	h2:focus {
		outline: none;
	}

	.ways {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.35rem 1rem;
	}

	.ways form {
		margin: 0;
	}

	.link {
		min-height: 2.75rem;
		justify-self: start;
	}

	section > form {
		display: grid;
		gap: 0.5rem;
		justify-items: start;
	}

	input {
		width: 100%;
	}
</style>
