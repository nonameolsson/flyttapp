<script lang="ts">
	// The household rating after a viewing (spec 7.15): each member rates on
	// their own, and once both have, the card shows where they agree. The
	// database hides the other member's values until this member has rated, or
	// said that they were not there.
	import { onMount, tick } from 'svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import { enhance } from '$app/forms';
	import type { SubmitFunction } from '$app/forms';
	import {
		keptRatingKey,
		parseKeptRating,
		type RatingDraft,
		type RatingSuggestion
	} from '#lib/listings/impression.ts';
	import {
		ratingChanges,
		removeRating,
		setRating,
		unsavedRatings,
		wasAway
	} from '#lib/listings/rating-changes.ts';
	import { confirmed, refocus, sameTap } from '#lib/optimistic/optimistic.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { formatNumber } from '#lib/listings/labels.ts';
	import {
		agreement,
		MAX_RATING_COMMENT,
		RATING_ASPECTS,
		RATING_STEPS,
		parseRatingForm,
		ratingLabel,
		ratingValues,
		type AspectAgreement,
		type ListingRatings,
		type RatingField,
		type RatingValues
	} from '#lib/ratings.ts';
	import { inView } from '#lib/viewing/in-view.ts';
	import ImpressionField from './ImpressionField.svelte';

	type Props = {
		listingId: string;
		userId: string;
		/** The listing's name, for a failure said on another page. */
		name: string;
		/** With the member's own rating as they left it, also before it is saved. */
		ratings: ListingRatings;
		/** The other member's name, or null in a household of one. */
		otherName: string | null;
		/** Shown at the top of the page after the viewing: "How was the viewing?" */
		prompt?: boolean;
		/** Another question stands first and has the filled button. */
		quiet?: boolean;
		/** 2 at the top of the page, 3 inside one of its sections. */
		headingLevel?: 2 | 3;
		/** Not where the fold around it already names it. */
		heading?: boolean;
		/** A rating picked before and not saved is back in the form. */
		onresume?: () => void;
		/** For a page that must not reload through SvelteKit; see `Optimistic.submit()`. */
		reload?: (done: () => void) => void;
		error?: Problem | null;
		saved?: boolean;
		/** Whether AI can tidy what the member says into a note and values (issue #196). */
		aiAvailable: boolean;
		/** Whether "Tell us how it was" is unfolded. */
		telling: boolean;
		/** Whether something is picked or written that is not saved, for the page to say. */
		drafted?: boolean;
	};

	type Problem = 'empty' | 'invalid' | 'personnummer';

	let {
		listingId,
		userId,
		name,
		ratings,
		otherName,
		prompt = false,
		quiet = false,
		headingLevel = 3,
		heading = true,
		onresume,
		reload,
		error = null,
		saved = false,
		aiAvailable,
		telling = $bindable(),
		drafted = $bindable(false)
	}: Props = $props();

	let mine = $derived(ratings.mine);
	let other = $derived(ratings.other);
	let isAway = $derived(ratings.iWasAway);
	let both = $derived(Boolean(mine && other?.revealed));
	/** A rating that could not be saved, back in the form. */
	let unsaved = $derived(unsavedRatings.get(listingId));
	// By listing: the card stays when the page goes on to the next one.
	let editingFor = $state<string | null>(null);
	let savedFor = $state<string | null>(null);
	let problem = $state<{ listingId: string; reason: Problem } | null>(null);
	let shownProblem = $derived(problem?.listingId === listingId ? problem.reason : error);
	let showForm = $derived((!mine && !isAway) || editingFor === listingId || unsaved !== undefined);

	let initial = $derived(ratingValues(unsaved ?? mine ?? {}));
	/** What is picked in the form and not saved yet, by hand or from the member's own words. */
	let picks = $state<Partial<RatingValues>>({});
	let suggestions = $state.raw<RatingSuggestion[]>([]);
	/** The language of the member's own words, which may not be the app's. */
	let spokenIn = $state<'sv' | 'en'>('sv');
	/** Picked by hand: a suggestion never replaces it. */
	const byHand = new SvelteSet<RatingField>();
	/** The comment as written and not saved; null while it is as saved. */
	let comment = $state<string | null>(null);
	let shown = $derived({ ...initial, ...picks });
	let isSuggested = (field: RatingField) => suggestions.some((s) => s.field === field);
	/** What the member talked about comes first; the other aspects stay folded. */
	let suggested = $derived(RATING_ASPECTS.filter(isSuggested));
	let others = $derived(RATING_ASPECTS.filter((aspect) => !isSuggested(aspect)));
	/** Aspects picked by hand came back from this device, so they must be seen. */
	let restoredPicks = $state(false);
	let detailsOpen = $derived(restoredPicks || others.some((aspect) => initial[aspect] !== null));
	let hasDraft = $derived(Object.keys(picks).length > 0 || comment !== null);
	$effect(() => {
		drafted = showForm && hasDraft;
	});
	/** Removed just now, until it is brought back or something else is filled in. */
	let removed = $state.raw<{ what: 'suggestions' | 'changes'; draft: RatingDraft } | null>(null);
	let removedLine = $state<HTMLElement>();

	const draft = (): RatingDraft => ({
		picks: { ...picks },
		byHand: [...byHand],
		suggestions,
		language: spokenIn,
		comment
	});

	function putBack(kept: RatingDraft) {
		picks = { ...kept.picks };
		suggestions = kept.suggestions;
		spokenIn = kept.language;
		comment = kept.comment;
		byHand.clear();
		for (const field of kept.byHand) byHand.add(field);
		restoredPicks = others.some((aspect) => picks[aspect] != null);
		editingFor = listingId;
	}

	let ready = $state(false);
	onMount(() => {
		try {
			const kept = parseKeptRating(
				localStorage.getItem(keptRatingKey(userId, listingId)),
				Date.now()
			);
			if (kept) {
				putBack(kept);
				onresume?.();
			}
		} catch {
			// Storage off (private mode): the form starts as saved.
		}
		ready = true;
	});

	$effect(() => {
		const kept = hasDraft ? JSON.stringify({ at: Date.now(), ...draft() }) : null;
		if (!ready) return;
		try {
			const key = keptRatingKey(userId, listingId);
			if (kept) localStorage.setItem(key, kept);
			else localStorage.removeItem(key);
		} catch {
			// Storage full or off: nothing is kept, the form still works.
		}
	});

	function pick(field: RatingField, step: number | null) {
		byHand.add(field);
		picks[field] = step;
		removed = null;
	}

	/** Fills the form with the values read from the member's words; nothing is saved. */
	function suggest(read: RatingSuggestion[], language: 'sv' | 'en') {
		spokenIn = language;
		removed = null;
		for (const { field } of suggestions) if (!byHand.has(field)) delete picks[field];
		suggestions = read;
		for (const { field, value } of read) if (!byHand.has(field)) picks[field] = value;
		if (read.length > 0) editingFor = listingId;
	}

	/** The picks are saved, on their way or no longer wanted. */
	function clearPicks() {
		picks = {};
		suggestions = [];
		byHand.clear();
		comment = null;
		restoredPicks = false;
	}

	/** Takes away the values from the member's words; what was picked by hand stays. */
	async function removeSuggestions() {
		removed = { what: 'suggestions', draft: draft() };
		for (const { field } of suggestions) if (!byHand.has(field)) delete picks[field];
		restoredPicks = RATING_ASPECTS.some((aspect) => picks[aspect] != null);
		suggestions = [];
		await tick();
		removedLine?.focus();
	}

	async function undoRemoval() {
		if (!removed) return;
		putBack(removed.draft);
		removed = null;
		await showRating();
	}

	/** To the first value waiting to be saved, or the form's first row. */
	async function showRating() {
		await tick();
		const row =
			card?.querySelector<HTMLElement>('.rating-row:has(.suggestion)') ??
			card?.querySelector<HTMLElement>('.rating-row');
		row?.scrollIntoView({ block: 'center' });
		row?.querySelector<HTMLElement>('input:checked')?.focus({ preventScroll: true });
	}
	let result = $derived(
		both && mine && other ? agreement(ratingValues(mine), ratingValues(other)) : null
	);
	let otherLabel = $derived(otherName ?? m.member_unknown());
	let theirAspects = $derived(RATING_ASPECTS.filter((aspect) => other?.[aspect] != null));

	function list(items: string[]): string {
		return new Intl.ListFormat(getLocale(), { type: 'conjunction' }).format(items);
	}

	function aspectName(item: AspectAgreement): string {
		return ratingLabel[item.aspect]().toLocaleLowerCase(getLocale());
	}

	function value(n: number | null): string {
		return n === null ? '–' : String(n);
	}

	let card = $state<HTMLElement>();
	const focusOn = (selector: string) => refocus(() => card?.querySelector<HTMLElement>(selector));

	let form = $state<HTMLFormElement>();
	/** The form holds just what could not be saved: nothing has been changed since. */
	let isRetryable = false;
	/** Sends a rating that did not reach the server again, for a page that hears that it can. */
	export function resend() {
		if (isRetryable) form?.requestSubmit();
	}

	/** The member's own rating shows at the tap; the comparison comes with the reload. */
	const rate: SubmitFunction = (input) => {
		const parsed = parseRatingForm(input.formData);
		if (!parsed.ok) {
			problem = { listingId, reason: parsed.reason };
			return input.cancel();
		}
		const id = listingId;
		const text = m.rating_save_failed_for({ name });
		return ratingChanges.submit({
			key: id,
			reload,
			change: () => setRating(id, userId, parsed.rating),
			onstart: () => {
				problem = null;
				isRetryable = false;
				editingFor = null;
				savedFor = id;
				removed = null;
				unsavedRatings.delete(id);
				clearPicks();
				void focusOn('.edit');
			},
			onfailed: () => {
				savedFor = null;
				unsavedRatings.set(id, parsed.rating);
				// Kept on this device again too.
				for (const [field, step] of Object.entries(ratingValues(parsed.rating)))
					if (step !== null) pick(field as RatingField, step);
				comment = parsed.rating.comment || null;
				isRetryable = true;
				onresume?.();
				void focusOn("button[type='submit']");
			},
			failed: () => text
		})(input);
	};

	/** Not at the viewing: the other's rating comes with the reload, without one of their own. */
	const notThere: SubmitFunction = (input) => {
		if (sameTap()) return input.cancel();
		const failedText = m.save_failed_for({ name });
		// What was picked can still be brought back.
		const picked = hasDraft ? draft() : null;
		return ratingChanges.submit({
			key: listingId,
			reload,
			change: () => wasAway,
			onstart: () => {
				problem = null;
				savedFor = null;
				editingFor = null;
				unsavedRatings.delete(listingId);
				clearPicks();
				removed = picked && { what: 'changes', draft: picked };
				void focusOn('.away');
			},
			onfailed: () => {
				if (picked) putBack(picked);
				removed = null;
				void focusOn('.presence button');
			},
			failed: () => failedText
		})(input);
	};

	/** They were there after all: the scale is back, and the other's rating hidden again. */
	const wasThere: SubmitFunction = (input) => {
		if (sameTap()) return input.cancel();
		const failedText = m.save_failed_for({ name });
		return ratingChanges.submit({
			key: listingId,
			reload,
			change: () => removeRating,
			onstart: () => {
				problem = null;
				void focusOn('.rating-row input');
			},
			failed: () => failedText
		})(input);
	};

	const remove: SubmitFunction = (input) => {
		// Save turned into this button under the finger.
		if (sameTap()) return input.cancel();
		const failedText = m.save_failed_for({ name });
		return confirmed(
			() => m.rating_delete_confirm(),
			ratingChanges.submit({
				key: listingId,
				reload,
				change: () => removeRating,
				onstart: () => {
					problem = null;
					savedFor = null;
				},
				failed: () => failedText
			})
		)(input);
	};

	function edit() {
		if (sameTap()) return;
		savedFor = null;
		editingFor = listingId;
	}

	async function cancelEdit() {
		removed = hasDraft ? { what: 'changes', draft: draft() } : null;
		editingFor = null;
		problem = null;
		unsavedRatings.delete(listingId);
		clearPicks();
		await tick();
		if (removed) removedLine?.focus();
		else void focusOn('.edit');
	}

	const errorText = {
		empty: () => m.rating_error_empty(),
		invalid: () => m.rating_error_invalid(),
		personnummer: () => m.rating_error_personnummer()
	};
