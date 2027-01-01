<script lang="ts">
	import { onMount } from 'svelte';
	import { browser } from '$app/env';
	import { PUBLIC_VAPID_PUBLIC_KEY } from '$app/env/public';
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import type { AnswerRow } from '#lib/answer-rows.ts';
	import AnswerRows from '#lib/AnswerRows.svelte';
	import { newestSeen, unseen } from '#lib/changelog/entries.ts';
	import { unseenLabel } from '#lib/changelog/pages.ts';
	import { whatsNew } from '#lib/changelog/seen.svelte.ts';
	import { unread } from '#lib/notifications/unread.svelte.ts';
	import { kept } from '#lib/optimistic/optimistic.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { queuesAnswer } from '#lib/queues.ts';
	import { pushStatus, type PushStatus } from '#lib/push/client.ts';
	import { themeLabel } from '#lib/theme/labels.ts';
	import { themeOrDefault } from '#lib/theme/theme.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	/** Hitta and På gång have no tabs: the way to the homes is here (spec 9). */
	let searchOver = $derived((browser ? unread.move : data.move)?.searchOver ?? false);
	let dueToday = $derived(browser ? unread.dueToday : data.dueToday);

	// What only this device knows: whether it gets notifications, and its colours now.
	let push = $state<PushStatus | null>(null);
	let theme = $derived(
		browser ? themeOrDefault(document.documentElement.dataset.theme) : data.theme
	);
	onMount(async () => {
		push = (await pushStatus(PUBLIC_VAPID_PUBLIC_KEY)).status;
	});

	/** Until the app has started, what the account knows, so that the rows do not move. */
	let news = $derived(
		whatsNew.ready
			? whatsNew.count
			: unseen(
					data.changelogAnchors,
					newestSeen(data.changelogAnchors, [data.profile.changelog_seen])
				).length
	);

	/** Red only when nothing reaches the member anywhere: one silent computer is a choice. */
	let alerts = $derived.by((): Pick<AnswerRow, 'answer' | 'late'> => {
		if (!data.alerts) return { answer: '' };
		if (data.alerts.paused) return { answer: m.us_alerts_off() };
		if (push !== 'on' && push !== 'not_configured') {
			if (data.alerts.devices === 0) return { answer: m.us_alerts_nowhere(), late: true };
			if (push !== null && push !== 'unknown') return { answer: m.us_alerts_not_here() };
		}
		return { answer: data.alerts.digestOnly ? m.us_alerts_digest() : m.us_alerts_on() };
	});

	/** How many papers are ready and who has some left, or that one has become too old. */
	let papers = $derived.by(() => {
		if (!data.readiness) return '';
		const { done, total, stale, left } = data.readiness;
		if (left.length === 0) return m.us_papers_ready();
		const who = left.map(({ userId, count }) =>
			userId === data.profile.id
				? m.us_papers_you({ count })
				: `${data.members.find(({ id }) => id === userId)?.name} ${count}`
		);
		return [
			stale === 0
				? m.us_ready({ done, total })
				: stale === 1
					? m.us_papers_old_one()
					: m.us_papers_old({ count: stale }),
			m.us_papers_left({ who: who.join(', ') })
		].join(' · ');
	});

	let whatsNewRow = $derived<AnswerRow>({
		href: resolve('/(app)/settings/changelog'),
		label: m.settings_nav_changelog(),
		icon: 'news',
		answer:
			news > 0 ? unseenLabel(news) : data.latestNews && m.us_changelog({ name: data.latestNews }),
		fresh: news > 0
	});

	let groups = $derived<{ title: string; rows: AnswerRow[] }[]>([
		{
			title: m.us_group_landlord(),
			rows: [
				{
					href: resolve('/(app)/finances'),
					label: m.finances_nav_about(),
					icon: 'person-card',
					answer: papers
				},
				{
					href: resolve('/(app)/finances/summary'),
					label: m.finances_nav_application(),
					icon: 'document',
					answer:
						data.links === null
							? ''
							: data.links === 0
								? m.us_links_none()
								: data.links === 1
									? m.us_links_one()
									: m.us_links({ count: data.links })
				}
			]
		},
		{
			title: m.us_group_household(),
			rows: [
				{
					href: resolve('/(app)/settings/household'),
					label: m.settings_nav_household(),
					icon: 'household',
					answer: [
						new Intl.ListFormat(getLocale()).format(data.members.map(({ name }) => name)),
						data.waiting > 0 ? m.us_waiting() : ''
					]
						.filter(Boolean)
						.join(' · ')
				},
				{
					href: resolve('/(app)/us/furniture'),
					label: m.furniture_title(),
					icon: 'sofa',
					answer: [
						data.furniture === null
							? ''
							: data.furniture === 0
								? m.us_furniture_none()
								: data.furniture === 1
									? m.us_furniture_one()
									: m.us_furniture({ count: data.furniture }),
						data.undecided > 0 ? m.furniture_decide_left({ count: data.undecided }) : ''
					]
						.filter(Boolean)
						.join(' · ')
				},
				{
					href: resolve('/(app)/search/places'),
					label: m.search_nav_places(),
					icon: 'pin',
					answer:
						data.places === null
							? ''
							: data.places === 0
								? m.us_places_none()
								: data.places === 1
									? m.us_places_one()
									: m.us_places({ count: data.places })
				},
				{
					href: resolve('/(app)/search/queues'),
					label: m.search_nav_queues(),
					icon: 'clock',
					...(data.queues
						? queuesAnswer(data.queues, {
								me: data.profile.id,
								members: data.members,
								landlords: data.landlordNames,
								today: data.today,
								language: getLocale()
							})
						: { answer: '' })
				}
			]
		},
		{
			title: m.us_group_app(),
			rows: [
				{
					href: resolve('/(app)/us/features'),
					label: m.can_title(),
					icon: 'grid',
					answer: m.us_can()
				},
				{
					href: resolve('/(app)/settings'),
					label: m.settings_nav_alerts(),
					icon: 'bell',
					...alerts
				},
				{
					href: resolve('/(app)/settings/device'),
					label: m.device_title(),
					icon: 'phone',
					answer: m.us_device({ colours: themeLabel[theme]() })
				},
				{
					href: resolve('/(app)/settings/account'),
					label: m.settings_nav_account(),
					icon: 'person',
					answer: data.profile.email
				},
				...(news > 0 ? [] : [whatsNewRow]),
				// Only admins see it; the page itself checks again.
				...(data.isAdmin
					? [
							{
								href: resolve('/(app)/admin'),
								label: m.nav_admin(),
								icon: 'tools' as const,
								answer: m.us_admin()
							}
						]
					: [])
			]
		}
	]);
