<script lang="ts">
	// A listing's key tag (DESIGN.md, the key tag): the feed's coupon, and the
	// compact tag of the listing selected on the map (spec 7.8).
	import { cubicOut } from 'svelte/easing';
	import { prefersReducedMotion } from 'svelte/motion';
	import { slide } from 'svelte/transition';
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import { m } from '#lib/paraglide/messages.js';
	import {
		factorLabel,
		formatDay,
		formatNumber,
		formatShortDate,
		formatShortDateTime,
		listingName,
		sourceText,
		typeLabel
	} from '#lib/listings/labels.ts';
	import type { FeedItem, FeedView } from '#lib/listings/feed.ts';
	import { page } from '$app/state';
	import { statusLabel } from '#lib/listings/labels.ts';
	import type { ListingStatusName } from '#lib/supabase/database.types.ts';
	import StatusNext from '#lib/listings/status-ui/StatusNext.svelte';
	import StatusRail from '#lib/listings/status-ui/StatusRail.svelte';
	import StatusSheet from '#lib/listings/status-ui/StatusSheet.svelte';
	import StatusChoices from '#lib/listings/status-ui/StatusChoices.svelte';
	import RentCheckBadge from '#lib/listings/RentCheckBadge.svelte';
	import { landOnce } from '#lib/motion/land-once.ts';
	import { glow } from '#lib/theme/glow.svelte.ts';

	type Props = {
		item: FeedItem;
		view: FeedView;
		timeZone: string;
		now: Date;
		/** The member's alert threshold, which makes a match "strong". */
		alertThreshold: number;
		/** The landlord's income multiple, for the rent check. */
		incomeMultiple: number;
		/** The map's tag: no photo, no posting dates and no source badges. */
		compact?: boolean;
		/** Under a group heading in the saved view the title is a level deeper. */
		headingLevel?: 'h2' | 'h3';
		breakdownOpen?: boolean;
		ontogglebreakdown?: () => void;
		/** The tag swings on its hole: it was just saved. */
		swing?: boolean;
		/** The saved view lets the household pick tags to compare. */
		compare?: { picked: boolean; full: boolean; onchange: () => void };
		onsaved?: () => void;
		onhidden?: () => void;
	};

	let {
		item,
		view,
		timeZone,
		now,
		alertThreshold,
		incomeMultiple,
		compact = false,
		headingLevel = 'h2',
		breakdownOpen = false,
		ontogglebreakdown = () => {},
		swing = false,
		compare,
		onsaved,
		onhidden
	}: Props = $props();

	let { listing, result, hidden, verdict: stamp, isNew, cost, check } = $derived(item);
	let name = $derived(listingName(listing));

	// Three status flows to choose between (?status-ui=1, 2 or 3); one stays.
	let statusUi = $derived(page.url.searchParams.get('status-ui') ?? '3');
	let statusOpen = $state(false);
	let statusPick = $state<ListingStatusName | null>(null);
	let ended = $derived(listing.status === 'rejected' || listing.status === 'declined');
	// Variant 1 names the status in a stamp; the rail shows only an ending.
	let statusStamp = $derived(
		(statusUi === '1' &&
			listing.status !== 'new' &&
			!(listing.status === 'viewing_booked' && listing.viewingAt)) ||
			(statusUi === '2' && ended)
	);
	let showRail = $derived(
		statusUi === '2' && listing.status !== 'new' && !listing.notInterested && !compact
	);

	function postedAt(sources: { posted_at: string | null }[], fallback: string): string {
		return (
			sources
				.map((s) => s.posted_at)
				.filter((v): v is string => !!v)
				.sort()[0] ?? fallback
		);
	}
</script>

<li
	class="coupon"
	class:dimmed={hidden || (listing.notInterested && view === 'all')}
	class:signed={listing.status === 'signed'}
	class:swing
