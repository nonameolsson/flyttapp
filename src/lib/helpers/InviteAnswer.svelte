<script lang="ts">
	// The invite to help with a move, as a friend sees and answers it (spec 7.19).
	import { onMount, tick, untrack } from 'svelte';
	import { enhance, type SubmitFunction } from '$app/forms';
	import { resolve } from '$app/paths';
	import {
		comesLater,
		INVITE_LIMITS,
		looksLikeCode,
		newDay,
		noAddress,
		partName,
		partStands,
		partStay,
		partWhen,
		partWhere,
		stairs,
		stayProblem,
		staySays,
		thanks,
		whoComes,
		wrongEnd,
		type AnsweredPart,
		type AnswerError,
		type AnswerValues,
		type InvitePart
	} from '#lib/invite.ts';
	import { BRING_DRAFT, iBring } from '#lib/bring.ts';
	import FriendBrings from '#lib/helpers/FriendBrings.svelte';
	import FriendJobs from '#lib/helpers/FriendJobs.svelte';
	import AddToCalendar from '#lib/helpers/AddToCalendar.svelte';
	import { forCalendar } from '#lib/invite-calendar.ts';
	import { focusStay } from '#lib/helpers/focus-stay.ts';
	import StayFields from '#lib/helpers/StayFields.svelte';
	import { weatherOf } from '#lib/forecast.ts';
	import WeatherLine from '#lib/helpers/WeatherLine.svelte';
	import WeatherSource from '#lib/helpers/WeatherSource.svelte';
	import PartAddresses from '#lib/helpers/PartAddresses.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import type { Language, MoveAnswer, MoveStay } from '#lib/supabase/database.types.ts';

	export type Problem = AnswerError | 'changed' | 'closed' | 'full' | 'busy' | 'failed';

	let {
		parts,
		heavy = [],
		names: named = false,
		keepDays,
		locale,
		today,
		mine = null,
		own = false,
		closed = false,
		headed = false,
		changing = $bindable(false),
		problem = null,
		values = null,
		onsent,
		onrefused
	}: {
		/** What is asked for; none once the invite is closed. */
		parts: readonly InvitePart[];
		/** What is heavy to carry. */
		heavy?: readonly string[];
		/** Those who come are named to everyone with the link, if they agree. */
		names?: boolean;
		/** How long a new answer is kept after the last part. */
		keepDays: number;
		/** The page's own, which need not be the app's. */
		locale: Language;
		today: string;
		/** What this browser has answered. */
		mine?: MoveAnswer | null;
		/** The household's own look at it: nothing can be sent. */
		own?: boolean;
		/** Only what this friend said yes to is left to see. */
		closed?: boolean;
		/** The page's own heading says it already. */
		headed?: boolean;
		/** The form is away once it is answered, until the friend wants to change it. */
		changing?: boolean;
		problem?: Problem | null;
		/** What was typed when the answer was refused. */
		values?: AnswerValues | null;
		/** The page has the server's new answer. */
		onsent?: () => void;
		/** The plan is no longer what the page shows. */
		onrefused?: () => Promise<void>;
	} = $props();

	const options = $derived({ locale });
	const list = $derived(new Intl.ListFormat(locale === 'sv' ? 'sv-SE' : 'en-GB'));
	const ahead = $derived(parts.filter(({ day }) => day >= today));
	const been = $derived(parts.filter(({ day }) => day < today));
	/** What this friend comes to, from today. */
	const going = $derived(mine?.parts.filter(({ day }) => day >= today) ?? []);
	const moved = $derived(going.some(({ was }) => was !== null));
	/** Theirs to answer again, first on the page; once the invite is closed nobody can. */
	const again = $derived(closed ? [] : going.filter(newDay));
	const settled = $derived(going.filter((part) => !again.includes(part)));
	const brings = $derived(mine?.bring ? iBring(mine.bring, locale) : []);
	const calendar = $derived(own ? [] : forCalendar(going, today));

	const asking = $derived(!closed && (!mine || changing));
	function staysOf(all: readonly AnsweredPart[]): Record<string, MoveStay> {
		return Object.fromEntries(all.flatMap(({ id, stay }) => (stay ? [[id, stay]] : [])));
	}
	/** The part has been moved away from the time they could. */
	const late = $derived(going.filter((part) => part.stay && stayProblem(part, part.stay)));
	/** A time can be asked for when the part's own is there to see, or there is none. */
	const timed = (part: InvitePart) => part.times_from === null && !part.time_unsaid;
	const steps = $derived(stairs(ahead, locale));
	const first = untrack(
		() =>
			values ??
			(mine ? { ...mine, parts: mine.parts.map(({ id }) => id), stays: staysOf(mine.parts) } : null)
	);
	let name = $state(first?.name ?? '');
	let note = $state(first?.note ?? '');
	let ticked = $state<string[]>([...(first?.parts ?? [])]);
	let stays = $state<Record<string, MoveStay>>({ ...first?.stays });
	/** What was ticked is called this, also when the household has taken it away. */
	let names = $state<Record<string, string>>(
		untrack(() =>
			Object.fromEntries([...parts, ...(mine?.parts ?? [])].map((p) => [p.id, partName(p, locale)]))
		)
	);
	const picked = $derived(ticked.filter((id) => ahead.some((part) => part.id === id)));
	const gone = $derived(
		ticked
			.filter((id) => !parts.some((part) => part.id === id))
			.flatMap((id) => (names[id] ? [`”${names[id]}”`] : []))
	);

	// What is typed is there again when the phone has put the page away.
	type Draft = {
		name: string;
		note: string;
		ticked: string[];
		stays?: Record<string, MoveStay>;
		names: Record<string, string>;
	};
	const KEY = 'helper-answer:';
	let restored = $state(false);
	onMount(() => {
		if (own) return;
		try {
			const kept = sessionStorage.getItem(KEY + location.pathname);
			if (kept && !values) {
				const draft = JSON.parse(kept) as Draft;
				({ name, note, ticked } = draft);
				stays = draft.stays ?? {};
				names = { ...draft.names, ...names };
				changing = true;
			}
		} catch {
			// No storage, or not ours.
		}
		restored = true;
	});
	$effect(() => {
		const draft: Draft = {
			name,
			note,
			ticked: [...ticked],
			stays: $state.snapshot(stays),
			names: { ...names }
		};
		if (!restored || !asking) return;
		try {
			const typed = name || note || ticked.length > 0;
			if (typed) sessionStorage.setItem(KEY + location.pathname, JSON.stringify(draft));
			else sessionStorage.removeItem(KEY + location.pathname);
		} catch {
			// Only a help.
		}
	});
	function forget(key = KEY) {
		try {
			sessionStorage.removeItem(key + location.pathname);
		} catch {
			// Only a help.
		}
	}

	let sending = $state<'yes' | 'no' | 'name' | null>(null);
	let lost = $state(false);
	/** What is wrong is taken away when that field is changed. */
	let fixed = $state(false);
	/** Seen before it is sent, all at once. */
	let missing = $state({ parts: false, name: false, stay: false });
	const refused = $derived(fixed || lost ? null : problem);
	const wrong = $derived({
		parts: missing.parts || refused === 'parts',
		name: missing.name || refused === 'name',
		note: refused === 'note'
	});
	const wrongStay = (part: InvitePart) =>
		(missing.stay || refused === 'stay') && stays[part.id] && timed(part)
			? stayProblem(part, stays[part.id])
			: null;
	/** What is no fault of a field. */
	const stopped = $derived(
		refused && !['parts', 'name', 'note'].includes(refused) ? refused : null
	);
	const messages: Record<Problem, (args: object, options: { locale: Language }) => string> = {
		name: m.invite_error_name,
		note: m.invite_error_note,
		stay: m.invite_error_stay,
		parts: m.invite_error_parts,
		changed: m.invite_error_changed,
		closed: m.invite_error_closed,
		full: m.invite_error_full,
		busy: m.invite_error_busy,
		failed: m.invite_error_failed
	};
	const focus = (id: string) => document.getElementById(id)?.focus();

	/** `without`: what they can't come to after all. */
	async function change(without: readonly string[] = []) {
		name = mine?.name ?? name;
		note = mine?.note ?? '';
		// What was ticked before a no is still there to say yes to.
		if (!mine?.declined) {
			ticked = going.map(({ id }) => id).filter((id) => !without.includes(id));
			stays = staysOf(going);
		}
		changing = true;
		fixed = true;
		missing = { parts: false, name: false, stay: false };
		await tick();
		focus('answer-parts');
	}
	async function back() {
		changing = false;
		lost = false;
		forget();
		await tick();
		focus('answered');
	}

	const send: SubmitFunction = ({ formData }) => {
		const no = formData.get('answer') === 'no';
		sending = no ? 'no' : 'yes';
		lost = false;
		return async ({ result, update }) => {
			// The error page would take what was typed.
			if (result.type === 'error') {
				lost = true;
				changing = true;
			} else {
				await update({ reset: false });
				fixed = false;
				if (result.type === 'success') {
					onsent?.();
					changing = false;
					forget();
					if (no) forget(BRING_DRAFT);
				} else {
					changing = true;
					if (problem === 'changed' || problem === 'closed') await onrefused?.();
				}
			}
			sending = null;
			await tick();
			// On the day their part leads the page, above the fold that this is in.
			if (result.type === 'success')
				focus(document.getElementById('day-top') ? 'day-top' : 'answered');
			else if (!lost && wrong.name) focus('answer-name');
			else if (!lost && wrong.note) focus('answer-note');
			else if (!lost && wrong.parts) focus('answer-parts');
			else focus(gone.length > 0 && !lost ? 'answer-parts' : 'answer-error');
		};
	};
	let nameLost = $state(false);
	/** To be named to the others, or not any more: theirs to say, apart from the answer. */
	const nameMe: SubmitFunction = () => {
		sending = 'name';
		nameLost = false;
		return async ({ result, update }) => {
			if (result.type === 'success') {
				await update({ reset: false });
				onsent?.();
			} else {
				nameLost = true;
				if (result.type === 'failure') await onrefused?.();
			}
			sending = null;
			await tick();
			focus('name-me');
		};
	};
	/** Everything that is missing is said at once, before anything is sent. */
	const checked: SubmitFunction = (input) => {
		const yes = input.formData.get('answer') === 'yes';
		const off = yes
			? ahead.find(
					(part) =>
						picked.includes(part.id) &&
						timed(part) &&
						stays[part.id] &&
						stayProblem(part, stays[part.id])
				)
			: undefined;
		missing = { parts: yes && picked.length === 0, name: !name.trim(), stay: off !== undefined };
		if (missing.parts || missing.name || off) {
			input.cancel();
			void tick().then(() =>
				!missing.parts && off
					? focusStay(off.id, wrongEnd(off, stays[off.id]))
					: focus(missing.parts ? 'answer-parts' : 'answer-name')
			);
			return;
		}
		return send(input);
	};
