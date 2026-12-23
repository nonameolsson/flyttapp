<script lang="ts">
	// Which rent rule applies to a second-hand home (spec 7.2): the question to
	// ask, the two cases in short lines, and who decides. No verdict about this
	// home's rent. Checked against the laws on CHECKED; read them again before
	// changing the text, and move the date.
	import { formatDateInWords } from '#lib/listings/labels.ts';
	import { m } from '#lib/paraglide/messages.js';

	const CHECKED = '2026-12-22';

	/** `unknown`: the ad says no contract type. `compared`: the page has a comparison. */
	let { unknown, compared }: { unknown: boolean; compared: boolean } = $props();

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
	<p><strong>{m.rent_rules_ask()}</strong></p>

	{#each CASES as rule (rule.title)}
		<h4>{rule.title()}</h4>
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

	h4 {
		text-wrap: balance;
		margin: 1rem 0 0.25rem;
		font-size: 1rem;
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

	.links + p {
		margin-top: 0.6rem;
	}

	p:last-child {
		margin-bottom: 0;
	}
</style>
