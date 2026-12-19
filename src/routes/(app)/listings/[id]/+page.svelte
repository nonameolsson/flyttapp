<script lang="ts">
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import { m } from '#lib/paraglide/messages.js';
	import {
		contractLabel,
		factorHint,
		factorLabel,
		formatDate,
		formatAmount,
		formatDateTime,
		formatNumber,
		formatRent,
		listingName,
		sourceText,
		statusLabel,
		typeLabel
	} from '#lib/listings/labels.ts';
	import { Autosave } from '#lib/autosave/autosave.svelte.ts';
	import SaveState from '#lib/autosave/SaveState.svelte';
	import { instantToLocal, STATUS_ENDINGS, STATUS_STEPS, stepIndex } from '#lib/listings/status.ts';
	import { scoreListing } from '#lib/scoring.ts';
	import {
		monthlyCost,
		moveInCost,
		rentCheck,
		type CostLine,
		type MoveInLine
	} from '#lib/costs.ts';
	import RentCheckBadge from '#lib/listings/RentCheckBadge.svelte';
	import type { ListingStatusName } from '#lib/supabase/database.types.ts';
	import type { PageProps } from './$types';
	import MessageComposer from './MessageComposer.svelte';

	let { data, form }: PageProps = $props();

	let listing = $derived(data.listing);
	let result = $derived(scoreListing(listing, data.preferences, data.areas));

	// What the home costs each month, and whether the income meets the
	// landlord's rule (spec 7.2, 7.5).
	let cost = $derived(monthlyCost(listing, data.costs));
	let check = $derived(rentCheck(listing.rent_sek, data.rentLimit));

	// What moving in costs once (spec 7.5).
	let moveIn = $derived(moveInCost(listing, data.costs));

	const moveInLabel: Record<MoveInLine['item'], () => string> = {
		first_rent: () => m.move_in_item_first_rent(),
		deposit: () => m.move_in_item_deposit(),
		moving_help: () => m.move_in_item_moving_help(),
		other: () => m.move_in_item_other()
	};

	function moveInBasis(line: MoveInLine): string {
		const months = line.months === undefined ? '' : formatNumber(line.months);
		switch (line.basis) {
			case 'first_rent':
				return listing.utilities_sek
					? m.move_in_basis_first_rent_fees()
					: m.move_in_basis_first_rent();
			case 'stated':
				return months ? m.move_in_basis_stated_months({ months }) : m.move_in_basis_stated();
			case 'none':
				return m.move_in_basis_none();
			case 'not_stated':
				return m.move_in_basis_not_stated();
			default:
				return months ? m.move_in_basis_estimate_months({ months }) : m.move_in_basis_estimate();
		}
	}

	const costLabel: Record<CostLine['item'], () => string> = {
		fees: () => m.cost_item_fees(),
		electricity: () => m.cost_item_electricity(),
		heating: () => m.cost_item_heating(),
		water: () => m.cost_item_water(),
		internet: () => m.cost_item_internet(),
		other: () => m.cost_item_other()
	};

	function costBasis(line: CostLine): string {
		switch (line.basis) {
			case 'included':
				return m.cost_basis_included();
			case 'assumed_included':
				return m.cost_basis_assumed();
			case 'stated':
				return m.cost_basis_stated();
			case 'unknown':
				return m.cost_basis_unknown();
			default: {
				const rate =
					line.item === 'electricity'
						? data.costs.electricityPerM2
						: line.item === 'heating'
							? data.costs.heatingPerM2
							: null;
				return rate !== null && listing.size_m2 !== null
					? m.cost_basis_per_m2({
							size: formatNumber(listing.size_m2),
							rate: formatNumber(rate)
						})
					: m.cost_basis_estimate();
			}
		}
	}

	function costAmount(line: CostLine): string {
		if (line.amount === null) return '–';
		if (line.amount === 0) return m.cost_amount_included();
		return formatRent(line.amount);
	}

	function yesNo(value: boolean | null): string {
		return value === null ? m.listing_unknown() : value ? m.listing_yes() : m.listing_no();
	}

	let timeZone = $derived(data.preferences.time_zone);

	// The status saves as soon as it is picked, and follows the stored status when
	// it changes elsewhere (such as "Did you send it?" in the message composer).
	// A save never reloads while another is queued, so a quick second pick sticks.
	let selectedStatus = $derived<ListingStatusName>(data.status?.status ?? 'new');
	const statusSave = new Autosave();
	let storedViewing = $derived(
		data.status?.viewing_at ? instantToLocal(data.status.viewing_at, timeZone) : ''
	);

	function memberName(id: string | null): string {
		return (id && data.members[id]) || m.member_unknown();
	}

	function confirmDeleteNote(event: SubmitEvent) {
		if (!confirm(m.notes_delete_confirm())) event.preventDefault();
	}

	function confirmDelete(event: SubmitEvent) {
		if (!confirm(m.listing_delete_confirm())) event.preventDefault();
	}
