<script lang="ts">
	// Which rent rule applies to a second-hand home (spec 7.2): the two cases
	// in short, and who decides. No verdict about this home's rent. Checked
	// against the laws on 2026-12-22; read them again before changing the text.
	import { m } from '#lib/paraglide/messages.js';

	const LINKS = [
		{
			href: 'https://www.domstol.se/amnen/hyra-bostadsratt-och-arrende/hyra-av-bostad-och-lokal/hyra-i-andra-hand/skalig-hyra-vid-uthyrning-av-bostad/',
			label: m.rent_rules_link_tribunal
		},
		{ href: 'https://lagen.nu/1970:994#K12P55', label: m.rent_rules_link_sublet_law },
		{ href: 'https://lagen.nu/2026:772', label: m.rent_rules_link_owner_law }
	];
</script>

<h4>{m.rent_rules_sublet_title()}</h4>
<p>{m.rent_rules_sublet_text()}</p>
<p>{m.rent_rules_sublet_back()}</p>

<h4>{m.rent_rules_owner_title()}</h4>
<p>{m.rent_rules_owner_text()}</p>
<p>{m.rent_rules_owner_except()}</p>

<p class="muted small">{m.rent_rules_disclaimer()}</p>
<ul class="small">
	{#each LINKS as link (link.href)}
		<li>
			<a href={link.href} target="_blank" rel="noopener noreferrer external">
				{link.label()}
			</a>
		</li>
	{/each}
</ul>

<style>
	h4 {
		margin: 0;
		font-size: 1rem;
	}

	h4 + p {
		margin-top: 0.25rem;
	}

	p + h4 {
		margin-top: 1rem;
	}

	ul {
		margin: 0;
		padding: 0;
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
</style>
