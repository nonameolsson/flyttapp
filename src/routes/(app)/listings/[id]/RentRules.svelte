<script lang="ts">
	// The rules for a second-hand home: who has to agree to it (spec 7.3), and
	// which rent rule applies (spec 7.2): the question to ask, the two cases in
	// short lines, and who decides. No verdict about this home or its rent.
	// Checked against the laws on CHECKED (who has to agree on 2026-12-24; the
	// older date is the one shown). Read them again before changing the text, and
	// move the date.
	import type { Snippet } from 'svelte';

	import { formatDateInWords } from '#lib/listings/labels.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { ListingType } from '#lib/supabase/database.types.ts';

	const CHECKED = '2026-12-22';

	/** `unknown`: the ad says no contract type. `compared`: the page has a comparison. */
	let {
		unknown,
		compared,
		type,
		back
	}: {
		unknown: boolean;
		compared: boolean;
		type: ListingType;
		/** The way back from a rule, for whoever was sent to it. */
		back?: Snippet<['consent' | 'rent']>;
	} = $props();

	const RENTED = {
		line: m.sublet_who_rented,
		href: 'https://lagen.nu/1970:994#K12P39',
		label: m.sublet_link_rented
	};
	const ASSOCIATION = {
		line: m.sublet_who_association,
		href: 'https://lagen.nu/1991:614#K7P10',
		label: m.sublet_link_association
	};
	const OWNED = {
		line: m.sublet_who_owned,
		href: 'https://lagen.nu/2026:772',
		label: m.sublet_link_owner
	};
	// A house is most often its owner's own.
	let consents = $derived(
		type === 'house' ? [OWNED, RENTED, ASSOCIATION] : [RENTED, ASSOCIATION, OWNED]
	);

	const CASES = [
		{
			title: m.rent_rules_sublet_title,
			lines: [
				m.rent_rules_sublet_cap,
				m.rent_rules_sublet_room,
				m.rent_rules_sublet_back,
				m.rent_rules_sublet_lower
			],
			links: [
				{
					href: 'https://www.domstol.se/amnen/hyra-bostadsratt-och-arrende/hyra-av-bostad-och-lokal/hyra-i-andra-hand/skalig-hyra-vid-uthyrning-av-bostad/',
					label: m.rent_rules_link_tribunal
				},
				{ href: 'https://lagen.nu/1970:994#K12P55', label: m.rent_rules_link_sublet_law }
			]
		},
		{
			title: m.rent_rules_owner_title,
			lines: [m.rent_rules_owner_text, m.rent_rules_owner_except],
			links: [{ href: 'https://lagen.nu/2026:772', label: m.rent_rules_link_owner_law }]
		}
	];
</script>

<div class="rules">
	{#if unknown}
		<p class="muted">{m.rent_rules_unknown()}</p>
	{/if}

	<h4 data-rule="consent" tabindex="-1">{m.sublet_who()}</h4>
	{@render back?.('consent')}
	<ul class="lines">
		{#each consents as consent (consent.href)}
			<li>
				{consent.line()}
				<a
					class="inline small"
					href={consent.href}
					target="_blank"
					rel="noopener noreferrer external"
				>
					{consent.label()} ↗
				</a>
			</li>
		{/each}
	</ul>

	<h4 data-rule="rent" tabindex="-1">{m.rent_rules_rent_title()}</h4>
	{@render back?.('rent')}
	<p>{m.rent_rules_ask()}</p>

	{#each CASES as rule (rule.title)}
		<h5>{rule.title()}</h5>
		<ul class="lines">
			{#each rule.lines as line (line)}
				<li>{line()}</li>
			{/each}
		</ul>
		<ul class="links small">
			{#each rule.links as link (link.href)}
				<li>
					<a href={link.href} target="_blank" rel="noopener noreferrer external">
						{link.label()} ↗
					</a>
				</li>
			{/each}
		</ul>
	{/each}

	<p class="muted small">
		{m.rent_rules_disclaimer()}
		{#if compared}{m.rent_rules_not_ours()}{/if}
		{m.rent_rules_checked({ date: formatDateInWords(CHECKED) })}
	</p>
</div>

<style>
	/* A line stays short enough to read on a wide screen. */
	.rules {
		max-width: 65ch;
	}

	p {
		margin: 0 0 0.6rem;
	}

	p,
	li {
		text-wrap: pretty;
	}

	h4,
	h5 {
		text-wrap: balance;
		margin: 1rem 0 0.25rem;
		font-size: 1rem;
	}

	h4 {
		margin-top: 1.5rem;
		font-size: 1.1rem;
	}

	h4:first-child {
		margin-top: 0;
	}

	ul {
		margin: 0;
		padding: 0;
	}

	.lines {
		padding-left: 1.1rem;
	}

	.lines li + li {
		margin-top: 0.4rem;
	}

	.links {
		list-style: none;
	}

	/* Each link has a row of its own, tall enough for a thumb (`.tap` links
	   stacked like this overlap). With large text a long law name may break. */
	a {
		display: block;
		padding-block: 0.75rem;
		overflow-wrap: anywhere;
		hyphens: auto;
	}

	/* The law a line rests on, in the line itself. */
	a.inline {
		display: inline;
		padding: 0;
	}

	.links + p {
		margin-top: 0.6rem;
	}

	p:last-child {
		margin-bottom: 0;
	}
</style>
