<script lang="ts">
	// A listing's key tag (DESIGN.md, the key tag): the feed's coupon, and the
	// compact tag of the chat's answers. The map's
	// sheet on a phone takes only the rest of it, under its own score, name and
	// facts (spec 7.8).
	import { cubicOut } from 'svelte/easing';
	import { prefersReducedMotion } from 'svelte/motion';
	import { slide } from 'svelte/transition';
	import { enhance, type SubmitFunction } from '$app/forms';
	import { resolve } from '$app/paths';
	import { navigating, page } from '$app/state';
	import { offerRulesFor } from '#lib/landlord-notes.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import {
		answerState,
		distanceText,
		factorLabel,
		daysUntil,
		formatComingDay,
		formatDay,
		formatNumber,
		formatShortDate,
		formatShortDateTime,
		lettingTag,
		letPeriod,
		offerDayText,
		formatUntil,
		listingName,
		sourceText,
		typeLabel,
		unbroken
	} from '#lib/listings/labels.ts';
	import { closing, type FeedItem, type FeedView } from '#lib/listings/feed.ts';
	import { signLabel } from '#lib/listings/warning-labels.ts';
	import { statusText } from '#lib/listings/labels.ts';
	import type { ListingStatusName } from '#lib/supabase/database.types.ts';
	import ListingPhoto from '#lib/listings/ListingPhoto.svelte';
	import StatusNext from '#lib/listings/StatusNext.svelte';
	import StatusChoices from '#lib/listings/StatusChoices.svelte';
	import {
		listingChanges,
		setHidden,
		setStatus,
		statusStep,
		type StatusTold
	} from '#lib/listings/listing-changes.ts';
	import { refocus, sameTap } from '#lib/optimistic/optimistic.svelte.ts';
	import { scoreReasons } from '#lib/listings/score-reasons.ts';
	import { joinList } from '#lib/listings/search-chips.ts';
	import { landOnce } from '#lib/motion/land-once.ts';
	import { swipeable, type SwipeShown } from '#lib/listings/swipe.ts';
	import { moreText } from '#lib/room-text.ts';
	import { lettingOf } from '#lib/letting.ts';
	import { glow } from '#lib/theme/glow.svelte.ts';

	type Props = {
		item: FeedItem;
		view: FeedView;
		timeZone: string;
		now: Date;
		/** Which date the tag names: when the source posted it, or when the app found it. */
		dateBy?: 'posted' | 'found';
		/** The member's alert threshold, which makes a match "strong". */
		alertThreshold: number;
		/**
		 * In a list ordered by score every home at the top is a strong match, so
		 * the stamp only says it on new ones there.
		 */
		matchOnlyNew?: boolean;
		/** The chat's tag: no photo, no posting dates and no source badges. */
		compact?: boolean;
		/** Only what the map's sheet does not already say: the actions, stamps, cost and breakdown. */
		rest?: boolean;
		/** Without the distance from the town's centre, where one from the member is shown. */
		hideDistance?: boolean;
		/** Under a group heading in the saved view the title is a level deeper. */
		headingLevel?: 'h2' | 'h3';
		breakdownOpen?: boolean;
		ontogglebreakdown?: () => void;
		/** The tag swings on its hole: it was just saved. */
		swing?: boolean;
		/** The saved view lets the household pick tags to compare. */
		compare?: { picked: boolean; full: boolean; onchange: () => void };
		onsaved?: (bySwipe: boolean) => void;
		onhidden?: (bySwipe: boolean) => void;
		/** A hidden home was asked back into the feed. */
		onshown?: () => void;
		/** Its status was changed; the slip offers to undo it. */
		onstatus?: (told: StatusTold) => void;
		/** A save, status or hide that `onsaved`, `onstatus` or `onhidden` told of was taken back. */
		onfailed?: (id: string) => void;
		/** Searched values this listing does not state, shown when the search lets such listings in (issue #155). */
		unstated?: string;
		/** A short word on the listing's state, e.g. that it is no longer advertised. */
		note?: string;
		/** Only the facts and the link: no breakdown, hiding, saving or status (the chat, spec 7.17). */
		readOnly?: boolean;
		/** On a touch screen the tag can be swiped right to save and left to hide. */
		swipe?: boolean;
	};

	let {
		item,
		view,
		timeZone,
		now,
		dateBy = 'posted',
		alertThreshold,
		matchOnlyNew = false,
		compact = false,
		rest = false,
		hideDistance = false,
		headingLevel = 'h2',
		breakdownOpen = false,
		ontogglebreakdown = () => {},
		swing = false,
		compare,
		onsaved,
		onhidden,
		onshown,
		onstatus,
		onfailed,
		unstated,
		note,
		readOnly = false,
		swipe = false
	}: Props = $props();

	let { listing, result, hidden, verdict: stamp, isNew, fromAlert, cost } = $derived(item);
	let letting = $derived(
		lettingOf(
			listing.contract_type,
			listing.sources.map((s) => s.source)
		)
	);
	let tooExpensive = $derived(stamp === 'over_budget' || stamp === 'hidden_over_budget');
	let name = $derived(listingName(listing));
	// No praise beside a warning (spec 7.9); the score stays.
	let matchStamped = $derived(
		stamp === 'strong_match' && !listing.warned && (!matchOnlyNew || isNew || fromAlert)
	);
	/** The last application day: a stamp when it is near, else on the date line. */
	let closes = $derived(
		closing(listing.status, listing.closes_at ? daysUntil(listing.closes_at, timeZone, now) : null)
	);
	/** Its page was asked for and is on its way. */
	let opening = $derived(
		navigating.to?.url.pathname === resolve('/(app)/listings/[id]', { id: listing.id })
	);

	// The status: a stamp on the tag, one tap to the next step, and every
	// status under "Change" (spec 7.3).
	let statusOpen = $state(false);
	let statusPick = $state<ListingStatusName | null>(null);
	let ended = $derived(listing.status === 'rejected' || listing.status === 'declined');
	let statusStamp = $derived(
		listing.status !== 'new' && !(listing.status === 'viewing_booked' && listing.viewingAt)
	);

	let foot = $state<HTMLDivElement>();
	// Settled now: by the time a save fails the tag may show another home, or be gone.
	let statusFailed = $derived.by(() => {
		const id = listing.id;
		return () => onfailed?.(id);
	});

	// The landlord's own rules about an offer, said before saying no or signing (spec 7.3).
	let rules = $derived(
		offerRulesFor(
			listing.sources.map((source) => source.source),
			getLocale()
		)
	);
	/** How pressing the offer's day to answer is, for the colour it is named in. */
	let pressing = $derived(
		listing.answerBy ? answerState(listing.answerBy, timeZone, now) : ('later' as const)
	);
	/** The hours before a day that the member is reminded; none is reminders off. */
	let memberReminders = $derived(
		(page.data as { preferences?: { reminder_hours_before: number[] } }).preferences
			?.reminder_hours_before
	);
	/** The day line is a way in: to the day's field, or to how it went. */
	function openOffer() {
		statusPick = pressing === 'passed' ? null : 'offered';
		statusOpen = true;
	}

	// Each of these shows at the tap and is saved in the background. Should that
	// fail, this tag may be gone from the page, so what to say is settled now.
	function change(
		to: Parameters<typeof listingChanges.submit>[0]['change'],
		failed: (about: { name: string }) => string,
		onstart?: () => void
	) {
		const id = listing.id;
		const text = failed({ name });
		const tell = onfailed;
		return listingChanges.submit({
			key: id,
			change: to,
			onstart,
			onfailed: () => tell?.(id),
			failed: () => text,
			retry: true
		});
	}
	const hide: SubmitFunction = (input) => {
		// A swipe is never the second half of a double tap.
		if (!swiped && sameTap()) return input.cancel();
		return change(
			() => setHidden(true),
			m.feed_hide_failed,
			() => onhidden?.(swiped)
		)(input);
	};
	const save: SubmitFunction = (input) => {
		const answer = change(
			() => setStatus(statusStep({ status: 'saved', viewing_at: null, answer_by: null }, null)),
			m.feed_save_failed,
			() => {
				onsaved?.(swiped);
				glow.lightUp();
			}
		)(input);
		// Save is gone from the tag: the keyboard moves on to changing the status.
		// A swipe had no focus to move.
		if (!swiped) void refocus(() => foot?.querySelector<HTMLElement>('[data-change-status]'));
		return answer;
	};

	// Swiping presses the tag's own buttons, so a swipe saves, hides, undoes and
	// fails as they do. Right brings a home closer (save, or show again in the
	// Hidden view), left puts it away; a side without a button only gives a little.
	let saveForm = $state<HTMLFormElement>();
	let hideForm = $state<HTMLFormElement>();
	let showForm = $state<HTMLFormElement>();
	/** True while a swipe submits a form; its handler above runs within the call. */
	let swiped = false;
	function submitSwiped(form: HTMLFormElement | undefined) {
		swiped = true;
		form?.requestSubmit();
		swiped = false;
	}
	let swiping = $state.raw<SwipeShown | null>(null);
	const swipes = swipeable({
		actions: () => ({
			right: showForm
				? {
						icon: 'show',
						label: m.feed_show_again(),
						leaves: true,
						run: () => submitSwiped(showForm)
					}
				: saveForm && {
						icon: 'save',
						label: m.feed_save(),
						leaves: false,
						run: () => submitSwiped(saveForm)
					},
			left: hideForm && {
				icon: 'hide',
				label: m.feed_hide(),
				leaves: true,
				run: () => submitSwiped(hideForm)
			}
		}),
		onshow: (shown) => (swiping = shown)
	});

	function postedAt(sources: { posted_at: string | null }[], fallback: string): string {
		return (
			sources
				.map((s) => s.posted_at)
				.filter((v): v is string => !!v)
				.sort()[0] ?? fallback
		);
	}
	const comingDay = (value: string) => unbroken(formatComingDay(value, timeZone, now));
	const factorNames = (factors: Parameters<typeof scoreReasons>[0][number]['factor'][]) =>
		joinList(factors.map((factor) => factorLabel[factor]().toLocaleLowerCase()));
	const recentDay = (value: string) => unbroken(formatDay(value, timeZone, now));
	/** Its dates and where it was found. A dot stays with what it follows when the line breaks. */
	let dateLine = $derived(
		[
			dateBy === 'found'
				? m.listing_found({ date: recentDay(listing.first_seen_at) })
				: m.listing_posted({
						date: recentDay(postedAt(listing.sources, listing.first_seen_at))
					}),
			// A let with an end says its whole period; the start is in it.
			listing.contract_type === 'second_hand' && listing.available_to
				? letPeriod(listing.available_from, listing.available_to, timeZone, now)
				: listing.available_from
					? m.listing_available_short({ date: comingDay(listing.available_from) })
					: null,
			listing.contract_type === 'second_hand' && !listing.available_to
				? m.listing_let_no_end()
				: null,
			closes === 'later' && listing.closes_at
				? (letting === 'queue' ? m.listing_register : m.listing_closes)({
						date: comingDay(listing.closes_at)
					})
				: null,
			listing.sources.map((source) => sourceText(source.source)).join(', ')
		]
			.filter(Boolean)
			.join('\u00a0· ')
	);
