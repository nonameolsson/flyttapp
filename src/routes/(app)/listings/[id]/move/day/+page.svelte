<script lang="ts">
	import { browser } from '$app/env';
	import { addressRule } from '#lib/invite.ts';
	import { unread } from '#lib/notifications/unread.svelte.ts';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { todayIn } from '#lib/queues.ts';
	import type { MovePartKind } from '#lib/supabase/database.types.ts';
	import DayPage from './DayPage.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	/** Flytten is about this home, and holds its plan. */
	const inTab = $derived((browser ? unread.move : data.move)?.id === data.listing.id);
	/** When friends see an address that is written here. */
	const rule = (part: { id?: string; kind: MovePartKind; day: string }) =>
		addressRule(
			data.invite,
			part.day,
			[...data.day.parts.filter(({ id }) => id !== part.id), part],
			todayIn(data.timeZone),
			getLocale()
		);
</script>

<!-- The page itself is a component, as it also opens from the phone without reception
     (src/lib/no-page/NoPage.svelte). -->
<DayPage
	{data}
	{form}
	{inTab}
	town={data.town}
	addressRule={rule}
	addressesShow={data.invite.show_addresses !== 'never'}
/>
