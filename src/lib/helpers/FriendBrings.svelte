<script lang="ts">
	// What a friend who comes can bring, and wants to eat: one form, answered once (spec 7.19).
	import { onMount, tick, untrack } from 'svelte';
	import { enhance, type SubmitFunction } from '$app/forms';
	import {
		BRING_DRAFT,
		BRING_LIMITS,
		hasBring,
		iBring,
		itemName,
		thingName,
		THINGS,
		type BringProblem
	} from '#lib/bring.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { Language, MoveBring } from '#lib/supabase/database.types.ts';

	type Problem = BringProblem | 'taken' | 'gone' | 'closed' | 'busy' | 'failed' | 'lost';

	let {
		bring,
		locale,
		fixed = false,
		onsent,
		onrefused
	}: {
		bring: MoveBring;
		locale: Language;
		/** Only to see: the invite is closed. */
		fixed?: boolean;
		/** The page has the server's new answer. */
		onsent?: () => void;
		/** The plan is no longer what the page shows. */
		onrefused?: () => Promise<void>;
	} = $props();

	const options = $derived({ locale });
	const list = $derived(new Intl.ListFormat(locale === 'sv' ? 'sv-SE' : 'en-GB'));
	const mine = $derived(iBring(bring, locale));
	/** What they bring stays there to take back, also when it is asked for no more. */
	const things = $derived(
		THINGS.filter((one) => bring.asks.includes(one) || bring.things.includes(one))
	);
	const asked = $derived(things.length > 0 || bring.items.length > 0 || bring.own !== null);
	const food = $derived(bring.food_question !== null);
	/** On the list, for anyone to take: also what was added after they answered. */
	const left = $derived(bring.items.filter(({ taken }) => !taken).map(itemName));

	let changing = $state(untrack(() => !bring.said));
	const open = $derived(changing && !fixed);
	const title = $derived(
		!asked
			? m.bring_page_title_food({}, options)
			: open
				? m.bring_page_title({}, options)
				: m.bring_title({}, options)
	);
	const chosen = () => ({
		things: [...bring.things],
		items: bring.items.filter((one) => one.mine).map(({ id }) => id),
		own: bring.own ?? '',
		food: bring.food ?? ''
	});
	let draft = $state(untrack(chosen));
	let sending = $state(false);
	let said = $state('');
	let problem = $state<Problem | null>(null);
	/** What somebody else got to first. */
	let late = $state<string[]>([]);
	const messages: Record<Problem, (args: object, options: { locale: Language }) => string> = {
		own: m.bring_error_own,
		food: m.bring_error_food,
		taken: m.bring_page_error_item,
		gone: m.bring_page_error_gone,
		closed: m.bring_page_error_closed,
		busy: m.invite_error_busy,
		failed: m.bring_page_error_failed,
		lost: m.bring_page_error_lost
	};

	const says = (why: Problem) =>
		why === 'taken' && late.length > 0
			? m.bring_page_error_taken({ things: list.format(late) }, options)
			: messages[why]({}, options);

	// What is typed is there again when the phone has put the page away, as to look at a menu.
	let restored = $state(false);
	onMount(() => {
		try {
			const saved = sessionStorage.getItem(BRING_DRAFT + location.pathname);
			if (saved) {
				draft = { ...draft, ...(JSON.parse(saved) as typeof draft) };
				changing = true;
			}
		} catch {
			// No storage, or not ours.
		}
		restored = true;
	});
	$effect(() => {
		const typed = JSON.stringify(draft);
		if (!restored || !open) return;
		try {
			if (typed === JSON.stringify(chosen()))
				sessionStorage.removeItem(BRING_DRAFT + location.pathname);
			else sessionStorage.setItem(BRING_DRAFT + location.pathname, typed);
		} catch {
			// Only a help.
		}
	});
	function forget() {
		try {
			sessionStorage.removeItem(BRING_DRAFT + location.pathname);
		} catch {
			// Only a help.
		}
	}

	async function change() {
		draft = chosen();
		problem = null;
		said = '';
		changing = true;
		await tick();
		document.getElementById('bring-title')?.focus();
	}
	async function stop() {
		forget();
		changing = false;
		problem = null;
		await tick();
		document.getElementById('bring-change')?.focus();
	}
	const send: SubmitFunction = () => {
		sending = true;
		problem = null;
		said = '';
		return async ({ result, update }) => {
			if (result.type === 'success') {
				await update({ reset: false });
				onsent?.();
				changing = false;
				forget();
				said = m.bring_page_saved({}, options);
			} else {
				// The error page would take what was typed.
				problem =
					result.type === 'failure' ? ((result.data?.bringProblem as Problem) ?? 'failed') : 'lost';
				if (!['own', 'food', 'lost'].includes(problem)) await onrefused?.();
				const gone = bring.items.filter(
					({ id, taken, mine }) => taken && !mine && draft.items.includes(id)
				);
				late = gone.map(itemName);
				draft.items = draft.items.filter((id) => !gone.some((one) => one.id === id));
			}
			sending = false;
			await tick();
			const where = !problem
				? 'bring-title'
				: problem === 'own' || problem === 'food'
					? `bring-${problem}`
					: 'bring-error';
			document.getElementById(where)?.focus();
		};
	};
</script>

