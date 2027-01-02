<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { replaceState } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { iBring } from '#lib/bring.ts';
	import { dropCopy, keepCopy, KEPT_AT, renewCopy } from '#lib/helpers/copy.ts';
	import { hasBoxes } from '#lib/helper-link.ts';
	import FriendPhotos from '#lib/helpers/FriendPhotos.svelte';
	import FriendDay from '#lib/helpers/FriendDay.svelte';
	import InviteAnswer from '#lib/helpers/InviteAnswer.svelte';
	import PartAddresses from '#lib/helpers/PartAddresses.svelte';
	import WhereTo from '#lib/helpers/WhereTo.svelte';
	import {
		boxesFirst,
		newDay,
		partName,
		partsToday,
		partWhen,
		partWhere,
		thanks
	} from '#lib/invite.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { todayIn } from '#lib/queues.ts';
	import type { SharedHelperPage } from '#lib/server/helper-link.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	/** What the server has said since the page was opened; null once the link has ended. */
	let latest = $state.raw<SharedHelperPage | null>();
	const link = $derived(latest === undefined ? data.link : latest);
	/** When the server last answered, and whether it did the last time it was asked. */
	let seen = $state(untrack(() => new Date(data.at)));
	let lost = $state(false);

	// The page lies open all day while rooms change. Without reception it keeps what it has.
	const EVERY_MS = 60_000;
	let asked = 0;
	const path = $derived(resolve('/helpers/[token]', { token: page.params.token ?? '' }));
	/** The copy is a help, never in the way of the page. */
	const quietly = (work: Promise<void>) =>
		void work.catch((error: unknown) => console.warn('The copy of the page', error));
	async function ask() {
		today = todayIn('Europe/Stockholm');
		time = timeNow();
		if (document.hidden || Date.now() - asked < 2_000) return;
		await askNow();
	}
	async function askNow() {
		if (!link) return;
		asked = Date.now();
		try {
			const answer = await fetch(
				resolve('/helpers/[token]/now', { token: page.params.token ?? '' })
			);
			if (!answer.ok) throw new Error(`The server answered ${answer.status}`);
			latest = (await answer.json()) as SharedHelperPage | null;
			// Without an answer from the server it comes from this phone, with its time.
			const kept = answer.headers.get(KEPT_AT);
			seen = kept ? new Date(kept) : new Date();
			lost = kept !== null;
			if (!latest) quietly(dropCopy());
			else if (!kept && data.keep) quietly(renewCopy(path, latest, seen));
		} catch {
			// Said on the page, and asked again in a minute.
			lost = true;
		}
	}
	onMount(() => {
		// The phone's copy can be opened on a later day.
		today = todayIn('Europe/Stockholm');
		time = timeNow();
		// Opened from the phone's copy, or brought back by the browser.
		const old = !navigator.onLine || Date.now() - seen.getTime() > EVERY_MS;
		if (!link) quietly(dropCopy());
		else if (old) void ask();
		else {
			asked = Date.now();
			if (data.keep) quietly(keepCopy(path, link, seen));
		}
		const timer = setInterval(() => void ask(), EVERY_MS);
		return () => clearInterval(timer);
	});
	/** The phone's copy has the answer too, or it would ask again without reception. */
	function sent() {
		latest = undefined;
		seen = new Date(data.at);
		if (data.keep && data.link) quietly(keepCopy(path, data.link, seen));
	}
	const options = $derived(link ? { locale: link.locale } : undefined);
	let today = $state(untrack(() => data.today));
	/** The clock where the move is. */
	const timeNow = () =>
		new Date().toLocaleTimeString('en-GB', {
			hour: '2-digit',
			minute: '2-digit',
			timeZone: 'Europe/Stockholm'
		});
	let time = $state(timeNow());
	/** Opened from a box's label, or with a number typed before. */
	const scanned = untrack(() => page.url.searchParams.has('box'));
	const invite = $derived(link?.invite?.parts.length ? link.invite : null);
	/** Something is packed or placed already. */
	const placed = $derived(
		link !== null &&
			(hasBoxes(link.shown) || link.shown.rooms.length + link.shown.sketches.length > 0)
	);
	/** What this friend comes to, which they see also once the invite is closed. */
	const yes = $derived(link?.mine?.parts ?? []);
	const brings = $derived(
		link?.mine?.bring && yes.length > 0 ? iBring(link.mine.bring, link.locale) : []
	);
	/** The invite has an answer, a question or only its end to show. */
	const asks = $derived(invite !== null || yes.length > 0 || link?.closed === true);
	/** On the day, or from a scanned label, where things go comes first: if anything is to go. */
	const carrying = $derived(
		!asks || scanned || (placed && boxesFirst(invite?.parts ?? yes, today))
	);
	/** Closed while the page was open: said before anything else. */
	const closedNow = $derived(!invite && yes.length === 0 && Boolean(data.link?.invite));
	const boxesLead = $derived(carrying && !closedNow);
	const problem = $derived(form && 'problem' in form ? form.problem : null);
	let changing = $state(untrack(() => problem !== null));
	const answered = $derived(link?.mine && (!invite || !changing) && !data.own ? link.mine : null);
	/** On the day: what they help with now, and then. A new day they have not said yes to is none. */
	const now = $derived(
		partsToday(
			yes.filter((part) => !newDay(part)),
			today,
			time
		)
	);
	const dayPart = $derived(!data.own && now.now?.day === today ? now.now : null);
	/** Where nothing is packed, the day leads on its own. */
	const dayLead = $derived(dayPart !== null && !boxesLead && !closedNow);
	/** The heading above the day stays while the answer further down is changed. */
	const thanked = $derived(dayPart ? (link?.mine ?? null) : answered);
	/** After the move there is nothing left to answer or carry: what is asked for is photos. */
	const photosLead = $derived(Boolean(link?.moved && link.photos) && !scanned && !closedNow);
	const title = $derived(
		!link
			? m.shared_gone_title()
			: photosLead
				? m.friend_photos_title({}, options)
				: boxesLead && (scanned || !dayPart)
					? m.helpers_page_title({}, options)
					: thanked && (invite || yes.length > 0)
						? thanks(thanked, { locale: link.locale }, today)
						: invite
							? m.invite_page_title({}, options)
							: m.invite_page_closed_title({}, options)
	);
	/** What they help with today, or next: for someone on their way. */
	const next = $derived.by(() => {
		const ahead = yes.filter(({ day }) => day >= today);
		return ahead.filter(({ day }) => day === ahead[0].day);
	});

	const old = $derived.by(() => {
		if (!link || !lost) return '';
		const time = seen.toLocaleTimeString(link.locale, { timeStyle: 'short' });
		if (seen.toDateString() === new Date().toDateString()) {
			return m.helpers_page_old({ time }, options);
		}
		const day = seen.toLocaleDateString(link.locale, {
			weekday: 'long',
			day: 'numeric',
			month: 'long'
		});
		return m.helpers_page_old_day({ day, time }, options);
	});

	/** The box of a scanned label. */
	let number = $derived(page.url.searchParams.get('box') ?? '');
	// What is typed is there again when the phone has put the page away. Not at every key:
	// Safari refuses more than a hundred new addresses in half a minute.
	$effect(() => {
		const typed = number;
		const timer = setTimeout(() => {
			const url = new URL(location.href);
			if ((url.searchParams.get('box') ?? '') === typed) return;
			if (typed) url.searchParams.set('box', typed);
			else url.searchParams.delete('box');
			// eslint-disable-next-line svelte/no-navigation-without-resolve -- this page's own address
			void replaceState(url, page.state);
		}, 500);
		return () => clearTimeout(timer);
	});