</script>

{#snippet steps(field: RatingField)}
	{@const suggestion = suggestions.find((s) => s.field === field)}
	<fieldset
		class="rating-row"
		class:overall={field === 'overall'}
		aria-describedby={suggestion ? `suggestion-${field}` : undefined}
	>
		<legend>{ratingLabel[field]()}</legend>
		<div class="rating-steps">
			{#each RATING_STEPS as step (step)}
				<label class="rating-step">
					<input
						type="radio"
						name={field}
						value={step}
						checked={shown[field] === step}
						onchange={() => pick(field, step)}
						aria-label={m.rating_step_of({ value: step })}
					/>
					<span aria-hidden="true">{step}</span>
				</label>
			{/each}
			<label class="rating-step none">
				<input
					type="radio"
					name={field}
					value=""
					checked={shown[field] === null}
					onchange={() => pick(field, null)}
				/>
				<span>{m.rating_none_short()}</span>
			</label>
		</div>
		{#if suggestion}
			<p class="muted small suggestion" id="suggestion-{field}">
				{m.rating_suggested({ value: suggestion.value })}
				<q lang={spokenIn}>{suggestion.quote}</q>
			</p>
		{/if}
	</fieldset>
{/snippet}

<!-- The easiest way in on a phone: in your own words, which can fill in the scale below. Once
     rated it is an afterthought, and stands after the result. -->
{#snippet impression()}
	<ImpressionField
		{listingId}
		{userId}
		{aiAvailable}
		bind:open={telling}
		{reload}
		filledIn={suggestions.length}
		ratingUnsaved={showForm && hasDraft}
		onratings={suggest}
		onshowrating={showRating}
		headingLevel={headingLevel + 1}
	/>
{/snippet}

<div class="rating-card" class:prompt bind:this={card}>
	{#if heading}
		<svelte:element this={`h${headingLevel}`} class="title">
			{prompt ? m.rating_prompt_title() : m.rating_title()}
		</svelte:element>
	{/if}

	{#if removed}
		<div class="removed">
			<p class="small" role="status" tabindex="-1" bind:this={removedLine}>
				{removed.what === 'suggestions'
					? m.rating_suggestions_removed()
					: m.rating_changes_removed()}
			</p>
			<button type="button" class="link" onclick={undoRemoval}>{m.feed_undo()}</button>
		</div>
	{/if}

	{#if showForm && !mine}
		<p class="muted small intro">
			{#if ratings.otherWasAway}
				{m.rating_intro_other_away({ name: otherLabel })}
			{:else if other && otherName}
				<!-- The box below says when they see each other's. -->
				{m.rating_intro_short()}
			{:else}
				{m.rating_intro()}
			{/if}
		</p>
	{/if}

	{#if showForm}
		{#if other && !other.revealed && otherName}
			<p class="turn small" role="status">
				<strong>{m.rating_other_rated({ name: otherName })}</strong>
				{m.rating_other_rated_hint()}
			</p>
		{/if}
		{#if otherName && !mine && !isAway}
			<form method="POST" action="?/notThere" class="presence" use:enhance={notThere}>
				<button type="submit" class="link" aria-describedby="rating-not-there">
					{m.rating_not_there()}
				</button>
				<p class="muted small" id="rating-not-there">
					{ratings.otherWasAway
						? m.rating_not_there_either({ name: otherName })
						: m.rating_not_there_hint({ name: otherName })}
				</p>
			</form>
		{/if}
		{@render impression()}
		<form
			method="POST"
			action="?/rate"
			class="rating-form"
			bind:this={form}
			oninput={() => (isRetryable = false)}
			use:enhance={rate}
		>
			{@render steps('overall')}
			<p class="muted small scale">{m.rating_scale_hint()}</p>
			{#each suggested as aspect (aspect)}
				{@render steps(aspect)}
			{/each}
			<details class="aspects" open={detailsOpen}>
				<summary>
					{suggested.length > 0 ? m.rating_aspects_other() : m.rating_aspects_title()}
				</summary>
				{#each others as aspect (aspect)}
					{@render steps(aspect)}
				{/each}
			</details>
			<label class="comment">
				{m.rating_comment()}
				<textarea
					name="comment"
					rows="2"
					maxlength={MAX_RATING_COMMENT}
					aria-describedby={otherName ? 'rating-comment-seen' : undefined}
					value={comment ?? (unsaved ?? mine)?.comment ?? ''}
					oninput={(event) => (comment = event.currentTarget.value)}></textarea>
			</label>
			{#if otherName}
				<p class="muted small comment-seen" id="rating-comment-seen">
					{ratings.otherWasAway
						? m.rating_comment_seen_saved({ name: otherName })
						: m.rating_comment_seen({ name: otherName })}
				</p>
			{/if}
			<div class="actions">
				<button type="submit" class:secondary={quiet}>{m.rating_save()}</button>
				{#if suggestions.length > 0}
					<button type="button" class="link" onclick={removeSuggestions}>
						{m.rating_suggestions_remove()}
					</button>
				{/if}
				{#if mine || isAway}
					<button type="button" class="link" onclick={cancelEdit}>
						{m.rating_cancel()}
					</button>
				{/if}
			</div>
			{#if shownProblem}
				<p class="error" role="alert" {@attach inView}>{errorText[shownProblem]()}</p>
			{:else if unsaved}
				<!-- Read out by the slip that says the same. -->
				<p class="error" {@attach inView}>{errorText.invalid()}</p>
			{/if}
		</form>
	{:else if mine}
		{#if saved || savedFor === listingId}<p class="success small" role="status">
				{m.rating_saved()}
			</p>{/if}
		{#if result && other}
			<!-- Both have rated: overall side by side, then where you agree and differ. -->
			<table class="agreement">
				<thead>
					<tr>
						<th scope="col"><span class="visually-hidden">{m.rating_overall()}</span></th>
						<th scope="col">{m.rating_you()}</th>
						<th scope="col">{otherLabel}</th>
					</tr>
				</thead>
				<tbody>
					<tr class="overall">
						<th scope="row">{m.rating_overall()}</th>
						<td>{value(mine.overall)}</td>
						<td>{value(other.overall)}</td>
					</tr>
					{#each [...result.agree, ...result.differ, ...result.missing] as item (item.aspect)}
						<tr class={item.state}>
							<th scope="row">{ratingLabel[item.aspect]()}</th>
							<td>{value(item.a)}</td>
							<td>{value(item.b)}</td>
						</tr>
					{/each}
				</tbody>
			</table>
			{#if result.overallMean !== null}
				<p class="mean">{m.rating_mean_both({ mean: formatNumber(result.overallMean) })}</p>
			{/if}
			{#if result.agree.length > 0}
				<p class="small">{m.rating_agree({ aspects: list(result.agree.map(aspectName)) })}</p>
			{/if}
			{#if result.differ.length > 0}
				<p class="small differ-line">
					{m.rating_differ({
						aspects: list(
							result.differ.map((item) =>
								m.rating_differ_item({
									aspect: aspectName(item),
									a: value(item.a),
									b: value(item.b)
								})
							)
						)
					})}
				</p>
			{/if}
			{#if mine.comment || other.comment}
				<svelte:element this={`h${headingLevel + 1}`} class="box-label comments-title">
					{m.rating_comments()}
				</svelte:element>
				<ul class="comments">
					{#if mine.comment}
						<li><span class="who">{m.rating_you()}</span>{mine.comment}</li>
					{/if}
					{#if other.comment}
						<li><span class="who">{otherLabel}</span>{other.comment}</li>
					{/if}
				</ul>
			{/if}
		{:else}
			<p class="mine">
				{mine.overall !== null
					? m.rating_mine({ overall: mine.overall })
					: m.rating_mine_no_overall()}
			</p>
			{#if other}
				<!-- Hidden until this member's rating is saved: only the database has it. -->
				<p class="muted small" role="status">{m.rating_other_loading({ name: otherLabel })}</p>
			{:else if otherName}
				<p class="muted small">
					{ratings.otherWasAway
						? m.rating_other_away({ name: otherName })
						: m.rating_other_waiting({ name: otherName })}
				</p>
			{/if}
		{/if}
		<div class="actions">
			<button type="button" class="link edit" onclick={edit}>
				{m.rating_edit()}
			</button>
			<form method="POST" action="?/deleteRating" use:enhance={remove}>
				<button type="submit" class="link">{m.rating_delete()}</button>
			</form>
		</div>
		{#if error}<p class="error" role="alert">{errorText[error]()}</p>{/if}
		{@render impression()}
	{:else}
		<!-- Not at the viewing: the other's rating, as theirs alone. -->
		<div class="away" tabindex="-1" role="group" aria-label={m.rating_title()}>
			{#if other?.revealed}
				<p class="mine">
					{other.overall !== null
						? m.rating_theirs({ name: otherLabel, overall: other.overall })
						: m.rating_other_rated({ name: otherLabel })}
				</p>
				{#if theirAspects.length > 0}
					<table class="agreement">
						<thead class="visually-hidden">
							<tr>
								<th scope="col">{m.rating_aspect()}</th>
								<th scope="col">{otherLabel}</th>
							</tr>
						</thead>
						<tbody>
							{#each theirAspects as aspect (aspect)}
								<tr>
									<th scope="row">{ratingLabel[aspect]()}</th>
									<td>{value(other[aspect])}</td>
								</tr>
							{/each}
						</tbody>
					</table>
				{/if}
				{#if other.comment}<p class="their-words">{other.comment}</p>{/if}
				<p class="muted small">{m.rating_you_away()}</p>
			{:else if ratings.otherWasAway}
				<p>{m.rating_nobody_there()}</p>
			{:else}
				<p class="mine">{m.rating_you_away()}</p>
				<p class="muted small" role="status">
					{other
						? m.rating_other_loading({ name: otherLabel })
						: m.rating_other_to_come({ name: otherLabel })}
				</p>
			{/if}
		</div>
		<div class="actions">
			<form method="POST" action="?/deleteRating" class="presence" use:enhance={wasThere}>
				<button
					type="submit"
					class="link"
					aria-describedby={other?.revealed ? 'rating-was-there' : undefined}
				>
					{m.rating_was_there()}
				</button>
				{#if other?.revealed}
					<p class="muted small" id="rating-was-there">
						{m.rating_was_there_hint({ name: otherLabel })}
					</p>
				{/if}
			</form>
		</div>
		{#if error}<p class="error" role="alert">{errorText[error]()}</p>{/if}
	{/if}
</div>

<style>
	.rating-card .title {
		margin: 0 0 0.6rem;
		font-size: 1.05rem;
	}

	/* On the "Now" card it is the card's heading, as the other steps' are. */
	.rating-card.prompt .title {
		margin-bottom: 0.35rem;
		font-size: 1.2rem;
	}

	/* As .box-label, also where the page styles its own h3. */
	.rating-card .comments-title {
		margin: 0;
		color: var(--color-muted);
		font-size: 0.75rem;
		letter-spacing: 0.12em;
	}

	.intro,
	.scale {
		margin: 0 0 0.6rem;
	}

	.turn {
		margin: 0 0 0.75rem;
		padding: 0.5rem 0.65rem;
		border: 1px solid var(--color-keyline);
		border-radius: var(--radius);
		background: color-mix(in srgb, var(--color-accent) 8%, transparent);
	}

	.presence {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0 0.75rem;
		margin: 0 0 0.75rem;
	}

	.presence button {
		min-height: 2.75rem;
	}

	.rating-card .presence p {
		flex: 1 1 14rem;
		margin: 0;
	}

	.away p {
		margin: 0 0 0.35rem;
	}

	.rating-card .their-words {
		margin-block: 0.6rem;
		white-space: pre-line;
		overflow-wrap: anywhere;
	}

	.removed {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0 1rem;
		margin-bottom: 0.6rem;
	}

	.removed p {
		margin: 0;
	}

	.removed button {
		min-height: 2.75rem;
	}

	.rating-form {
		margin: 0;
		gap: 0.6rem;
	}

	.rating-row {
		margin: 0;
		padding: 0;
		border: 0;
		min-width: 0;
	}

	.rating-row legend {
		padding: 0;
		margin-bottom: 0.3rem;
		font-size: 0.9rem;
	}

	.rating-row.overall legend {
		font-family: var(--font-label);
		font-weight: 700;
		letter-spacing: 0.06em;
		text-transform: uppercase;
	}

	.rating-card p.suggestion {
		margin: 0.3rem 0 0;
		overflow-wrap: anywhere;
	}

	.suggestion q {
		font-style: italic;
	}

	/* Five punched squares and an empty one: coarse on purpose, not a slider. */
	.rating-steps {
		display: grid;
		grid-template-columns: repeat(5, minmax(0, 1fr)) minmax(2.9rem, 1fr);
		gap: 0.3rem;
		max-width: 22rem;
	}

	.rating-step {
		position: relative;
		display: grid;
		place-items: center;
		min-height: 2.75rem;
		border: 1px solid var(--color-field);
		border-radius: var(--radius);
		background: var(--color-surface);
		font-variant-numeric: tabular-nums;
		font-weight: 600;
		cursor: pointer;
	}

	.rating-step input {
		position: absolute;
		inset: 0;
		margin: 0;
		opacity: 0;
		cursor: pointer;
	}

	.rating-step.none {
		font-size: 0.8rem;
		line-height: 1.15;
		text-align: center;
		color: var(--color-muted);
		border-style: dashed;
	}

	.rating-step:has(input:checked) {
		background: var(--color-accent);
		border-color: var(--color-accent);
		color: var(--color-accent-text);
	}

	.rating-step.none:has(input:checked) {
		background: transparent;
		border-color: var(--color-keyline);
		color: var(--color-text);
	}

	.rating-step:has(input:focus-visible) {
		outline: 2px solid var(--color-accent);
		outline-offset: 2px;
	}

	@media (hover: hover) {
		.rating-step:hover {
			border-color: var(--color-keyline);
		}
	}

	.rating-row.overall .rating-step {
		min-height: 3rem;
		font-size: 1.05rem;
	}

	/* Words, not a figure: at the figures' size they fill the box to its edges. */
	.rating-row.overall .rating-step.none {
		font-size: 0.8rem;
	}

	.aspects {
		display: grid;
		gap: 0.6rem;
	}

	.aspects summary {
		min-height: 2.75rem;
		display: flex;
		align-items: center;
		font-size: 0.9rem;
		cursor: pointer;
	}

	.aspects[open] {
		padding-bottom: 0.25rem;
	}

	.aspects[open] .rating-row + .rating-row {
		margin-top: 0.6rem;
	}

	.rating-card p.comment-seen {
		margin: -0.35rem 0 0;
	}

	.comment {
		display: grid;
		gap: 0.3rem;
	}

	.actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.25rem 1rem;
		margin-top: 0.5rem;
	}

	.actions form {
		margin: 0;
	}

	.actions .link {
		min-height: 2.75rem;
	}

	.mine {
		margin: 0 0 0.25rem;
		font-weight: 600;
	}

	.agreement {
		width: 100%;
		max-width: 24rem;
		border-collapse: collapse;
		font-variant-numeric: tabular-nums;
	}

	.agreement th,
	.agreement td {
		padding: 0.3rem 0.4rem;
		border-bottom: 1px solid var(--color-border);
		text-align: left;
		font-weight: 400;
	}

	.agreement thead th {
		font-size: 0.8rem;
		letter-spacing: 0.06em;
		text-transform: uppercase;
		color: var(--color-muted);
	}

	.agreement td {
		width: 4.5rem;
		text-align: center;
	}

	.agreement tr.overall th,
	.agreement tr.overall td {
		font-weight: 700;
	}

	/* Where you differ stands out; one-sided aspects step back. */
	.agreement tr.differ {
		background: var(--color-warn-tint);
	}

	.agreement tr.differ td {
		font-weight: 700;
	}

	.agreement tr.missing {
		color: var(--color-muted);
	}

	.mean {
		margin: 0.6rem 0 0.25rem;
		font-weight: 600;
	}

	.rating-card p.small {
		margin: 0.25rem 0;
	}

	.comments {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		gap: 0.4rem;
	}

	.comments li {
		margin: 0;
		white-space: pre-line;
	}

	.comments .who {
		display: block;
		font-size: 0.85rem;
		font-weight: 600;
	}

	h4.box-label {
		margin: 0.75rem 0 0.3rem;
	}
</style>
