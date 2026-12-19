<script lang="ts">
	import { resolve } from '$app/paths';
	import { inboxLabel, unreadBadge } from '#lib/notifications.ts';

	/**
	 * The doorbell in the header: opens the in-app notification list and
	 * carries the unread count. Self-contained, so it can move to another
	 * spot (a tab, a menu) without changing the list itself.
	 */
	let { unread, current = false }: { unread: number; current?: boolean } = $props();

	const badge = $derived(unreadBadge(unread));
</script>

<a
	class="inbox-link"
	href={resolve('/(app)/notifications')}
	aria-label={inboxLabel(unread)}
	aria-current={current ? 'page' : undefined}
	data-unread={badge ? '' : undefined}
>
	<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false">
		<!-- A doorbell: the bell, its clapper and the bracket it hangs from. -->
		<path
			d="M12 3.5v1.25M6.5 16.5V11a5.5 5.5 0 0 1 11 0v5.5l1.5 1.75H5l1.5-1.75Z"
			fill="none"
			stroke="currentColor"
			stroke-width="1.75"
			stroke-linejoin="round"
			stroke-linecap="round"
		/>
		<path
			d="M10 20.25a2 2 0 0 0 4 0"
			fill="none"
			stroke="currentColor"
			stroke-width="1.75"
			stroke-linecap="round"
		/>
	</svg>
	{#if badge}<span class="inbox-count" aria-hidden="true">{badge}</span>{/if}
</a>