</script>

<svelte:head>
	<title>{m.nav_us()} · {m.app_name()}</title>
</svelte:head>

<div class="feed-header"><h1>{m.nav_us()}</h1></div>

<!-- What the tab's dot is about: in view without scrolling for as long as it is unread. -->
{#if news > 0}
	<section><AnswerRows rows={[whatsNewRow]} /></section>
{/if}

{#if searchOver}
	<section aria-labelledby="homes-title">
		<h2 class="group-title" id="homes-title">{m.us_group_homes()}</h2>
		<AnswerRows
			rows={[
				{
					href: resolve('/(app)'),
					label: m.nav_find(),
					icon: 'search',
					answer: m.us_find()
				},
				{
					href: resolve('/(app)/ongoing'),
					label: m.nav_ongoing(),
					icon: 'home',
					answer: m.us_homes(),
					alert: dueToday > 0 ? m.ongoing_due_today({ count: dueToday }) : ''
				}
			]}
		/>
		<form method="POST" action="?/resume" use:enhance={kept()} class="again">
			<p>{m.us_search_over()}</p>
			<button type="submit" class="secondary">{m.us_search_again()}</button>
			{#if form?.resumeFailed}<p class="error" role="alert">{m.error_generic()}</p>{/if}
		</form>
	</section>
{/if}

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

	.again {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem 1rem;
		margin: 0.75rem 0 0;
	}

	.again p {
		margin: 0;
	}
</style>
