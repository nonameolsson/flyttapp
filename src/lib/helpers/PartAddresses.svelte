<script lang="ts">
	// Where a part of the move is, once the household lets this friend see it (spec 7.19).
	import { addressUrl } from '#lib/invite.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { Language, MovePartAddress } from '#lib/supabase/database.types.ts';

	let { addresses, locale }: { addresses: readonly MovePartAddress[]; locale: Language } = $props();
	const options = $derived({ locale });
	/** A trip has where it starts and where it ends. */
	const label = (i: number) =>
		addresses.length < 2
			? ''
			: `${i === 0 ? m.invite_address_from({}, options) : m.invite_address_to({}, options)} `;
</script>

{#each addresses as address, i (i)}
	<p class="address">
		<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- a maps app -->
		<a class="tap" href={addressUrl(address)} target="_blank" rel="noreferrer">
			{label(i)}{[address.street, address.town].filter(Boolean).join(', ')}<span
				class="visually-hidden"
			>
				, {m.invite_address_map({}, options)}
			</span>
		</a>
		{#if address.parking}
			<br />{m.invite_address_parking({ where: address.parking }, options)}
		{/if}
	</p>
{/each}

<style>
	.address {
		margin: 0;
	}
</style>