</script>

<svelte:document onvisibilitychange={ask} />
<svelte:window ononline={() => ((asked = 0), void ask())} onoffline={() => (lost = true)} />

<svelte:head>
	<title>{title}</title>
	<meta name="robots" content="noindex, nofollow" />
	<meta name="referrer" content="same-origin" />
	{#if link}
		<!-- Seen by everyone in the chat: never when or where. -->
		<meta
			property="og:title"
			content={photosLead
				? m.friend_photos_title({}, options)
				: invite
					? m.invite_page_title({}, options)
					: m.helpers_page_title({}, options)}
		/>
		<meta
			property="og:description"
			content={photosLead
				? m.friend_photos_preview({}, options)
				: invite
					? m.invite_page_preview({}, options)
					: m.helpers_page_lead({}, options)}
		/>
		<meta property="og:image" content={data.preview} />
	{/if}
</svelte:head>

<!-- Said aloud: here from the start, and still here when the page becomes another one. -->
<p class="visually-hidden" role="status" lang={link?.locale}>
	{#if old}{old}{:else if latest === null}{title}. {m.shortlist_gone_body()}{:else if closedNow}{title}.
		{m.invite_page_closed({}, options)}{/if}
</p>

{#snippet whereTo({ shown, locale }: SharedHelperPage)}
	{#if hasBoxes(shown)}<p>{m.helpers_page_lead({}, options)}</p>{/if}
	<WhereTo {shown} {locale} old={boxesLead ? old : ''} bind:number />
{/snippet}

{#snippet answer({ locale, mine }: SharedHelperPage, headed: boolean)}
	{#if invite || yes.length > 0}
		<InviteAnswer
			parts={invite?.parts ?? []}
			heavy={invite?.heavy}
			names={invite?.names}
			keepDays={invite?.keep_days ?? mine?.keep_days ?? 14}
			{locale}
			{today}
			{mine}
			own={data.own}
			closed={!invite}
			{headed}
			bind:changing
			{problem}
			values={form && 'values' in form ? form.values : null}
			onsent={sent}
			onrefused={askNow}
		/>
	{:else}
		<p>{m.invite_page_closed({}, options)}</p>
	{/if}
{/snippet}

{#snippet onTheDay({ mine, locale }: SharedHelperPage)}
	{#if dayPart}
		{#key dayPart.id}
			<FriendDay
				part={dayPart}
				then={now.then}
				bring={mine?.bring}
				van={mine?.van ?? null}
				{today}
				{time}
				{locale}
				onsent={sent}
				onrefused={askNow}
			/>
		{/key}
	{/if}
{/snippet}

{#snippet photos(open: boolean, locale?: SharedHelperPage['locale'], leads = false)}
	{#if !data.member}
		<FriendPhotos token={page.params.token ?? ''} {open} sent={data.sent} {leads} {locale} />
	{:else if open}
		<p class="muted small">{m.friend_photos_member({}, options)}</p>
	{/if}
{/snippet}

{#if link}
	<main class="narrow" lang={link.locale}>
		<h1
			id={photosLead
				? 'photos-title'
				: dayPart && !scanned
					? 'day-top'
					: !boxesLead && !dayLead && answered
						? 'answered'
						: undefined}
			tabindex="-1"
		>
			{title}
		</h1>
		{#if dayLead && old}<p class="old">{old}</p>{/if}
		{#if dayPart && !scanned && (boxesLead || dayLead)}{@render onTheDay(link)}{/if}
		{#if photosLead}
			{#if old}<p class="old">{old}</p>{/if}
			{@render photos(true, link.locale, true)}
			{#if placed}
				<details class="other">
					<summary>{m.invite_page_where({}, options)}</summary>
					{@render whereTo(link)}
				</details>
			{/if}
			{#if yes.length > 0}
				<details class="other" open={problem ? true : undefined}>
					<summary>{m.invite_page_lead_day({}, options)}</summary>
					{@render answer(link, false)}
				</details>
			{/if}
		{:else if boxesLead}
			{#if !dayPart && next.length > 0}
				<div class="yours">
					<p>{m.invite_page_yours({}, options)}</p>
					{#each next as part (part.id)}
						<p>
							<strong>{partName(part, link.locale)}</strong>, {[
								partWhen(part, today, link.locale),
								partWhere(part, link.locale)
							]
								.filter(Boolean)
								.join(' · ')}
						</p>
						{#if part.jobs?.some(({ mine }) => mine)}
							<p>
								{m.invite_jobs_of(
									{
										jobs: part.jobs
											.filter(({ mine }) => mine)
											.map(({ name }) => name)
											.join(', ')
									},
									options
								)}
							</p>
						{/if}
						<PartAddresses addresses={part.addresses} locale={link.locale} />
					{/each}
					{#if brings.length > 0}
						<p>{m.bring_page_mine({ things: brings.join(', ') }, options)}</p>
					{/if}
				</div>
			{/if}
			{#if dayPart && !scanned}<h2>{m.helpers_page_title({}, options)}</h2>{/if}
			{@render whereTo(link)}
			<!-- Who has scanned a label wants the room first. -->
			{#if dayPart && scanned}{@render onTheDay(link)}{/if}
			{#if invite || yes.length > 0}
				<details class="other" open={problem ? true : undefined}>
					<summary>
						{invite && !link.mine && !data.own
							? m.invite_page_ask_day({}, options)
							: m.invite_page_lead_day({}, options)}
					</summary>
					{@render answer(link, false)}
				</details>
			{:else if link.closed}
				<p class="muted small closed">
					{m.invite_page_closed_title({}, options)}. {m.invite_page_closed({}, options)}
				</p>
			{/if}
		{:else if dayLead}
			<details class="other" open={problem ? true : undefined}>
				<summary>{m.invite_page_lead_day({}, options)}</summary>
				{@render answer(link, false)}
			</details>
			{#if placed}
				<details class="other">
					<summary>{m.invite_page_where({}, options)}</summary>
					{@render whereTo(link)}
				</details>
			{/if}
		{:else}
			{#if old}<p class="old">{old}</p>{/if}
			{@render answer(link, answered !== null)}
			{#if placed}
				<details class="other">
					<summary>{m.invite_page_where({}, options)}</summary>
					{@render whereTo(link)}
				</details>
			{/if}
		{/if}
		{#if !photosLead}{@render photos(link.photos, link.locale)}{/if}
		<div class="foot muted small">
			{#if page.url.searchParams.has('label')}
				<p>
					{m.helpers_page_member({}, options)}
					<a class="tap" href={resolve('/login')}>{m.helpers_page_sign_in({}, options)}</a>
				</p>
			{/if}
			<p>{m.helpers_page_seen({}, options)}</p>
			<p>{m.shared_by({}, options)}</p>
		</div>
	</main>
{:else}
	<main class="narrow">
		<h1>{title}</h1>
		<p>{m.shortlist_gone_body()}</p>
		<!-- What a friend has sent stays theirs to remove. -->
		{@render photos(false)}
	</main>
{/if}

<style>
	main {
		overflow-wrap: anywhere;
		hyphens: auto;
	}

	h1:focus {
		outline: none;
	}

	.yours {
		display: grid;
		gap: 0.15rem;
		margin-bottom: 1rem;
	}

	.yours p {
		margin: 0;
	}

	.closed {
		margin-top: 1.5rem;
	}

	/* The longest word stays whole on a small phone with large text. */
	h1 {
		font-size: min(2rem, 12vw);
	}

	/* Small on phones, so that the whole answer is above the keyboard. */
	@media (max-width: 25rem) {
		h1 {
			font-size: min(1.5rem, 12vw);
		}
	}

	.other {
		margin-top: 1.5rem;
	}

	.other > summary {
		min-height: 2.75rem;
		padding-block: 0.6rem;
		font-weight: 700;
	}

	.old {
		font-weight: 700;
	}

	.foot {
		margin-top: 1.5rem;
	}
</style>