>
	<button
		type="button"
		class="stub"
		aria-expanded={breakdownOpen}
		aria-controls="breakdown-{listing.id}"
		aria-label={m.feed_score_button({ score: result.score })}
		onclick={ontogglebreakdown}
	>
		<span class="stub-label">{m.listing_box_score()}</span>
		<span class="stub-score">{result.score}</span>
		{#if listing.status === 'signed'}
			<!-- The household's own home: the tag carries its key -->
			<svg class="stub-key" viewBox="0 0 30 12" aria-hidden="true">
				<path d="M2 6 6 2.4 10 6v4.5H2zM10 7h18M24 7v3M27 7v2" />
			</svg>
			<span class="stub-label">{m.listing_your_keys()}</span>
		{/if}
	</button>
	<div class="coupon-body">
		{#if listing.image && !compact}
			<img
				class="coupon-photo"
				src={listing.image}
				alt=""
				loading="lazy"
				referrerpolicy="no-referrer"
			/>
		{/if}
		<svelte:element this={headingLevel} class="coupon-heading">
			<a class="coupon-title" href={resolve('/(app)/listings/[id]', { id: listing.id })}>
				{name}
			</a>
		</svelte:element>
		<p class="coupon-meta">
			{[
				listing.area,
				name === typeLabel[listing.type]() ? null : typeLabel[listing.type](),
				result.distanceKm !== null
					? m.listing_distance({ km: formatNumber(result.distanceKm) })
					: null
			]
				.filter(Boolean)
				.join(' · ')}
		</p>
		{#if !compact}
			<p class="coupon-meta">
				{m.listing_posted({
					date: formatDay(postedAt(listing.sources, listing.first_seen_at), timeZone, now)
				})}
				{#if listing.available_from}
					· {m.listing_available_from({
						date: formatShortDate(listing.available_from, timeZone, now)
					})}
				{/if}
			</p>
		{/if}
		{#if isNew || (listing.status === 'viewing_booked' && listing.viewingAt) || stamp || statusStamp}
			<div class="stamps">
				{#if statusStamp}
					<span class="stamp status" class:ended>
						{statusLabel[listing.status]()}
					</span>
				{/if}
				{#if isNew}<span class="stamp new" {@attach landOnce(`${listing.id}:new`)}>
						{m.listing_new()}
					</span>{/if}
				{#if listing.status === 'viewing_booked' && listing.viewingAt}
					<span class="stamp status">
						{m.status_viewing_on({
							date: formatShortDateTime(listing.viewingAt, timeZone, now)
						})}
					</span>
				{/if}
				{#if stamp === 'strong_match'}
					<span
						class="stamp good"
						{@attach isNew && landOnce(`${listing.id}:good`)}
						title={m.listing_strong_match_hint({ threshold: alertThreshold })}
					>
						{m.listing_strong_match()}
					</span>
				{:else if stamp === 'hidden_over_budget'}
					<span class="stamp">{m.listing_hidden_over_budget()}</span>
				{:else if stamp === 'too_far'}
					<span class="stamp">{m.listing_hidden_too_far()}</span>
				{:else if stamp === 'over_budget'}
					<span class="stamp">{m.listing_over_budget()}</span>
				{/if}
			</div>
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
		{#if cost || check}
			<p class="coupon-cost">
				{#if cost}
					<span title={m.cost_card_hint()}>
						{cost.incomplete
							? m.cost_card_total_at_least({ total: formatNumber(cost.total) })
							: m.cost_card_total({ total: formatNumber(cost.total) })}
					</span>
				{/if}
				{#if check}
					<RentCheckBadge {check} multiple={incomeMultiple} />
				{/if}
			</p>
		{/if}
		{#if breakdownOpen}
			<!-- Unfolds from the tag; its rows are typed in one after another. -->
			<ul
				class="breakdown"
				id="breakdown-{listing.id}"
				in:slide={{ duration: prefersReducedMotion.current ? 0 : 240, easing: cubicOut }}
				out:slide={{ duration: prefersReducedMotion.current ? 0 : 160, easing: cubicOut }}
			>
				{#each result.factors as factor, i (factor.factor)}
					<li class:missing={factor.missing} style:--row={i}>
						<span>{factorLabel[factor.factor]()}</span>
						<span class="breakdown-value">
							{factor.missing ? m.listing_missing() : Math.round(factor.value * 100)}
						</span>
						<span class="muted">{m.feed_breakdown_weight({ weight: factor.weight })}</span>
					</li>
				{/each}
			</ul>
		{/if}
		{#if showRail}
			<StatusRail
				id={listing.id}
				{name}
				status={listing.status}
				viewingAt={listing.viewingAt}
				{timeZone}
			/>
		{/if}
		<div class="coupon-foot">
			{#if !compact}
				<div class="badges">
					{#each listing.sources as source (source.source)}
						<span class="badge">{sourceText(source.source)}</span>
					{/each}
					{#if result.missing.length > 0}
						<button
							type="button"
							class="badge muted"
							aria-expanded={breakdownOpen}
							aria-controls="breakdown-{listing.id}"
							onclick={ontogglebreakdown}
						>
							{m.listing_missing_data({ count: result.missing.length })}
						</button>
					{/if}
				</div>
			{/if}
			<div class="coupon-actions">
				{#if compare && view === 'saved' && !listing.notInterested}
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
				{/if}
				{#if listing.notInterested}
					<form method="POST" action="?/unhide" use:enhance>
						<input type="hidden" name="id" value={listing.id} />
						<button type="submit" class="link save">{m.feed_show_again()}</button>
					</form>
				{:else}
					{#if listing.status === 'new'}
						<form
							method="POST"
							action="?/status"
							use:enhance={() =>
								async ({ result, update }) => {
									await update();
									if (result.type === 'success') {
										onsaved?.();
										glow.lightUp();
									}
								}}
						>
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
						{#if statusUi === '1'}
							<StatusNext
								id={listing.id}
								{name}
								status={listing.status}
								panelId="status-panel-{listing.id}"
								bind:open={statusOpen}
								bind:pick={statusPick}
							/>
						{:else if statusUi === '2'}
							<button
								type="button"
								class="link more"
								aria-expanded={statusOpen}
								aria-controls="status-panel-{listing.id}"
								aria-label={m.status_more_of({ name })}
								onclick={() => (statusOpen = !statusOpen)}
							>
								{m.status_more()}
							</button>
						{:else if statusUi === '3'}
							<StatusSheet
								id={listing.id}
								{name}
								status={listing.status}
								viewingAt={listing.viewingAt}
								{timeZone}
							/>
						{/if}
					{/if}
					<form
						method="POST"
						action="?/hide"
						use:enhance={() =>
							async ({ result, update }) => {
								await update();
								if (result.type === 'success') onhidden?.();
							}}
					>
						<input type="hidden" name="id" value={listing.id} />
						<button type="submit" class="link">
							{m.feed_hide()}
						</button>
					</form>
				{/if}
			</div>
		</div>
		{#if (statusUi === '1' || statusUi === '2') && statusOpen && listing.status !== 'new'}
			<div
				id="status-panel-{listing.id}"
				class="status-panel"
				transition:slide={{ duration: prefersReducedMotion.current ? 0 : 200, easing: cubicOut }}
			>
				{#key statusPick}
					<StatusChoices
						id={listing.id}
						status={listing.status}
						viewingAt={listing.viewingAt}
						{timeZone}
						layout="chips"
						endingsOnly={statusUi === '2'}
						pick={statusPick}
						ondone={() => (statusOpen = false)}
					/>
				{/key}
			</div>
		{/if}
	</div>
</li>