</script>

<svelte:head>
	<title>{listingName(listing)} · {m.app_name()}</title>
</svelte:head>

<p><a href={resolve('/(app)')}>← {m.listing_back()}</a></p>

<h1 class="listing-heading">{listingName(listing)}</h1>
{#if (listing.title && listing.address) || listing.area}
	<!-- Waits while the heading travels in (page transitions, +layout.svelte). -->
	<div class="listing-subtitle">
		{#if listing.title && listing.address}<p class="muted">{listing.title}</p>{/if}
		{#if listing.area}<p class="muted">{listing.area}</p>{/if}
	</div>
{/if}

{#if listing.removed_at}
	<p class="warning" role="status">
		{m.listing_removed_at_source({ date: formatDate(listing.removed_at) })}
	</p>
{/if}

<section class="card status-card">
	<h2>{m.status_title()}</h2>
	<form
		method="POST"
		action="?/status"
		use:enhance={statusSave.submit}
		{@attach statusSave.form}
		class="status-form"
	>
		<fieldset class="status-steps">
			<legend>{m.status_current()}</legend>
			<ol class="steps">
				{#each STATUS_STEPS as step, i (step)}
					<li class:done={i < stepIndex(selectedStatus)}>
						<label class="step">
							<input type="radio" name="status" value={step} bind:group={selectedStatus} />
							<span>{statusLabel[step]()}</span>
						</label>
					</li>
				{/each}
			</ol>
			<div class="endings">
				<span class="endings-label">{m.status_group_endings()}</span>
				{#each STATUS_ENDINGS as ending (ending)}
					<label class="step">
						<input type="radio" name="status" value={ending} bind:group={selectedStatus} />
						<span>{statusLabel[ending]()}</span>
					</label>
				{/each}
				{#if selectedStatus !== 'new'}
					<label class="step unsave">
						<input type="radio" name="status" value="new" bind:group={selectedStatus} />
						<span>{m.status_unsave()}</span>
					</label>
				{/if}
			</div>
			{#if selectedStatus === 'new'}
				<p class="muted small">{m.status_pick_hint()}</p>
			{/if}
		</fieldset>
		{#if selectedStatus === 'viewing_booked'}
			<label>
				{m.status_viewing_at()}
				<!-- Saved when left, not per segment: every save adds a line to the history. -->
				<input
					type="datetime-local"
					name="viewing_at"
					data-autosave="off"
					defaultValue={storedViewing}
					onblur={(event) => {
						if (event.currentTarget.value !== event.currentTarget.defaultValue) statusSave.save();
					}}
				/>
			</label>
		{/if}
		<noscript><button type="submit">{m.status_save()}</button></noscript>
		<SaveState save={statusSave} idle="" invalid={m.status_invalid()} />
		{#if form?.statusSaved}<p class="success" role="status">{m.status_saved_ok()}</p>{/if}
		{#if form?.statusError}<p class="error" role="alert">{m.status_invalid()}</p>{/if}
	</form>

	{#if data.status?.status === 'viewing_booked' && data.status.viewing_at}
		<p>
			<strong>
				{m.status_viewing_on({ date: formatDateTime(data.status.viewing_at, timeZone) })}
			</strong>
			·
			<a href={resolve('/(app)/listings/[id]/viewing.ics', { id: listing.id })} download>
				{m.status_download_ics()}
			</a>
		</p>
	{/if}

	<details>
		<summary>{m.status_history()}</summary>
		{#if data.history.length === 0}
			<p class="muted">{m.status_history_empty()}</p>
		{:else}
			<ul class="history">
				{#each data.history as change (change.id)}
					<li>
						{m.status_history_entry({
							status: statusLabel[change.status](),
							who: memberName(change.changed_by),
							date: formatDateTime(change.changed_at, timeZone)
						})}
					</li>
				{/each}
			</ul>
		{/if}
	</details>

	{#if data.hidden}
		<form method="POST" action="?/unhide" use:enhance>
			<p class="muted small">
				{m.hidden_by({
					who: memberName(data.hidden.hidden_by),
					date: formatDate(data.hidden.hidden_at)
				})}
			</p>
			<button type="submit" class="secondary">{m.unhide_listing()}</button>
		</form>
	{:else}
		<form method="POST" action="?/hide" use:enhance>
			<button type="submit" class="secondary">{m.hide_listing()}</button>
			<span class="muted small">{m.hide_listing_hint()}</span>
		</form>
	{/if}
	{#if form?.hideError}<p class="error" role="alert">{m.error_generic()}</p>{/if}
</section>

<MessageComposer
	context={{
		listing,
		names: data.memberNames,
		targetMoveIn: data.preferences.target_move_in
	}}
	templates={data.templates}
	links={data.links}
	status={data.status?.status ?? null}
	sources={listing.sources}
	sentSaved={Boolean(form && 'sentSaved' in form && form.sentSaved)}
	sentError={Boolean(form && 'sentError' in form && form.sentError)}
/>

{#if listing.images.length > 0}
	<div class="gallery">
		{#each listing.images as image (image)}
			<img src={image} alt="" loading="lazy" referrerpolicy="no-referrer" />
		{/each}
	</div>
{/if}

<section class="card">
	<div class="listing-top">
		<h2>{m.listing_score_title()}</h2>
		<span class="score big">{result.score}</span>
	</div>
	{#if result.hidden === 'over_budget'}
		<p class="warning">{m.listing_hidden_over_budget_long()}</p>
	{:else if result.overBudget}
		<p class="warning">{m.listing_over_budget_long()}</p>
	{/if}
	{#if result.hidden === 'too_far'}<p class="warning">{m.listing_hidden_too_far_long()}</p>{/if}
	<table class="breakdown">
		<thead>
			<tr>
				<th scope="col">{m.listing_factor()}</th>
				<th scope="col">{m.listing_factor_value()}</th>
				<th scope="col">{m.listing_factor_weight()}</th>
			</tr>
		</thead>
		<tbody>
			{#each result.factors as factor (factor.factor)}
				<tr class:muted={factor.weight === 0}>
					<th scope="row">
						{factorLabel[factor.factor]()}
						<span class="muted small">{factorHint[factor.factor]()}</span>
					</th>
					<td>
						<meter min="0" max="1" value={factor.value}></meter>
						{Math.round(factor.value * 100)}
						{#if factor.missing}<span class="badge muted">{m.listing_missing()}</span>{/if}
					</td>
					<td>{factor.weight}</td>
				</tr>
			{/each}
		</tbody>
	</table>
	<p class="muted small">{m.listing_score_explained()}</p>
</section>

<section class="card">
	<h2>{m.listing_facts_title()}</h2>
	<dl class="facts-list">
		<dt>{m.listing_field_rent()}</dt>
		<dd>{listing.rent_sek === null ? m.listing_unknown() : formatRent(listing.rent_sek)}</dd>
		{#if listing.utilities_sek !== null}
			<dt>{m.listing_field_utilities()}</dt>
			<dd>{formatRent(listing.utilities_sek)}</dd>
		{/if}
		<dt>{m.listing_field_type()}</dt>
		<dd>{typeLabel[listing.type]()}</dd>
		<dt>{m.listing_field_rooms()}</dt>
		<dd>{listing.rooms === null ? m.listing_unknown() : formatNumber(listing.rooms)}</dd>
		<dt>{m.listing_field_size()}</dt>
		<dd>
			{listing.size_m2 === null
				? m.listing_unknown()
				: m.listing_size({ size: formatNumber(listing.size_m2) })}
		</dd>
		<dt>{m.listing_field_contract()}</dt>
		<dd>{contractLabel[listing.contract_type]()}</dd>
		<dt>{m.listing_field_furnished()}</dt>
		<dd>{yesNo(listing.furnished)}</dd>
		<dt>{m.listing_field_balcony()}</dt>
		<dd>{yesNo(listing.balcony)}</dd>
		<dt>{m.listing_field_garden()}</dt>
		<dd>{yesNo(listing.garden)}</dd>
		<dt>{m.listing_field_build_year()}</dt>
		<dd>{listing.build_year ?? m.listing_unknown()}</dd>
		{#if listing.renovation_year}
			<dt>{m.listing_field_renovation_year()}</dt>
			<dd>{listing.renovation_year}</dd>
		{/if}
		<dt>{m.listing_field_available_from()}</dt>
		<dd>
			{listing.available_from ? formatDate(listing.available_from) : m.listing_unknown()}
			{#if listing.available_to}– {formatDate(listing.available_to)}{/if}
		</dd>
		{#if listing.closes_at}
			<dt>{m.listing_field_closes_at()}</dt>
			<dd>{formatDate(listing.closes_at)}</dd>
		{/if}
		{#if result.distanceKm !== null}
			<dt>{m.listing_field_distance()}</dt>
			<dd>{m.listing_distance({ km: formatNumber(result.distanceKm) })}</dd>
		{/if}
		<dt>{m.listing_field_first_seen()}</dt>
		<dd>{formatDate(listing.first_seen_at)}</dd>
	</dl>
</section>

<section class="card" aria-labelledby="cost-title">
	<h2 id="cost-title">{m.cost_title()}</h2>
	{#if cost}
		<table class="cost-table">
			<tbody>
				<tr>
					<th scope="row">{m.listing_field_rent()}</th>
					<td>{formatRent(cost.rent)}</td>
				</tr>
				{#each cost.lines as line (line.item)}
					<tr>
						<th scope="row">
							{costLabel[line.item]()}
							<span class="muted small">· {costBasis(line)}</span>
						</th>
						<td>{costAmount(line)}</td>
					</tr>
				{/each}
			</tbody>
			<tfoot>
				<tr>
					<th scope="row">{cost.incomplete ? m.cost_total_at_least() : m.cost_total()}</th>
					<td>{formatRent(cost.total)}</td>
				</tr>
			</tfoot>
		</table>
	{:else}
		<p class="muted">{m.cost_no_rent()}</p>
	{/if}
	{#if check && data.rentLimit !== null}
		<p class="cost-check">
			<RentCheckBadge {check} multiple={data.costs.incomeMultiple} />
			<span>
				{m.rent_check_detail({
					times: formatNumber(data.costs.incomeMultiple),
					limit: formatRent(data.rentLimit)
				})}
			</span>
		</p>
	{:else if data.rentLimit === null}
		<p class="muted small">
			{m.rent_check_no_income()}
			<a href={resolve('/(app)/finances')}>{m.rent_check_no_income_link()}</a>
		</p>
	{/if}
	<p class="muted small">
		{m.cost_explained()}
		<a href={resolve('/(app)/household/costs')}>{m.cost_edit_link()}</a>
	</p>
</section>

<section class="card" aria-labelledby="move-in-title">
	<h2 id="move-in-title">{m.move_in_title()}</h2>
	{#if moveIn}
		<p class="muted small">{m.move_in_intro()}</p>
		<table class="cost-table">
			<tbody>
				{#each moveIn.lines as line (line.item)}
					<tr>
						<th scope="row">
							{moveInLabel[line.item]()}
							<span class="muted small">· {moveInBasis(line)}</span>
						</th>
						<td>{line.amount === 0 ? '–' : formatAmount(line.amount)}</td>
					</tr>
				{/each}
			</tbody>
			<tfoot>
				<tr>
					<th scope="row">{m.move_in_total()}</th>
					<td>{formatAmount(moveIn.total)}</td>
				</tr>
			</tfoot>
		</table>
		{#if moveIn.refundable > 0}
			<p class="muted small">{m.move_in_refundable({ amount: formatAmount(moveIn.refundable) })}</p>
		{/if}
	{:else}
		<p class="muted">{m.move_in_no_rent()}</p>
	{/if}
	<p class="muted small">
		<a href={resolve('/(app)/household/costs')}>{m.move_in_edit_link()}</a>
	</p>
</section>

<section class="card">
	<h2>{m.listing_sources_title()}</h2>
	<ul>
		{#each listing.sources as source (source.source)}
			<li>
				{#if source.url}
					<a href={source.url} target="_blank" rel="noopener noreferrer external">
						{m.listing_open_at({ source: sourceText(source.source) })}
					</a>
				{:else}
					{sourceText(source.source)}
				{/if}
				{#if source.posted_at}
					<span class="muted">· {m.listing_posted({ date: formatDate(source.posted_at) })}</span>
				{/if}
			</li>
		{/each}
	</ul>
</section>

{#if listing.description}
	<section class="card">
		<h2>{m.listing_description_title()}</h2>
		<p class="description">{listing.description}</p>
	</section>
{/if}

<section class="card">
	<h2>{m.notes_title()}</h2>
	{#if data.notes.length === 0}
		<p class="muted">{m.notes_empty()}</p>
	{:else}
		<ul class="notes">
			{#each data.notes as note (note.id)}
				<li>
					<p class="note-body">{note.body}</p>
					<div class="muted small note-meta">
						{m.notes_by({
							who: memberName(note.author_id),
							date: formatDateTime(note.created_at, timeZone)
						})}
						{#if note.author_id === data.userId}
							<form
								method="POST"
								action="?/deleteNote"
								use:enhance
								onsubmit={confirmDeleteNote}
								class="inline"
							>
								<input type="hidden" name="id" value={note.id} />
								<button type="submit" class="link">{m.notes_delete()}</button>
							</form>
						{/if}
					</div>
				</li>
			{/each}
		</ul>
	{/if}
	{#if form?.noteDeleteError}<p class="error" role="alert">{m.error_generic()}</p>{/if}
	<form method="POST" action="?/note" use:enhance>
		<label>
			{m.notes_new()}
			<textarea name="body" rows="3" maxlength="5000" required></textarea>
		</label>
		<button type="submit">{m.notes_add()}</button>
		{#if form?.noteError}<p class="error" role="alert">{m.notes_invalid()}</p>{/if}
	</form>
</section>

{#if listing.created_by}
	<form method="POST" action="?/delete" use:enhance onsubmit={confirmDelete}>
		<button type="submit" class="danger">{m.listing_delete()}</button>
		{#if form?.deleteError}<p class="error" role="alert">{m.error_generic()}</p>{/if}
	</form>
{/if}
