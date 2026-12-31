<script lang="ts">
	import { onMount } from 'svelte';
	import { PUBLIC_VAPID_PUBLIC_KEY } from '$app/env/public';
	import { resolve } from '$app/paths';
	import type { AnswerRow } from '#lib/answer-rows.ts';
	import AnswerRows from '#lib/AnswerRows.svelte';
	import { unseenLabel } from '#lib/changelog/pages.ts';
	import { whatsNew } from '#lib/changelog/seen.svelte.ts';
	import { unbroken } from '#lib/listings/labels.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { formatQueueDate } from '#lib/queues.ts';
	import { pushStatus, type PushStatus } from '#lib/push/client.ts';
	import { themeLabel } from '#lib/theme/labels.ts';
	import { themeOrDefault, type Theme } from '#lib/theme/theme.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	// What only this device knows: whether it gets notifications, and its colours.
	let push = $state<PushStatus | null>(null);
	let theme = $state<Theme | null>(null);
	onMount(async () => {
		theme = themeOrDefault(document.documentElement.dataset.theme);
		push = (await pushStatus(PUBLIC_VAPID_PUBLIC_KEY)).status;
	});
	/** On for the account, but this phone or computer stays silent. */
	let silentHere = $derived(push !== null && !['on', 'unknown', 'not_configured'].includes(push));
	let device = $derived(
		theme && push !== null && push !== 'unknown' && push !== 'not_configured'
			? [themeLabel[theme](), push === 'on' ? m.us_device_push_on() : m.us_device_push_off()].join(
					' · '
				)
			: m.us_device()
	);

	let queues = $derived.by((): Pick<AnswerRow, 'answer' | 'late'> => {
		if (data.renewal) {
			const date = unbroken(formatQueueDate(data.renewal.on, getLocale()));
			return data.renewal.state === 'overdue'
				? { answer: m.queue_renew_overdue({ date }), late: true }
				: { answer: m.queue_renew_soon({ date }) };
		}
		if (data.queues === null) return { answer: '' };
		return {
			answer:
				data.queues === 0
					? m.us_queues_none()
					: data.queues === 1
						? m.us_queues_one()
						: m.us_queues({ count: data.queues })
		};
	});

	let groups = $derived<{ title: string; rows: AnswerRow[] }[]>([
		{
			title: m.us_group_landlord(),
			rows: [
				{
					href: resolve('/(app)/finances'),
					label: m.finances_nav_about(),
					answer: data.readiness ? m.us_ready(data.readiness) : ''
				},
				{
					href: resolve('/(app)/finances/summary'),
					label: m.finances_nav_application(),
					answer: m.us_application()
				}
			]
		},
		{
			title: m.us_group_counted(),
			rows: [
				{
					href: resolve('/(app)/us/furniture'),
					label: m.furniture_title(),
					answer:
						data.furniture === null
							? ''
							: data.furniture === 0
								? m.us_furniture_none()
								: data.furniture === 1
									? m.us_furniture_one()
									: m.us_furniture({ count: data.furniture })
				},
				{
					href: resolve('/(app)/search/places'),
					label: m.search_nav_places(),
					answer:
						data.places === null
							? ''
							: data.places === 0
								? m.us_places_none()
								: data.places === 1
									? m.us_places_one()
									: m.us_places({ count: data.places })
				},
				{ href: resolve('/(app)/search/queues'), label: m.search_nav_queues(), ...queues }
			]
		},
		{
			title: m.us_group_app(),
			rows: [
				{
					href: resolve('/(app)/settings/household'),
					label: m.settings_nav_household(),
					answer: [
						new Intl.ListFormat(getLocale()).format(data.members),
						data.waiting > 0 ? m.us_waiting() : ''
					]
						.filter(Boolean)
						.join(' · ')
				},
				{
					href: resolve('/(app)/settings'),
					label: m.settings_nav_alerts(),
					answer: !data.alerts
						? ''
						: data.alerts.paused
							? m.us_alerts_off()
							: silentHere
								? m.us_alerts_not_here()
								: data.alerts.digestOnly
									? m.us_alerts_digest()
									: m.us_alerts_on(),
					late: data.alerts !== null && !data.alerts.paused && silentHere
				},
				{
					href: resolve('/(app)/settings/device'),
					label: m.device_title(),
					answer: device
				},
				{
					href: resolve('/(app)/settings/account'),
					label: m.settings_nav_account(),
					answer: m.us_account()
				},
				{
					href: resolve('/(app)/settings/changelog'),
					label: m.settings_nav_changelog(),
					answer:
						whatsNew.count > 0
							? unseenLabel(whatsNew.count)
							: data.latestNews && m.us_changelog({ name: data.latestNews }),
					fresh: whatsNew.count > 0
				},
				// Only admins see it; the page itself checks again.
				...(data.isAdmin
					? [{ href: resolve('/(app)/admin'), label: m.nav_admin(), answer: m.us_admin() }]
					: [])
			]
		}
	]);
</script>

<svelte:head>
	<title>{m.nav_us()} · {m.app_name()}</title>
</svelte:head>

<div class="feed-header"><h1>{m.nav_us()}</h1></div>

{#each groups as { title, rows } (title)}
	<section>
		<h2 class="group-title">{title}</h2>
		<AnswerRows {rows} />
	</section>
{/each}

<style>
	section {
		margin-bottom: 1.5rem;
	}
</style>
