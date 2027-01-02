<script lang="ts">
	// The day itself, for a friend on their way (spec 7.19, issue #456): what is next, the way
	// there, whether they are late and where the van is.
	import { iBring } from '#lib/bring.ts';
	import { directionsUrl, partName, partWhen, partWhere, type AnsweredPart } from '#lib/invite.ts';
	import LateForm from './LateForm.svelte';
	import { weatherOf } from '#lib/forecast.ts';
	import WeatherLine from '#lib/helpers/WeatherLine.svelte';
	import WeatherSource from './WeatherSource.svelte';
	import PartAddresses from './PartAddresses.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import type { Language, MoveBring } from '#lib/supabase/database.types.ts';

	let {
		part,
		then,
		bring,
		van,
		today,
		time,
		locale,
		onsent,
		onrefused
	}: {
		part: AnsweredPart;
		/** What they help with after it, the same day. */
		then: AnsweredPart | null;
		bring: MoveBring | undefined;
		van: string | null;
		today: string;
		/** The clock where the move is, "08:30". */
		time: string;
		locale: Language;
		/** The page has the server's new answer. */
		onsent?: () => void;
		/** The plan is no longer what the page shows. */
		onrefused?: () => Promise<void>;
	} = $props();

	const options = $derived({ locale });
	const jobs = $derived((part.jobs ?? []).filter(({ mine }) => mine));
	const brings = $derived(bring ? iBring(bring, locale) : []);
	const says = (one: AnsweredPart) =>
		[partWhen(one, today, locale), partWhere(one, locale)].filter(Boolean).join(' · ');
</script>

<section class="day card" aria-labelledby="day-part">
	<h2 id="day-part">{partName(part, locale)}</h2>
	<p>{says(part)}</p>
	{#if weatherOf(part)}<p>
			<WeatherLine {part} {locale} beside={part.kind === 'trip' ? null : part.town} />
		</p>{/if}
	{#each part.addresses as address, i (i)}
		{@const text = [address.street, address.town].filter(Boolean).join(', ')}
		<div class="to">
			<p>
				<strong>{text}</strong>
				{#if address.parking}
					<br />{m.invite_address_parking({ where: address.parking }, options)}
				{/if}
			</p>
			<!-- eslint-disable svelte/no-navigation-without-resolve -- a maps app -->
			<a
				class="button secondary"
				href={directionsUrl(address)}
				target="_blank"
				rel="noreferrer"
				aria-label={m.day_page_directions_to({ address: text }, options)}
			>
				{m.day_page_directions({}, options)}
			</a>
		</div>
	{/each}
	{#if jobs.length > 0}
		<p>{m.invite_jobs_of({ jobs: jobs.map(({ name }) => name).join(', ') }, options)}</p>
	{/if}
	{#if brings.length > 0}
		<p>{m.bring_page_mine({ things: brings.join(', ') }, options)}</p>
	{/if}
	{#if van}
		<p>
			<a class="tap" href={van} target="_blank" rel="noreferrer">{m.day_page_van({}, options)}</a>
		</p>
	{/if}
	<!-- eslint-enable svelte/no-navigation-without-resolve -->
	<LateForm {part} title={m.late_page_title({}, options)} {time} {locale} {onsent} {onrefused} />
	<p class="muted small">{m.day_page_share({}, options)}</p>
	{#if then}
		<p>{m.day_page_then({ what: `${partName(then, locale)}, ${says(then)}` }, options)}</p>
		{#if weatherOf(then)}<p>
				<WeatherLine part={then} {locale} beside={then.kind === 'trip' ? null : then.town} />
			</p>{/if}
		<PartAddresses addresses={then.addresses} {locale} />
		<!-- Whoever is late for now may be in time for the next, or the other way around. -->
		{#if then.late?.open}
			{@const title = m.late_page_title_for({ part: partName(then, locale) }, options)}
			<details open={then.late.to ? true : undefined}>
				<summary>{title}</summary>
				<LateForm part={then} {title} folded {time} {locale} {onsent} {onrefused} />
			</details>
		{/if}
	{/if}
	<WeatherSource parts={then ? [part, then] : [part]} {locale} />
</section>

<style>
	.day {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 0.5rem;
		margin-block: 0 1.5rem;
	}

	/* After the rooms, when a label was scanned. */
	.day:not(:first-child) {
		margin-top: 1.5rem;
	}

	summary {
		min-height: 2.75rem;
		padding-block: 0.6rem;
	}

	.day > :global(*),
	.day p {
		margin: 0;
	}

	.to {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0.35rem 1rem;
	}

	/* A word in a button is never split, also with large text. */
	.button {
		max-width: 100%;
		padding-inline: min(0.85rem, 4vw);
		overflow-wrap: normal;
		hyphens: manual;
	}

	.to p {
		flex: 1 1 13rem;
	}
</style>
