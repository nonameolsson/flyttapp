<script lang="ts">
	// The comparison row when it is opened (spec 7.2): the two figures, what
	// they do and do not say, the household's own homes like this one, and what
	// the median rests on.
	import { resolve } from '$app/paths';
	import { formatNumber, listingName } from '#lib/listings/labels.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { FEW_HOMES, MIN_HOMES, type RentAnswer } from '#lib/rent-comparison.ts';
	import type { ListingType } from '#lib/supabase/database.types.ts';
	import type { PageData } from './$types';

	// SCB's page about the statistics, in the reader's language.
	const SCB_URL = {
		sv: 'https://www.scb.se/hitta-statistik/statistik-efter-amne/boende-bebyggelse-och-mark/bostader-och-boende/hyror-i-bostadslagenheter/',
		en: 'https://www.scb.se/bo0406-en'
	};

	let {
		answer,
		similar,
		type,
		onrules
	}: {
		answer: RentAnswer;
		similar: PageData['similarHomes'];
		/** Theirs as well: the similar homes are all of this home's type. */
		type: ListingType;
		/** Opens the second-hand rules further down. */
		onrules: (event: MouseEvent) => void;
	} = $props();

	const contractPhrase = {
		first_hand: m.rent_compare_contract_first_hand,
		second_hand: m.rent_compare_contract_second_hand
	};
	const typeWord = {
		apartment: m.rent_compare_type_apartment,
		house: m.rent_compare_type_house,
		room: m.rent_compare_type_room
	};

	let basis = $derived.by(() => {
		if (answer.state !== 'compared') return '';
		const [min, max] = answer.sizes.map(formatNumber);
		const sizes = answer.rooms
			? m.rent_compare_sizes_rooms({
					min,
					max,
					roomsMin: formatNumber(answer.rooms[0]),
					roomsMax: formatNumber(answer.rooms[1])
				})
			: m.rent_compare_sizes({ min, max });
		return m.rent_compare_basis({
			count: formatNumber(answer.homes),
			place: answer.place,
			type: typeWord[answer.type](),
			contract: contractPhrase[answer.contract](),
			sizes
		});
	});

	function figures(home: PageData['similarHomes'][number]): string {
		const size = Number(home.size_m2);
		return [
			home.rooms === null
				? null
				: m.rent_compare_own_rooms({ rooms: formatNumber(Number(home.rooms)) }),
			`${formatNumber(size)} m²`,
			m.rent_compare_per_m2({ amount: formatNumber(Math.round(home.rent_sek / size)) }),
			home.removed_at ? m.rent_compare_gone() : null
		]
			.filter(Boolean)
			.join(' · ');
	}
</script>

<div class="compare">
	{#if answer.state === 'few' && answer.scb}
		{@const scb = answer.scb}
		<table class="cost-table">
			<tbody>
				<tr>
					<th scope="row">{m.rent_compare_this()}</th>
					<td>{m.rent_compare_per_m2({ amount: formatNumber(scb.perM2) })}</td>
				</tr>
				<tr>
					<th scope="row">{m.rent_compare_scb_median({ place: answer.place })}</th>
					<td>
						{m.rent_compare_scb_figure({
							amount: formatNumber(scb.median),
							margin: formatNumber(scb.margin)
						})}
					</td>
				</tr>
			</tbody>
		</table>

		<p>{m.rent_compare_scb_verdict()}</p>
		<p>{m.rent_compare_scb_included()}</p>
		{#if scb.contract === 'second_hand'}
			<p class="sublet">{m.rent_compare_scb_sublet()}</p>
			<a class="rules-link" href="#money" onclick={onrules}>{m.rent_compare_sublet_link()}</a>
		{/if}

		<p class="muted basis">{m.rent_compare_scb_basis({ year: String(scb.year) })}</p>
		<p class="muted basis">{m.rent_compare_scb_few({ min: MIN_HOMES })}</p>
		<a class="small" href={SCB_URL[getLocale()]} target="_blank" rel="noopener noreferrer external">
			{m.rent_compare_scb_link()} <span aria-hidden="true">↗</span>
			<span class="visually-hidden">{m.rent_compare_scb_new_tab()}</span>
		</a>
	{:else if answer.state === 'few'}
		<p>{m.rent_compare_few_detail({ min: MIN_HOMES, place: answer.place })}</p>
	{:else if answer.state === 'error'}
		<p>{m.rent_compare_error_detail()}</p>
	{:else}
		<table class="cost-table">
			<tbody>
				<tr>
					<th scope="row">{m.rent_compare_this()}</th>
					<td>{m.rent_compare_per_m2({ amount: formatNumber(answer.perM2) })}</td>
				</tr>
				<tr>
					<th scope="row">{m.rent_compare_median()}</th>
					<td>{m.rent_compare_per_m2({ amount: formatNumber(answer.median) })}</td>
				</tr>
			</tbody>
		</table>

		{#if answer.contract === 'second_hand'}
			<p class="sublet">{m.rent_compare_sublet()}</p>
			<a class="rules-link" href="#money" onclick={onrules}>{m.rent_compare_sublet_link()}</a>
		{/if}
		{#if answer.unusuallyLow}
			<p class="warning">{m.rent_compare_low()}</p>
		{/if}

		<p>
			{m.rent_compare_at_median({
				size: formatNumber(answer.size),
				atMedian: formatNumber(answer.atMedian),
				rent: formatNumber(answer.rent)
			})}
			{m.rent_compare_spread({
				low: formatNumber(answer.low),
				high: formatNumber(answer.high)
			})}
			{#if answer.homes < FEW_HOMES}{m.rent_compare_few_homes()}{/if}
		</p>

		{#if similar.length > 0}
			<h4>{m.rent_compare_own_title()}</h4>
			<ul>
				{#each similar as home (home.id)}
					<li>
						<a href={resolve('/(app)/listings/[id]', { id: home.id })}>
							<span class="name">{listingName({ ...home, type })}</span>
							<span class="muted">{figures(home)}</span>
						</a>
					</li>
				{/each}
			</ul>
		{/if}

		<p class="muted basis">{basis} {m.rent_compare_period()}</p>
		<p class="muted basis">{m.rent_compare_note()}</p>
	{/if}
</div>

<style>
	.compare {
		container-type: inline-size;
		font-size: 0.875rem;
	}

	/* A line stays short enough to read on a wide screen. */
	p {
		max-width: 65ch;
		margin: 0.6rem 0 0;
	}

	.compare > p:first-child {
		margin-top: 0;
	}

	table {
		font-size: 1rem;
	}

	h4 {
		margin: 1rem 0 0;
		font-size: 1rem;
	}

	ul {
		margin: 0;
		padding: 0;
		list-style: none;
	}

	li + li {
		border-top: 1px solid var(--color-border);
	}

	/* A link has a row of its own, tall enough for a thumb. */
	a {
		display: block;
		padding-block: 0.75rem;
		overflow-wrap: anywhere;
	}

	li a {
		text-decoration: none;
	}

	li span {
		display: block;
	}

	.name {
		text-decoration: underline;
	}

	/* Enlarged text: the rent per m² goes under its name instead. */
	@container (max-width: 13rem) {
		/* A long word breaks at a hyphen, not anywhere. */
		p {
			hyphens: auto;
		}

		th,
		td {
			display: block;
		}

		th {
			padding-bottom: 0;
			border-bottom: none;
			overflow-wrap: anywhere;
			hyphens: auto;
		}

		td {
			text-align: left;
			/* The unit wraps rather than running out of the card. */
			white-space: normal;
		}
	}
</style>