{#if problem || (fixed ? mine.length > 0 || bring.food : hasBring(bring, locale))}
	<section class="bring" aria-labelledby="bring-title">
		<h2 id="bring-title" tabindex="-1">
			{title}
		</h2>
		<p class:visually-hidden={!said} class="said" role="status">{said}</p>
		{#if open}
			<form method="POST" action="?/bring" novalidate use:enhance={send}>
				{#if asked}
					<fieldset>
						<legend class="visually-hidden">{m.bring_page_title({}, options)}</legend>
						<p>{m.bring_page_lead({}, options)}</p>
						<div class="choices">
							{#each things as thing (thing)}
								<label>
									<input type="checkbox" name="thing" value={thing} bind:group={draft.things} />
									{thingName(thing, locale)}
								</label>
							{/each}
							{#each bring.items as item (item.id)}
								{#if item.mine || !item.taken}
									<label>
										<input type="checkbox" name="item" value={item.id} bind:group={draft.items} />
										{itemName(item)}
									</label>
									{#if item.mine}<input type="hidden" name="had-item" value={item.id} />{/if}
								{/if}
							{/each}
						</div>
						{#each bring.items.filter((one) => one.taken && !one.mine) as item (item.id)}
							<p class="muted">
								{item.who
									? m.bring_page_taken({ item: itemName(item), name: item.who }, options)
									: m.bring_page_taken_by_other({ item: itemName(item) }, options)}
							</p>
						{/each}
					</fieldset>
					{#if bring.items.some((one) => (one.quantity ?? 1) > 1 && (one.mine || !one.taken))}
						<p class="muted small">{m.bring_page_some({}, options)}</p>
					{/if}
					{@render field('own', m.bring_page_own({}, options), m.bring_page_own_hint({}, options))}
				{/if}
				{#if food}
					{@render field('food', bring.food_question!, m.bring_page_food_hint({}, options))}
				{/if}
				{#if problem && problem !== 'own' && problem !== 'food'}
					<p class="error" id="bring-error" role="alert" tabindex="-1">
						{says(problem)}
					</p>
				{/if}
				<div class="ways">
					<button type="submit" disabled={sending} aria-busy={sending}>
						{sending ? m.invite_page_sending({}, options) : m.bring_page_save({}, options)}
					</button>
					{#if bring.said}
						<button type="button" class="link" disabled={sending} onclick={stop}>
							{m.nav_cancel({}, options)}
						</button>
					{/if}
				</div>
			</form>
		{:else}
			{#if mine.length > 0}
				<p>{m.bring_page_mine({ things: list.format(mine) }, options)}</p>
			{:else if asked && !fixed}
				<p>{m.bring_page_nothing({}, options)}</p>
			{/if}
			{#if food && bring.food === null}
				{#if !fixed}<p>
						{m.bring_page_food_missing({ question: bring.food_question! }, options)}
					</p>{/if}
			{:else if food}
				<p>
					{bring.food_question}
					{bring.food
						? m.bring_page_food_said({ food: bring.food }, options)
						: m.bring_page_food_none({}, options)}
				</p>
			{:else if bring.food}
				<p>{m.bring_page_food({ food: bring.food }, options)}</p>
			{/if}
			{#if left.length > 0 && !fixed}
				<p>{m.bring_page_left({ things: list.format(left) }, options)}</p>
			{/if}
			{#if problem}
				<p class="error" id="bring-error" role="alert" tabindex="-1">
					{says(problem)}
				</p>
			{/if}
			{#if !fixed}
				<button type="button" class="link" id="bring-change" onclick={change}>
					{food ? m.bring_page_change_food({}, options) : m.bring_page_change({}, options)}
				</button>
			{/if}
		{/if}
	</section>
{/if}

{#snippet field(name: BringProblem, label: string, hint: string)}
	<div class="field">
		<label for="bring-{name}">{label}</label>
		<input
			id="bring-{name}"
			{name}
			autocomplete="off"
			maxlength={BRING_LIMITS[name]}
			bind:value={draft[name]}
			oninput={() => {
				if (problem === name) problem = null;
			}}
			aria-invalid={problem === name ? true : undefined}
			aria-describedby="bring-{name}-hint{problem === name ? ` bring-${name}-error` : ''}"
		/>
		<p class="muted small" id="bring-{name}-hint">{hint}</p>
		{#if problem === name}
			<p class="field-error" id="bring-{name}-error" role="alert">{messages[name]({}, options)}</p>
		{/if}
	</div>
{/snippet}

<style>
	.bring,
	form {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		justify-items: start;
		gap: 0.5rem;
		width: 100%;
		container-type: inline-size;
		overflow-wrap: anywhere;
		hyphens: auto;
	}

	form {
		gap: 1rem;
		margin: 0;
	}

	.bring > *,
	p {
		margin: 0;
	}

	h2 {
		font-size: 1.15rem;
	}

	h2:focus,
	.error:focus {
		outline: none;
	}

	.said {
		font-weight: 700;
	}

	fieldset {
		width: 100%;
		min-width: 0;
		margin: 0;
		padding: 0;
		border: none;
	}

	.choices {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(min(100%, 8.5rem), 1fr));
		gap: 0 1.25rem;
		width: 100%;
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

	/* Large text on a small phone: the words need the box's column too. */
	@container (max-width: 7rem) {
		.choices label {
			flex-direction: column;
			align-items: flex-start;
		}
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
