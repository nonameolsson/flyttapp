<script lang="ts">
	// The slip on Hitta and På gång around a viewing (issue #193, spec 7.15): from an hour
	// before to three hours after, a button to the checklist. With the member's
	// yes the list also opens by itself on arrival: the position is compared
	// here in the browser and never sent or stored.
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { formatTime, listingName } from '#lib/listings/labels.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { hasArrived, isViewingTime, keptViewings } from '#lib/viewing.ts';
	import { keptPhotos } from '#lib/viewing/kept-photos.ts';
	import type { UpcomingViewing } from '#lib/server/viewing.ts';

	let {
		viewings,
		userId,
		timeZone
	}: { viewings: UpcomingViewing[]; userId: string; timeZone: string } = $props();

	const ON_KEY = 'flyttapp:viewing-position';
	const OPENED_KEY = 'flyttapp:viewing-opened';

	let now = $state(Date.now());
	/** The listings with changes this device has not sent. */
	let changes = $state<string[]>([]);
	let pictures = $state<string[]>([]);
	/** Those whose photos the listing had no room for. */
	let full = $state<string[]>([]);
	let unsaved = $derived([...changes, ...pictures]);
	let position = $state<'off' | 'on' | 'denied'>('off');
	let supported = $state(false);
	let current = $derived(viewings.filter((viewing) => isViewingTime(viewing.viewingAt, now)));
	let elsewhere = $derived(unsaved.find((id) => !current.some((viewing) => viewing.id === id)));
	let withPosition = $derived(current.filter(({ lat, lng }) => lat !== null && lng !== null));

	/** What waits for a viewing, in the words of what it is. */
	function what(id: string): string {
		if (!pictures.includes(id)) return m.viewing_slip_changes();
		return changes.includes(id) ? m.viewing_slip_changes_and_photos() : m.viewing_slip_photos();
	}

	onMount(() => {
		const look = () => {
			now = Date.now();
			try {
				changes = keptViewings(localStorage, userId);
			} catch {
				// Storage off: nothing was kept.
			}
			void keptPhotos(userId)
				.then((kept) => {
					pictures = kept.map(({ listingId }) => listingId);
					full = kept.filter((photo) => photo.full).map(({ listingId }) => listingId);
				})
				.catch(() => {});
		};
		look();
		// Often enough that a change sent as the checklist was left is not
		// called unsaved for long.
		const clock = setInterval(look, 3_000);
		supported = 'geolocation' in navigator;
		void resume();
		return () => clearInterval(clock);
	});

	/** Goes on where the member said yes before, only when the browser will not ask again. */
	async function resume() {
		try {
			if (localStorage.getItem(ON_KEY) !== '1') return;
			const permission = await navigator.permissions.query({ name: 'geolocation' });
			if (permission.state === 'granted') position = 'on';
		} catch {
			// No answer without asking: the button is there.
		}
	}

	function remember(on: boolean) {
		position = on ? 'on' : 'off';
		try {
			if (on) localStorage.setItem(ON_KEY, '1');
			else localStorage.removeItem(ON_KEY);
		} catch {
			// Private mode: for this visit only.
		}
	}

	/** Only from the two lists: never out of a page the member is reading or writing on. */
	const onTab = (routeId: string | null) => routeId === '/(app)' || routeId === '/(app)/ongoing';

	/** Once per viewing: the way back to the feed must not bounce. */
	function firstArrival(viewing: UpcomingViewing): boolean {
		const mark = `${viewing.id} ${viewing.viewingAt}`;
		try {
			if (sessionStorage.getItem(OPENED_KEY) === mark) return false;
			sessionStorage.setItem(OPENED_KEY, mark);
			return true;
		} catch {
			return false;
		}
	}

	// Follows the position only while a viewing is on and the member has said yes.
	let watching = $derived(position === 'on' && withPosition.length > 0);
	$effect(() => {
		if (!watching) return;
		const watch = navigator.geolocation.watchPosition(
			({ coords }) => {
				const here = {
					lat: coords.latitude,
					lng: coords.longitude,
					accuracy: coords.accuracy
				};
				const home = withPosition.find((viewing) => hasArrived(here, viewing));
				if (home && onTab(page.route.id) && firstArrival(home))
					void goto(resolve('/(app)/listings/[id]/viewing', { id: home.id }));
			},
			(problem) => {
				if (problem.code !== problem.PERMISSION_DENIED) return;
				remember(false);
				position = 'denied';
			},
			{ enableHighAccuracy: true, maximumAge: 15_000 }
		);
		return () => navigator.geolocation.clearWatch(watch);
	});
</script>

{#if current.length > 0}
	<section class="viewing-slip" aria-label={m.viewing_title()}>
		{#each current as viewing (viewing.id)}
			<div class="viewing">
				<p class="title">{m.viewing_slip_now({ address: listingName(viewing) })}</p>
				<p class="time">{m.viewing_slip_time({ time: formatTime(viewing.viewingAt, timeZone) })}</p>
				{#if unsaved.includes(viewing.id)}
					<p class="warning" role="status">
						{full.includes(viewing.id)
							? m.viewing_slip_full()
							: m.viewing_slip_unsaved_here({ what: what(viewing.id) })}
					</p>
				{/if}
				<a class="button" href={resolve('/(app)/listings/[id]/viewing', { id: viewing.id })}>
					{m.viewing_open()}
				</a>
			</div>
		{/each}
		{#if supported && withPosition.length > 0}
			<div class="position">
				{#if position === 'on'}
					<p class="small" role="status">
						{m.viewing_position_waiting()}
						<button type="button" class="link tap" onclick={() => remember(false)}>
							{m.viewing_position_off()}
						</button>
					</p>
				{:else if position === 'denied'}
					<p class="small" role="status">{m.viewing_position_denied()}</p>
				{:else}
					<p class="small">{m.viewing_position_why()}</p>
					<button type="button" class="secondary" onclick={() => remember(true)}>
						{m.viewing_position_on()}
					</button>
				{/if}
			</div>
		{/if}
	</section>
{/if}

{#if elsewhere}
	<p class="warning" role="status">
		{full.includes(elsewhere)
			? m.viewing_slip_full()
			: m.viewing_slip_unsaved({ what: what(elsewhere) })}
		<a class="tap" href={resolve('/(app)/listings/[id]/viewing', { id: elsewhere })}>
			{m.viewing_slip_unsaved_open()}
		</a>
	</p>
{/if}

<style>
	.viewing-slip {
		margin-bottom: 0.75rem;
		background: var(--color-surface);
		border: 1px solid var(--color-keyline);
		border-radius: var(--radius);
	}

	.viewing,
	.position {
		padding: 0.75rem;
	}

	.viewing + .viewing,
	.position {
		border-top: 2px dashed var(--color-keyline);
	}

	p {
		margin: 0 0 0.5rem;
	}

	.position p:last-child {
		margin: 0;
	}

	.title {
		margin: 0;
		font-family: var(--font-label);
		font-size: 1.2rem;
		font-weight: 700;
		letter-spacing: 0.03em;
		line-height: 1.2;
		overflow-wrap: anywhere;
	}

	.time {
		font-family: var(--font-carbon);
		font-weight: 700;
		color: var(--color-carbon);
	}

	.warning {
		margin: 0 0 0.75rem;
	}
</style>