</script>

{#snippet stamps()}
	{#if isNew || fromAlert || (listing.status === 'viewing_booked' && listing.viewingAt) || (stamp && stamp !== 'strong_match') || matchStamped || closes === 'soon' || statusStamp || listing.rentLoweredBy || listing.warned}
		<div class="stamps">
			{#if fromAlert}<span class="stamp new">{m.listing_from_alert()}</span>{/if}
			{#if listing.warned}
				<!-- The first sign by name, so the feed says what to look for. -->
				<span class="stamp">
					{m.warning_title()}{listing.warnedSign
						? ` · ${signLabel[listing.warnedSign]().toLocaleLowerCase()}`
						: ''}
				</span>
			{/if}
			{#if statusStamp}
				<span class="stamp status" class:ended>
					{statusText(listing.status, letting === 'queue')}
				</span>
			{/if}
			<!-- The offer's day beside its stamp: what decides how soon to act. -->
			{#if listing.status === 'offered'}
				{@const text = listing.answerBy
					? offerDayText(listing.answerBy, timeZone, now)
					: m.listing_answer_add()}
				{#if !readOnly}
					<button
						type="button"
						class="link answer-day"
						class:pressing={pressing !== 'later'}
						aria-expanded={statusOpen}
						aria-controls="status-panel-{listing.id}"
						onclick={openOffer}
					>
						{text}
					</button>
				{:else if listing.answerBy}
					<span class="answer-day" class:pressing={pressing !== 'later'}>{text}</span>
				{/if}
			{/if}
			{#if closes === 'soon' && listing.closes_at}
				<span class="stamp">
					{(letting === 'queue' ? m.listing_register_soon : m.listing_closes_soon)({
						when: formatUntil(listing.closes_at, timeZone, now) ?? ''
					})}
				</span>
			{/if}
			{#if isNew && !fromAlert}<span class="stamp new" {@attach landOnce(`${listing.id}:new`)}>
					{m.listing_new()}
				</span>{/if}
			{#if listing.status === 'viewing_booked' && listing.viewingAt}
				<span class="stamp status">
					{m.status_viewing_on({
						date: formatShortDateTime(listing.viewingAt, timeZone, now)
					})}
				</span>
			{/if}
			{#if listing.rentLoweredBy && !tooExpensive}
				<span class="stamp good">
					{m.listing_rent_lowered({ amount: formatNumber(listing.rentLoweredBy) })}
				</span>
			{/if}
			{#if matchStamped}
				<span class="stamp good" {@attach isNew && landOnce(`${listing.id}:good`)}>
					{m.listing_strong_match()}
				</span>
			{:else if stamp === 'hidden_over_budget'}
				<span class="stamp">{m.listing_hidden_over_budget()}</span>
			{:else if stamp === 'second_hand'}
				<span class="stamp">{m.listing_hidden_second_hand()}</span>
			{:else if stamp === 'short_let'}
				<span class="stamp">{m.listing_hidden_short_let()}</span>
			{:else if stamp === 'too_far'}
				<span class="stamp">{m.listing_hidden_too_far()}</span>
			{:else if stamp === 'over_budget'}
				<span class="stamp">{m.listing_over_budget()}</span>
			{/if}
			<!-- Lower but not low enough: a fact after the warning, not good news. -->
			{#if listing.rentLoweredBy && tooExpensive}
				<span class="stamp status">
					{m.listing_rent_lowered({ amount: formatNumber(listing.rentLoweredBy) })}
				</span>
			{/if}
		</div>
	{/if}
{/snippet}

{#snippet removed()}
	{#if listing.removed_at}
		{@const date = formatShortDate(listing.removed_at, timeZone, now)}
		<p class="coupon-meta">
			{listing.status === 'offered'
				? m.listing_tag_ad_removed_offered({ date })
				: listing.status === 'saved'
					? m.listing_tag_ad_removed_saved({ date })
					: m.listing_tag_ad_removed({ date })}
		</p>
	{/if}
{/snippet}

<!-- An estimate, in words that say so: never that something fits (spec 7.21). -->
{#snippet furnitureRoom()}
	{#if listing.furnitureLeft}
		<p class="coupon-meta">
			{#if listing.furnitureLeft.length > 0}
				{m.room_tight_for()}
				<span class="tight">{listing.furnitureLeft[0]}</span>
				{moreText(listing.furnitureLeft)}
			{:else}
				{m.room_all_short()}
			{/if}
		</p>
	{/if}
{/snippet}

{#snippet costs()}
	{#if cost || listing.incomeRatio}
		<p class="coupon-cost">
			{#if cost}
				<span title={m.cost_card_hint()}>
					{cost.incomplete
						? m.cost_card_short_at_least({ total: formatNumber(cost.total) })
						: m.cost_card_short({ total: formatNumber(cost.total) })}
				</span>
			{/if}
			{#if listing.incomeRatio}
				<span>{m.income_ratio_short({ times: formatNumber(listing.incomeRatio) })}</span>
			{/if}
		</p>
	{/if}
{/snippet}

{#snippet breakdown()}
	{#if breakdownOpen}
		{@const reasons = scoreReasons(result.factors)}
		<!-- Unfolds from the tag; its rows are typed in one after another. -->
		<ul
			class="breakdown"
			id="breakdown-{listing.id}"
			in:slide={{ duration: prefersReducedMotion.current ? 0 : 240, easing: cubicOut }}
			out:slide={{ duration: prefersReducedMotion.current ? 0 : 160, easing: cubicOut }}
			onintroend={(event) =>
				// Opened low on the screen, most of it would be under the edge.
				event.currentTarget.scrollIntoView({
					block: 'nearest',
					behavior: prefersReducedMotion.current ? 'auto' : 'smooth'
				})}
		>
			<!-- Why, in words, before the figures behind it. -->
			{#if reasons.up.length > 0 || reasons.down.length > 0}
				<li class="breakdown-why">
					{#if reasons.up.length > 0}
						{m.feed_reasons_up({ factors: factorNames(reasons.up) })}
					{/if}
					{#if reasons.down.length > 0}
						{m.feed_reasons_down({ factors: factorNames(reasons.down) })}
					{/if}
				</li>
			{/if}
			{#each result.factors as factor, i (factor.factor)}
				<!-- A factor with weight 0 or no wish behind it says so, rather than a
			     neutral 50 that reads as measured. -->
				<li class:missing={factor.missing} class:unused={factor.unused} style:--row={i}>
					<span>
						{factorLabel[factor.factor]()}
						{#if factor.waiting && !factor.unused}
							<!-- Some commute times are still being looked up: the value can change. -->
							<span class="badge muted">{m.factor_waiting({ count: factor.waiting })}</span>
						{/if}
					</span>
					<span class="breakdown-value">
						{factor.unused
							? ''
							: factor.missing
								? m.listing_missing()
								: Math.round(factor.value * 100)}
					</span>
					<span class="muted">
						{factor.unused
							? m.feed_breakdown_unused()
							: m.feed_breakdown_weight({ weight: factor.weight })}
					</span>
				</li>
			{/each}
			{#if result.factors.some((factor) => factor.leftOut)}
				<li class="breakdown-note">{m.queue_left_out_freshness()}</li>
			{/if}
			<li class="breakdown-note">{m.feed_breakdown_scale()}</li>
			<!-- What the stamp and the monthly cost mean, where a phone can read it too. -->
			{#if stamp === 'strong_match'}
				<li class="breakdown-note">
					{m.listing_strong_match_hint({ threshold: alertThreshold })}
				</li>
			{/if}
			{#if cost}
				<li class="breakdown-note">{m.cost_card_hint()}</li>
			{/if}
		</ul>
	{/if}
{/snippet}

{#snippet actions()}
	{#if !readOnly}
		<div class="coupon-foot">
			<div class="coupon-actions" bind:this={foot}>
				{#if listing.notInterested}
					<form
						method="POST"
						action="?/unhide"
						bind:this={showForm}
						use:enhance={(input) =>
							change(() => setHidden(false), m.feed_show_failed, onshown)(input)}
					>
						<input type="hidden" name="id" value={listing.id} />
						<button type="submit" class="link save">{m.feed_show_again()}</button>
					</form>
				{:else}
					<!-- Hide sits at the far end from Save, so a thumb cannot miss one for the other. -->
					<form
						class="hide-form"
						method="POST"
						action="?/hide"
						bind:this={hideForm}
						use:enhance={hide}
					>
						<input type="hidden" name="id" value={listing.id} />
						<button type="submit" class="link hide-button">
							{m.feed_hide()}
						</button>
					</form>
					{#if listing.status === 'new'}
						<form method="POST" action="?/status" bind:this={saveForm} use:enhance={save}>
							<input type="hidden" name="id" value={listing.id} />
							<input type="hidden" name="status" value="saved" />
							<button type="submit" class="save-button">
								<svg viewBox="0 0 12 16" aria-hidden="true">
									<path d="M1 1h10v14l-5-4-5 4z" />
								</svg>
								{m.feed_save()}
							</button>
						</form>
					{:else}
						<StatusNext
							id={listing.id}
							{name}
							status={listing.status}
							viewingAt={listing.viewingAt}
							byQueue={letting === 'queue'}
							answerBy={listing.answerBy}
							signingRule={rules.signing !== null}
							panelId="status-panel-{listing.id}"
							bind:open={statusOpen}
							bind:pick={statusPick}
							onchanged={onstatus}
							onfailed={statusFailed}
						/>
					{/if}
				{/if}
			</div>
		</div>
	{/if}
	{#if statusOpen && listing.status !== 'new'}
		<div
			id="status-panel-{listing.id}"
			class="status-panel"
			transition:slide={{ duration: prefersReducedMotion.current ? 0 : 200, easing: cubicOut }}
		>
			{#key statusPick}
				<StatusChoices
					id={listing.id}
					{name}
					status={listing.status}
					viewingAt={listing.viewingAt}
					answerBy={listing.answerBy}
					lastAnswerBy={listing.lastAnswerBy}
					{rules}
					remindersOff={memberReminders?.length === 0}
					{timeZone}
					byQueue={letting === 'queue'}
					pick={statusPick}
					ondone={() => (statusOpen = false)}
					onchanged={onstatus}
					onfailed={statusFailed}
				/>
			{/key}
		</div>
	{/if}
{/snippet}

{#if rest}
	<li class="tag-slot tag-rest">
		{@render actions()}
		{@render stamps()}
		{@render removed()}
		<div class="tag-rest-facts">
			{@render costs()}
			{@render furnitureRoom()}
			<button
				type="button"
				class="link"
				aria-expanded={breakdownOpen}
				aria-controls="breakdown-{listing.id}"
				onclick={ontogglebreakdown}
			>
				{m.map_score_why()}
			</button>
		</div>
		{@render breakdown()}
	</li>
{:else}
	<li class="tag-slot" class:swipeable={swipe} class:swiping {@attach swipe && swipes}>
		{#if swiping}
			<!-- What letting go will do, in the space the tag leaves. The buttons say it to a screen reader. -->
			<div class="swipe-says {swiping.side}" class:armed={swiping.armed} aria-hidden="true">
				<svg viewBox="0 0 20 20">
					{#if swiping.icon === 'save'}
						<path d="M5 2h10v16l-5-4.5L5 18z" />
					{:else}
						<path d="M2 10s3-5 8-5 8 5 8 5-3 5-8 5-8-5-8-5z" />
						<path
							d={swiping.icon === 'hide'
								? 'M4 17 16 3'
								: 'M10 8.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3z'}
						/>
					{/if}
				</svg>
				<span>{swiping.label}</span>
			</div>
		{/if}
		<div
			class="coupon"
			data-swiped
			data-opening={opening || undefined}
			class:dimmed={hidden || (listing.notInterested && view === 'all')}
			class:signed={listing.status === 'signed'}
			class:swing
		>
			{#snippet score()}
				<span class="stub-label">{m.listing_box_score()}</span>
				<span class="stub-score">{result.score}</span>
			{/snippet}
			{#snippet keys()}
				<!-- How it is let (spec 7.2): in the stub, which has room, so no tag grows. -->
				<span class="stub-label stub-letting">
					{lettingTag(letting, listing.contract_type)}
				</span>
				{#if listing.status === 'signed'}
					<!-- The household's own home: the tag carries its key -->
					<svg class="stub-key" viewBox="0 0 30 12" aria-hidden="true">
						<path d="M2 6 6 2.4 10 6v4.5H2zM10 7h18M24 7v3M27 7v2" />
					</svg>
					<span class="stub-label">{m.listing_your_keys()}</span>
				{/if}
			{/snippet}
			{#if readOnly}
				<div class="stub">
					{@render score()}
					{@render keys()}
				</div>
			{:else}
				<button
					type="button"
					class="stub"
					aria-expanded={breakdownOpen}
					aria-controls="breakdown-{listing.id}"
					aria-label={compact ? m.feed_score_button({ score: result.score }) : undefined}
					onclick={ontogglebreakdown}
				>
					{@render score()}
					{#if !compact}
						<!-- The stub opens the score's breakdown; this says so, also to speech
						     control, which looks for the words on the button. -->
						<span class="stub-why">
							{breakdownOpen ? m.feed_score_close() : m.feed_score_why()}
						</span>
						{#if result.missing.length > 0}
							<!-- Missing data, dashed as everywhere; the stub opens what is missing. -->
							<span class="stub-missing">
								{m.listing_missing_short({ count: result.missing.length })}
							</span>
						{/if}
					{/if}
					{@render keys()}
				</button>
			{/if}
			<div class="coupon-body">
				{#if listing.image && !compact}
					<ListingPhoto class="coupon-photo" src={listing.image} />
				{/if}
				<svelte:element this={headingLevel} class="coupon-heading">
					<a class="coupon-title" href={resolve('/(app)/listings/[id]', { id: listing.id })}>
						{name}
					</a>
				</svelte:element>
				{#if !compact}
					<p class="coupon-meta">
						{[
							listing.area,
							name === typeLabel[listing.type]() ? null : typeLabel[listing.type](),
							result.distanceKm === null || hideDistance
								? null
								: result.distanceKm < 0.1
									? distanceText(result.distanceKm)
									: unbroken(m.listing_distance_short({ km: formatNumber(result.distanceKm) }))
						]
							.filter(Boolean)
							.join('\u00a0· ')}
						{#if result.distanceKm !== null && result.distanceKm >= 0.1 && !hideDistance}
							<span class="visually-hidden">{m.listing_distance_from()}</span>
						{/if}
					</p>
					<p class="coupon-meta">{dateLine}</p>
				{/if}
				{#if listing.summary && !compact}
					<!-- The AI summary, shortened (issue #55); the whole is on the listing's page. -->
					<p class="coupon-summary">
						{listing.summary.text}
						{#if listing.summary.flags > 0}
							<span class="muted">· {m.summary_feed_flags({ count: listing.summary.flags })}</span>
						{/if}
					</p>
				{/if}
				{#if unstated}
					<p class="coupon-unstated">
						<span class="badge muted">{m.feed_unstated_badge({ fields: unstated })}</span>
					</p>
				{/if}
				{#if note}
					<p class="coupon-unstated"><span class="badge muted">{note}</span></p>
				{/if}
				{#if compare && view === 'saved' && !listing.notInterested}
					<!-- Beside the stamps, so that the actions below keep to one row. -->
					<div class="stamps-row">
						{@render stamps()}
						<label class="compare-pick">
							<input
								type="checkbox"
								checked={compare.picked}
								disabled={!compare.picked && compare.full}
								aria-label={m.compare_pick_of({ name })}
								onchange={compare.onchange}
							/>
							<span aria-hidden="true">{m.compare_pick()}</span>
						</label>
						{#if compare.picked}
							<!-- The bar with Share and Compare is far down the tab order. -->
							<button
								type="button"
								class="to-picked"
								onclick={() => document.querySelector<HTMLElement>('#compare-bar a')?.focus()}
							>
								{m.compare_to_picked()}
							</button>
						{/if}
					</div>
				{:else}
					{@render stamps()}
				{/if}
				<dl class="fact-boxes">
					{#each [{ label: m.listing_box_rent(), value: listing.rent_sek }, { label: m.listing_field_rooms(), value: listing.rooms }, { label: m.listing_box_size(), value: listing.size_m2 }] as box (box.label)}
						<div class:missing={box.value === null}>
							<dt class="box-label">{box.label}</dt>
							<dd>
								{box.value === null ? m.listing_missing() : formatNumber(Number(box.value))}
							</dd>
						</div>
					{/each}
				</dl>
				{@render removed()}
				{@render costs()}
				{@render furnitureRoom()}
				{#if view === 'saved' && listing.rating && !compact}
					<!-- The household's rating after a viewing (spec 7.15). -->
					{#if listing.rating.mean !== null}
						<p class="coupon-rating">
							{m.rating_mark_mean({ mean: formatNumber(listing.rating.mean) })}
						</p>
					{:else if listing.rating.rated === 1}
						<p class="coupon-rating muted">{m.rating_mark_one()}</p>
					{/if}
				{/if}
				{@render breakdown()}
				{@render actions()}
			</div>
		</div>
	</li>
{/if}