</script>

{#snippet about(part: InvitePart | AnsweredPart)}
	<span class="name">{partName(part, locale)}</span>
	<span>{partWhen(part, today, locale)}</span>
	{#if partWhere(part, locale)}<span>{partWhere(part, locale)}</span>{/if}
	{#if weatherOf(part)}<span>
			<WeatherLine {part} {locale} beside={part.kind === 'trip' ? null : part.town} />
		</span>{/if}
{/snippet}

{#snippet held(id: string)}
	{@const jobs = mine?.parts.find((part) => part.id === id)?.jobs?.filter((job) => job.mine) ?? []}
	{#if jobs.length > 0}
		<span class="held">
			{m.invite_page_jobs_held({ jobs: list.format(jobs.map(({ name }) => name)) }, options)}
		</span>
	{/if}
{/snippet}

{#snippet comingTo(some: readonly AnsweredPart[])}
	<ul class="parts">
		{#each some as part (part.id)}
			<li class="part">
				{@render about(part)}
				{#if part.stay && late.includes(part)}
					<strong>
						{m.invite_stay_gone({ stay: staySays(part.stay, locale) }, options)}
					</strong>
				{:else if partStay(part, part.stay)}
					<span>
						{m.invite_stay_page({ stay: staySays(partStay(part, part.stay)!, locale) }, options)}
					</span>
				{/if}
				<PartAddresses addresses={part.addresses} {locale} />
				{#if part.was}
					<strong>
						{m.invite_page_was({ when: partWhen(part.was, today, locale) }, options)}
					</strong>
				{/if}
				{#if again.includes(part)}{@render held(part.id)}{/if}
			</li>
		{/each}
	</ul>
{/snippet}

{#snippet ask()}
	{#if mine && moved && late.length === 0 && !closed}
		<form class="still" method="POST" action="?/answer" use:enhance={send}>
			<p>
				<strong>
					{again.length > 1
						? m.invite_page_still_days({}, options)
						: again.length === 1
							? m.invite_page_still_day({}, options)
							: m.invite_page_still({}, options)}
				</strong>
			</p>
			{#if settled.length === 0 && brings.length > 0}
				<p>{m.bring_page_held({ things: list.format(brings) }, options)}</p>
			{/if}
			<input type="hidden" name="name" value={mine.name} />
			<input type="hidden" name="note" value={mine.note ?? ''} />
			{#each going as { id, stay } (id)}
				<input type="hidden" name="part" value={id} />
				{#if stay}
					<input type="hidden" name="from-{id}" value={stay.from ?? ''} />
					<input type="hidden" name="until-{id}" value={stay.until ?? ''} />
				{/if}
			{/each}
			{#if mine.named}<input type="hidden" name="named" value="yes" />{/if}
			<button type="submit" name="answer" value="yes" disabled={sending !== null}>
				{sending ? m.invite_page_sending({}, options) : m.invite_page_still_yes({}, options)}
			</button>
			{#if again.length > 0}
				<button
					type="button"
					class="secondary"
					disabled={sending !== null}
					onclick={() => change(again.map(({ id }) => id))}
				>
					{m.invite_page_still_no({}, options)}
				</button>
			{/if}
		</form>
	{/if}
{/snippet}

{#if !asking && mine}
	<section class="card answered" aria-labelledby="answered">
		{#if !headed}
			<h2 id="answered" tabindex="-1">{thanks(mine, options, today)}</h2>
		{/if}
		{#if going.length > 0}
			{#if again.length > 0}
				{@render comingTo(again)}
				{@render ask()}
			{/if}
			{#if settled.length > 0}
				<p>{m.invite_page_coming_to({}, options)}</p>
				{@render comingTo(settled)}
			{/if}
			<WeatherSource parts={going} {locale} />
			{#each comesLater(going, locale) as line (line)}<p>{line}</p>{/each}
			{#if noAddress(going)}<p>{m.invite_page_address({}, options)}</p>{/if}
			<FriendJobs parts={own ? [] : settled} {locale} fixed={closed} {onsent} {onrefused} />
			{#if mine.bring && settled.length > 0 && !own}
				<FriendBrings bring={mine.bring} {locale} fixed={closed} {onsent} {onrefused} />
			{/if}
			{#if heavy.length > 0 && going.some(({ kind }) => kind === 'out' || kind === 'in')}
				<p>{m.invite_first_heavy({ things: heavy.join(' · ') }, options)}</p>
			{/if}
			{#if again.length === 0}{@render ask()}{/if}
			{#if calendar.length > 0}<AddToCalendar parts={calendar} waiting={again} {locale} />{/if}
		{:else if ahead.length > 0}
			<p>
				{mine.declined
					? m.invite_page_thanks_no_body({}, options)
					: m.invite_page_nothing_left({}, options)}
			</p>
		{/if}
		{#if mine.note}<p class="note">”{mine.note}”</p>{/if}
		{#if named && !closed && !own && going.length > 0}
			<form class="still" method="POST" action="?/named" use:enhance={nameMe}>
				<p>
					{mine.named ? m.invite_page_named({}, options) : m.invite_page_not_named({}, options)}
				</p>
				<button
					type="submit"
					class="secondary"
					id="name-me"
					name="named"
					value={mine.named ? 'no' : 'yes'}
					disabled={sending !== null}
				>
					{mine.named ? m.invite_page_name_hide({}, options) : m.invite_page_name_show({}, options)}
				</button>
				{#if nameLost}
					<p class="error" role="alert">{m.invite_error_lost({}, options)}</p>
				{/if}
			</form>
		{/if}
		{#if closed}
			<p class="muted small">{m.invite_page_closed_mine({}, options)}</p>
		{:else if ahead.length > 0 && !own}
			<button type="button" class:secondary={late.length === 0} onclick={() => change()}>
				{m.invite_page_change({}, options)}
			</button>
			<p class="muted small">{m.invite_page_change_hint({}, options)}</p>
		{/if}
	</section>
{:else if ahead.length === 0}
	<p>{m.invite_page_over({}, options)}</p>
{:else}
	{#if own}<p class="own">{m.invite_page_own({}, options)}</p>{/if}
	{#if heavy.length > 0 || steps.length > 0}
		<section class="first" aria-labelledby="first-title">
			<h2 id="first-title">{m.invite_first_title({}, options)}</h2>
			{#if heavy.length > 0}
				<p>{m.invite_first_heavy({ things: heavy.join(' · ') }, options)}</p>
			{/if}
			{#if steps.length > 0}
				<p>{m.invite_first_stairs({ homes: list.format(steps) }, options)}</p>
			{/if}
		</section>
	{/if}
	<form method="POST" action="?/answer" novalidate use:enhance={checked}>
		<fieldset class="bare" disabled={own}>
			<fieldset class="bare" id="answer-parts" tabindex="-1">
				<legend>{m.invite_page_lead({}, options)}</legend>
				{#if gone.length > 0}
					<p class="error" role="alert">
						{m.invite_error_gone({ parts: gone.join(', ') }, options)}
					</p>
				{/if}
				{#if wrong.parts}
					<p class="field-error" role="alert">{messages.parts({}, options)}</p>
				{/if}
				<ul class="parts">
					{#each ahead as part (part.id)}
						<li class="choice">
							<label class="part pick">
								<input
									type="checkbox"
									name="part"
									value={part.id}
									bind:group={ticked}
									onchange={() => {
										fixed = true;
										missing.parts = false;
										names[part.id] = partName(part, locale);
										// Seen by now.
										ticked = picked;
									}}
								/>
								{@render about(part)}
								{#each part.addresses as { street }, i (i)}
									<span>
										{#if part.addresses.length > 1}
											{i === 0
												? m.invite_address_from({}, options)
												: m.invite_address_to({}, options)}
										{/if}
										{street}
									</span>
								{/each}
								<span class="stands">{partStands(part, locale)}</span>
								{#if whoComes(part, locale)}
									<span class="stands">{whoComes(part, locale)}</span>
								{/if}
							</label>
							{@render held(part.id)}
							{#if picked.includes(part.id) && timed(part)}
								<StayFields
									{part}
									name={partName(part, locale)}
									label={m.invite_stay_open({}, options)}
									bind:stay={
										() => stays[part.id],
										(stay) => {
											if (stay) stays[part.id] = stay;
											else delete stays[part.id];
											fixed = true;
											missing.stay = false;
										}
									}
									wrong={wrongStay(part)}
									{locale}
								/>
							{/if}
						</li>
					{/each}
				</ul>
				<WeatherSource parts={ahead} {locale} />
				{#each comesLater(ahead, locale) as line (line)}<p class="later">{line}</p>{/each}
			</fieldset>
			<div class="field">
				<label for="answer-name">{m.invite_page_name({}, options)}</label>
				<input
					id="answer-name"
					name="name"
					autocomplete="given-name"
					autocapitalize="words"
					maxlength={INVITE_LIMITS.name}
					required
					bind:value={name}
					oninput={() => ((fixed = true), (missing.name = false))}
					aria-invalid={wrong.name ? true : undefined}
					aria-describedby={[named && 'name-seen', wrong.name && 'name-error']
						.filter(Boolean)
						.join(' ') || undefined}
				/>
				{#if named}
					<!-- Who has said no to it says yes on the answer, not by changing it. -->
					{#if !mine || mine.named}<input type="hidden" name="named" value="yes" />{/if}
					<p class="muted small" id="name-seen">
						{!mine || mine.named
							? m.invite_page_name_seen({}, options)
							: m.invite_page_not_named({}, options)}
					</p>
				{/if}
				{#if wrong.name}
					<p class="field-error" id="name-error" role="alert">{messages.name({}, options)}</p>
				{/if}
			</div>
			<div class="field">
				<label for="answer-note">{m.invite_page_note({}, options)}</label>
				<textarea
					id="answer-note"
					name="note"
					rows="2"
					maxlength={INVITE_LIMITS.note}
					bind:value={note}
					oninput={() => (fixed = true)}
					aria-invalid={wrong.note ? true : undefined}
					aria-describedby="note-hint{wrong.note ? ' note-error' : ''}"></textarea>
				<p class="muted small" id="note-hint">{m.invite_page_note_hint({}, options)}</p>
				{#if wrong.note}
					<p class="field-error" id="note-error" role="alert">{messages.note({}, options)}</p>
				{/if}
				<p class="code" role="status">
					{#if looksLikeCode(note)}{m.invite_code_warning({}, options)}{/if}
				</p>
			</div>
			{#if brings.length > 0}
				<p>{m.bring_page_held({ things: list.format(brings) }, options)}</p>
			{/if}
			{#if lost || (stopped && !(stopped === 'changed' && gone.length > 0))}
				<p class="error" id="answer-error" role="alert" tabindex="-1">
					{lost ? m.invite_error_lost({}, options) : stopped && messages[stopped]({}, options)}
				</p>
			{/if}
			<div class="send">
				<button type="submit" name="answer" value="yes" disabled={sending !== null}>
					{sending === 'yes'
						? m.invite_page_sending({}, options)
						: mine && !mine.declined
							? m.invite_page_save({}, options)
							: m.invite_page_yes({}, options)}
				</button>
				<button
					type="submit"
					name="answer"
					value="no"
					class="secondary"
					disabled={sending !== null}
				>
					{sending === 'no' ? m.invite_page_sending({}, options) : m.invite_page_no({}, options)}
				</button>
				{#if mine}
					<button type="button" class="link" disabled={sending !== null} onclick={back}>
						{m.nav_cancel({}, options)}
					</button>
				{/if}
			</div>
		</fieldset>
	</form>
{/if}
{#if been.length > 0 && ahead.length > 0}
	<p class="muted small">
		{m.invite_page_past({}, options)}: {been.map((part) => partName(part, locale)).join(', ')}
	</p>
{/if}
<p class="muted small">
	{named ? m.invite_page_kept_named({}, options) : m.invite_page_kept_count({}, options)}
	{m.invite_page_kept_days({ days: !asking && mine ? mine.keep_days : keepDays }, options)}
	<a class="tap" href={resolve('/privacy')}>{m.invite_page_privacy({}, options)}</a>
</p>

<style>
	.bare {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 1rem;
		min-width: 0;
		margin: 0;
		padding: 0;
		border: none;
	}

	.bare .bare {
		gap: 0.5rem;
	}

	.bare:focus,
	h2:focus,
	.error:focus {
		outline: none;
	}

	legend {
		margin-bottom: 0.5rem;
		padding: 0;
		font-weight: 700;
	}

	.bare > .parts {
		container-type: inline-size;
	}

	.parts {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 0.5rem;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.part {
		display: grid;
		gap: 0.1rem;
	}

	/* The whole of it is the tick's place to tap. */
	.pick {
		grid-template-columns: auto minmax(0, 1fr);
		column-gap: 0.75rem;
		padding: 0.75rem;
		font-weight: 400;
		cursor: pointer;
	}

	.held {
		display: block;
		font-weight: 700;
	}

	.choice {
		background: var(--color-surface);
		border: 1px solid var(--color-border);
		border-radius: var(--radius);
	}

	.choice > .held {
		padding: 0 0.75rem 0.75rem;
	}

	.choice:has(.pick :checked) {
		border-color: var(--color-text);
		box-shadow: inset 0 0 0 1px var(--color-text);
	}

	.pick > span {
		grid-column: 2;
	}

	/* Labels have the narrow face; this is to be read. */
	.pick > span:not(.name) {
		font-family: var(--font-body);
	}

	.pick input {
		grid-row: 1;
		width: 1.35rem;
		height: 1.35rem;
		margin: 0.1rem 0 0;
	}

	/* Large text on a small phone: the lines need the tick's column too. */
	@container (max-width: 14rem) {
		.pick > span {
			grid-column: 1 / -1;
		}
	}

	.name {
		font-size: 1.05rem;
		font-weight: 700;
	}

	.stands {
		color: var(--color-muted);
	}

	.first {
		display: grid;
		gap: 0.25rem;
		margin-bottom: 1rem;
	}

	.first > * {
		margin: 0;
	}

	.first h2 {
		font-size: 1.05rem;
	}

	.parts :global(.stay) {
		padding: 0 0.75rem 0.75rem;
	}

	.parts :global(.stay:not([open])) {
		padding-bottom: 0;
	}

	.later {
		margin: 0.25rem 0 0;
	}

	.code {
		margin: 0;
		font-weight: 700;
	}

	.send {
		display: grid;
		gap: 0.5rem;
	}

	.send button {
		width: 100%;
		min-height: 2.75rem;
	}

	.answered {
		display: grid;
		justify-items: start;
		gap: 0.75rem;
		overflow-wrap: anywhere;
	}

	.still {
		display: grid;
		justify-items: start;
		gap: 0.5rem;
	}

	.still p {
		margin: 0;
	}

	.answered > * {
		margin: 0;
	}

	.own {
		font-weight: 700;
	}
</style>
