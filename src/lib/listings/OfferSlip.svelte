<script lang="ts">
	// An offer waiting for an answer, at the top of the feed in every view (spec
	// 7.3): its day must not depend on which view is open.
	import { resolve } from '$app/paths';
	import { answerState, offerDayText } from '#lib/listings/labels.ts';
	import { m } from '#lib/paraglide/messages.js';

	type Offer = { id: string; name: string; answerBy: string | null };

	let { offers, timeZone, now }: { offers: Offer[]; timeZone: string; now: Date } = $props();
</script>

{#if offers.length > 0}
	<section class="offer-slip" aria-labelledby="offer-slip-title">
		<h2 id="offer-slip-title">
			{offers.length === 1
				? m.offer_slip_title()
				: m.offer_slip_title_many({ count: offers.length })}
		</h2>
		<ul>
			{#each offers as { id, name, answerBy } (id)}
				<li>
					<p class="name">{name}</p>
					<p
						class="day"
						class:pressing={answerBy !== null && answerState(answerBy, timeZone, now) !== 'later'}
					>
						{answerBy ? offerDayText(answerBy, timeZone, now) : m.offer_slip_no_day()}
					</p>
					<a class="button secondary" href={resolve('/(app)/listings/[id]', { id })}>
						{m.offer_slip_open()}<span class="visually-hidden">: {name}</span>
					</a>
				</li>
			{/each}
		</ul>
	</section>
{/if}

<style>
	.offer-slip {
		margin-bottom: 0.75rem;
		padding: 0.75rem;
		background: var(--color-surface);
		border: 1px solid var(--color-keyline);
		border-radius: var(--radius);
		overflow-wrap: anywhere;
	}

	h2,
	p {
		margin: 0 0 0.35rem;
	}

	ul {
		margin: 0;
		padding: 0;
		list-style: none;
		display: grid;
		gap: 0.75rem;
	}

	.name {
		font-weight: 700;
	}

	.pressing {
		color: var(--color-error);
		font-weight: 700;
	}
</style>
