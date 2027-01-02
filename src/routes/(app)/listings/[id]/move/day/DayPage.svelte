<script lang="ts">
	import { onMount, tick as afterUpdate, untrack } from 'svelte';
	import { beforeNavigate, preloadData } from '$app/navigation';
	import { resolve } from '$app/paths';
	import type { AnswerRow } from '#lib/answer-rows.ts';
	import AnswerRows from '#lib/AnswerRows.svelte';
	import { formatPhone } from '#lib/contact.ts';
	import {
		dayAddresses,
		dayCopyKey,
		dayEntries,
		dayOwnKey,
		comerSays,
		crewNow,
		hereEarlier,
		hereKey,
		dayTicksKey,
		daySpan,
		keepDayCopy,
		keepDayOwn,
		isOver,
		keptThrough,
		leftToPrepare,
		LOOK_THROUGH,
		nextUp,
		parseDayOwn,
		vanSeen,
		type Comer,
		type DayContact,
		type DayCopy,
		type DayJob,
		type DayPart,
		type DayTask,
		type Entry
	} from '#lib/day-screen.ts';
	import { weatherOf } from '#lib/forecast.ts';
	import WeatherLine from '#lib/helpers/WeatherLine.svelte';
	import WeatherSource from '#lib/helpers/WeatherSource.svelte';
	import PartForm from '#lib/helpers/PartForm.svelte';
	import { jobStands, partName, partStands, partWhere } from '#lib/invite.ts';
	import { formatShortDateTime, listingName } from '#lib/listings/labels.ts';
	import type { ContactErrors } from '#lib/move-calls.ts';
	import ContactForm from '#lib/move-plan/ContactForm.svelte';
	import TaskForm from '#lib/move-plan/TaskForm.svelte';
	import { addDays, nearDate, taskTitle, type TaskErrors } from '#lib/move-plan.ts';
	import { boxesCopyKey, keepBoxesCopy, type BoxesCopy } from '#lib/moving-boxes.ts';
	import { kept as keptForm } from '#lib/optimistic/optimistic.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { formatQueueDate, todayIn } from '#lib/queues.ts';
	import type { InviteForm } from '#lib/server/invite-actions.ts';
	import type { MovePartKind } from '#lib/supabase/database.types.ts';
	import { Removal } from '#lib/viewing/removal.svelte.ts';
	import UndoSlip from '#lib/viewing/UndoSlip.svelte';
	import { DaySync } from './day-sync.svelte.ts';
	import DoorCode from './DoorCode.svelte';
	import TimeForm from './TimeForm.svelte';
	import VanLink from './VanLink.svelte';
	import WhoIsHere from './WhoIsHere.svelte';
	import '#lib/finance/finance.css';

	/**
	 * Moving day on one screen (spec 7.19, issue #360): what is next in large, then
	 * the times, the two addresses, whom to call and what to look through before
	 * the door is locked. It also opens from the phone without reception
	 * (src/lib/no-page/NoPage.svelte), so all it needs comes as props.
	 */
	let {
		data,
		form = null,
		inTab = false,
		town = null,
		addressRule = () => '',
		addressesShow = true,
		keptAt = null
	}: {
		data: DayCopy;
		/** What a form came back with. */
		form?: Record<string, unknown> | null;
		/** The moving plan stands on Flytten. */
		inTab?: boolean;
		/** Where the new home is. */
		town?: string | null;
		/** When friends see an address that is written here. */
		addressRule?: (part: { id?: string; kind: MovePartKind; day: string }) => string;
		/** Friends see the addresses on the day, and so where the van is. */
		addressesShow?: boolean;
		/** When the data was kept on this phone: the page then stands in for one that did not come. */
		keptAt?: number | null;
	} = $props();

	const offline = untrack(() => keptAt !== null);
	const listingId = untrack(() => data.listing.id);
	const userId = untrack(() => data.userId);
	const url = (
		path:
			'/move' | '/move/helpers' | '/move/boxes' | '/move/lists' | '/move/inspection' | '/furniture'
	) => `${resolve('/(app)/listings/[id]', { id: listingId })}${path}`;
	const planUrl = $derived(inTab ? resolve('/(app)/move') : url('/move'));
	const boxesUrl = url('/move/boxes');

	const sync: DaySync = untrack(
		() =>
			new DaySync({
				url: resolve('/(app)/listings/[id]/move/day', { id: listingId }),
				key: dayTicksKey(userId, listingId),
				day: data.day,
				at: keptAt ?? Date.now(),
				until: keptThrough
			})
	);
	onMount(sync.start);
	$effect(() => {
		const { day } = data;
		untrack(() => sync.loaded(day));
	});

	// The clock, in the home's time zone: what is next changes while the page is open.
	let now = $state(new Date());
	onMount(() => {
		const timer = setInterval(() => (now = new Date()), 20_000);
		return () => clearInterval(timer);
	});
	const today = $derived(todayIn(data.timeZone, now));
	const time = $derived(
		new Intl.DateTimeFormat('en-GB', {
			hour: '2-digit',
			minute: '2-digit',
			hourCycle: 'h23',
			timeZone: data.timeZone
		}).format(now)
	);

	const language = $derived(getLocale());
	const reader = $derived({ me: data.userId, names: data.members });
	const titleOf = (task: Pick<DayTask, 'kind' | 'title' | 'home_of'>) =>
		taskTitle(task, language, reader);
	const nameOf = (entry: Entry) =>
		entry.task ? titleOf(entry.task) : partName(entry.part, language);
	const date = (day: string) => {
		const text = new Intl.DateTimeFormat(language === 'sv' ? 'sv-SE' : 'en-GB', {
			weekday: 'long',
			day: 'numeric',
			month: 'long',
			timeZone: 'UTC'
		}).format(new Date(`${day}T12:00:00Z`));
		return text[0].toUpperCase() + text.slice(1);
	};
	const list = $derived(new Intl.ListFormat(language === 'sv' ? 'sv-SE' : 'en-GB'));

	const day = $derived({ ...sync.day, tasks: sync.tasks, parts: sync.parts });
	const span = $derived(daySpan(day.moveOn, day.parts));
	const days = $derived(dayEntries(day));
	const up = $derived(nextUp(days, today, time));
	/** The parts that are on or next today, whose friends are ticked as they come. */
	const crews = $derived(crewNow(days, up, today, time).filter((part) => part.coming.length > 0));
	const homes = $derived(dayAddresses(day, data.listing.address));
	/** The home they are at now, or go to next: its address and code are wanted at the door. */
	const at = $derived.by(() => {
		const part = up.next?.entry.part ?? up.going?.part;
		if (!part) return null;
		return part.kind === 'in'
			? homes[1]
			: part.kind === 'out' || part.kind === 'clean'
				? homes[0]
				: null;
	});
	const contactOf = (task: DayTask) => day.contacts.find(({ id }) => id === task.contact_id);
	const handover = $derived(day.tasks.find(({ kind }) => kind === 'handover') ?? null);
	const outPart = $derived(day.parts.find(({ kind }) => kind === 'out'));
	/** Nothing is asked for on the day itself. */
	const toPrepare = $derived(
		!offline && today < span.first ? leftToPrepare(day, data.listing.address) : []
	);
	/** The home a part is at, for its map. */
	const mapOf = ({ kind }: DayPart) =>
		kind === 'out' || kind === 'clean' ? homes[0].mapUrl : kind === 'in' ? homes[1].mapUrl : null;

	const who = (task: DayTask) =>
		task.assignee_id
			? task.assignee_id === data.userId
				? m.move_who_you()
				: (data.members[task.assignee_id] ?? '')
			: '';
	const lateSays = (to: string) =>
		to > time ? m.day_comer_late({ time: to }) : m.day_comer_late_passed({ time: to });
	/** "Kim och Bo (till 15:00)". */
	const coming = (part: DayPart) =>
		list.format(part.coming.map((one) => comerSays(part, one, language, lateSays)));
	const hereOf = (part: DayPart) => part.coming.filter(({ here_at }) => here_at).length;
	function setHere(part: DayPart, one: Comer, here: boolean) {
		sync.tick(hereKey(one.id, part.id), here);
		const count = part.coming.length;
		announced = here
			? m.day_here_said({
					name: one.name,
					here: hereOf(part) + (one.here_at ? 0 : 1),
					count
				})
			: m.day_here_unsaid({ name: one.name });
	}
	/** "Bo" or "Bo, 1 till behövs": who does a job, and how many it lacks until its part is over. */
	const jobSays = ({ who, needed }: DayJob, over: boolean) =>
		[
			who.length > 0 ? list.format(who) : '',
			who.length < needed && !over ? jobStands({ taken: who.length, needed }, language) : ''
		]
			.filter(Boolean)
			.join(', ');
	/** "I dag 10:00", or the day before the time when it is another. */
	const whenOf = (entry: Entry) =>
		[
			entry.day === today ? '' : nearDate(entry.day, today, language),
			entry.from && (entry.to ? `${entry.from}–${entry.to}` : entry.from)
		]
			.filter(Boolean)
			.join(' ');

	// Ticks, with their undo
	let announced = $state('');
	const ticked = new Removal<DayTask>(() => {});
	/** The next one slides in under the finger. */
	const SAME_TAP_MS = 600;
	let tickedAt = -Infinity;
	function setDone(task: DayTask, done: boolean) {
		if (performance.now() - tickedAt < SAME_TAP_MS) return;
		tickedAt = performance.now();
		sync.tick(task.id, done);
		if (done) ticked.start(task);
		else {
			ticked.take();
			announced = m.move_unticked({ task: titleOf(task) });
		}
	}
	function undo() {
		const task = ticked.take();
		if (!task) return;
		sync.tick(task.id, false);
		announced = m.move_unticked({ task: titleOf(task) });
		document.getElementById(`day-tick-${task.id}`)?.focus({ preventScroll: true });
	}

	// What is only on this phone
	let codes = $state({ old: '', new: '' });
	let looked = $state<string[]>([]);
	let ownRead = $state(false);
	/** Storage is off or full: what is written here goes with the page. */
	let ownLost = $state(false);
	onMount(() => {
		try {
			({ codes, looked } = parseDayOwn(localStorage.getItem(dayOwnKey(userId, listingId))));
		} catch {
			ownLost = true;
		}
		ownRead = true;
	});
	$effect(() => {
		if (!ownRead) return;
		const text = keepDayOwn($state.snapshot({ codes, looked }), keptThrough(sync.day));
		try {
			const key = dayOwnKey(userId, listingId);
			if (text) localStorage.setItem(key, text);
			else localStorage.removeItem(key);
		} catch {
			ownLost = true;
		}
	});

	// The page itself, for a place without reception
	let isKept = $state(offline);
	const over = $derived(today > keptThrough(sync.day));
	$effect(() => {
		if (over) return;
		const copy = { ...data, day: sync.day };
		try {
			localStorage.setItem(dayCopyKey(userId, listingId), keepDayCopy(copy, sync.heardAt));
			// Without the app's own files on the phone the page would not open.
			void navigator.serviceWorker?.ready.then(() => (isKept = true));
		} catch {
			isKept = false;
		}
	});
	/** So long before the move the boxes are fetched too, so that one opening keeps both. */
	const BOXES_AHEAD_DAYS = 2;
	onMount(() => {
		if (offline || over || !day.boxes?.count || today < addDays(span.first, -BOXES_AHEAD_DAYS))
			return;
		void preloadData(boxesUrl)
			.then((page) => {
				if (page.type !== 'loaded' || page.status !== 200) return;
				const boxes = page.data as BoxesCopy;
				localStorage.setItem(boxesCopyKey(userId, listingId), keepBoxesCopy(boxes, Date.now()));
			})
			// No connection, or storage off: their own page keeps them when it is opened.
			.catch(() => {});
	});
	let backOnline = $state(false);

	// Changing what stands here
	let changing = $state(false);
	/** The row, or what is missing, whose form is open: one at a time. */
	let editing = $state<string | null>(null);
	let partDirty = $state(false);
	/** Something is typed in the open form; door codes and what is looked through save themselves. */
	let typed = $state(false);
	const mayClose = () => !(typed || partDirty) || confirm(m.settings_leave_confirm());
	beforeNavigate(({ willUnload, cancel }) => {
		if (!willUnload && !mayClose()) cancel();
	});
	async function open(id: string | null, focus: string) {
		if (!mayClose()) return false;
		typed = partDirty = false;
		editing = id;
		await afterUpdate();
		document.getElementById(focus)?.focus();
		return true;
	}
	const saved = () => {
		announced = m.move_saved();
		typed = partDirty = false;
		void open(null, 'day-title');
	};
	const submit = keptForm({
		reset: false,
		navigate: false,
		after: (type) => {
			if (type === 'success') return saved();
			void afterUpdate().then(() =>
				document.querySelector<HTMLElement>('.day-page [aria-invalid="true"]')?.focus()
			);
		}
	});
	const members = $derived(
		Object.entries(data.members).map(([id, name]) => ({
			id,
			label: id === data.userId ? m.move_who_you() : name
		}))
	);
	const inviteForm = $derived(form as InviteForm | null);

	const boxesLeft = $derived(day.boxes ? day.boxes.count - day.boxes.out : 0);
	const rows = $derived.by(() => {
		const all: AnswerRow[] = [];
		if (day.boxes?.count)
			all.push({
				href: today < span.first ? boxesUrl : `${boxesUrl}?day=${boxesLeft > 0 ? 'out' : 'in'}`,
				label: m.boxes_title(),
				icon: 'boxes',
				figures: true,
				answer: m.move_tab_boxes_in({ done: day.boxes.in, count: day.boxes.count })
			});
		// These two need a connection to open.
		if (offline) return all;
		all.push({
			href: url('/move/inspection'),
			label: m.inspection_title(),
			icon: 'key',
			answer: day.inspection
				? m.move_tab_inspection_started(day.inspection)
				: m.move_tab_inspection_today()
		});
		if (day.print)
			all.push({
				href: url('/furniture'),
				label: m.fit_title(),
				icon: 'sofa',
				answer: m.move_tab_furniture_ready()
			});
		return all;
	});

	const allLooked = $derived(boxesLeft === 0 && LOOK_THROUGH.every((one) => looked.includes(one)));
	const look: Record<(typeof LOOK_THROUGH)[number], () => string> = {
		cellar: () => m.day_look_cellar(),
		attic: () => m.day_look_attic(),
		balcony: () => m.day_look_balcony(),
		cabinet: () => m.day_look_cabinet(),
		meters: () => m.day_look_meters(),
		keys: () => m.day_look_keys()
	};
	const prepared = {
		handover: { ask: () => m.day_missing_handover(), focus: 'handover-time' },
		out: { ask: () => m.day_missing_out(), focus: '' },
		address: { ask: () => m.day_missing_address(), focus: '' },
		street: { ask: () => m.day_missing_street(), focus: '' },
		contact: { ask: () => m.day_missing_contact(), focus: '' }
	};
</script>

<svelte:head>
	<title>{m.day_title()} · {listingName(data.listing)} · {m.app_name()}</title>
</svelte:head>

<svelte:document
	onvisibilitychange={() => {
		if (document.visibilityState === 'visible') now = new Date();
	}}
/>
<svelte:window ononline={() => (backOnline = true)} onoffline={() => (backOnline = false)} />

{#snippet call(contact: DayContact, big = false)}
	{#if contact.phone}
		<a class="button secondary" class:big href="tel:{contact.phone}" rel="external">
			{m.move_call_ring({ name: contact.name })}
		</a>
	{/if}
{/snippet}

{#snippet tickBox(on: boolean)}
	<span class="box" class:on>
		{#if on}
			<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 6.5 5 9l4.5-6" /></svg>
		{/if}
	</span>
{/snippet}

{#snippet partForm(part: DayPart | undefined, kind: MovePartKind, back: string)}
	<PartForm
		{part}
		{kind}
		day={day.moveOn}
		place={kind === 'in' ? { town, floor: null, lift: null, street: null, parking: null } : null}
		{addressRule}
		answered={part?.coming.map(({ name }) => name) ?? []}
		bind:dirty={partDirty}
		form={inviteForm}
		onsaved={saved}
		oncancel={() => void open(null, back)}
	/>
{/snippet}

{#snippet timeForm(kind: 'handover' | 'custom', back: string)}
	<TimeForm
		{kind}
		handover={kind === 'handover' ? handover : null}
		day={day.moveOn}
		{form}
		onsaved={saved}
		oncancel={() => void open(null, back)}
	/>
{/snippet}

<p class="visually-hidden" role="status">{announced}</p>

<div
	class="day-page"
	data-sveltekit-reload={offline || undefined}
	oninput={(event) => {
		if ((event.target as HTMLElement).closest('form')) typed = true;
	}}
>
	<header>
		{#if !offline}
			<p class="back">
				<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved in `planUrl` -->
				<a class="tap" href={planUrl}>← {inTab ? m.nav_move() : m.move_title()}</a>
			</p>
		{/if}
		<h1>{m.day_title()}</h1>
		<!-- When it is from, always: the other phone may have changed it since. -->
		<p class="stands small" role="status">
			{#if offline && backOnline}
				{m.boxes_offline_back()}
				<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- this page -->
				<a class="tap" href="{url('/move')}/day">{m.boxes_offline_reload()}</a>
			{:else if sync.trouble === 'signed_out'}
				{m.day_signed_out()}
				<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- this page, which asks for the sign-in -->
				<a class="tap" href="{url('/move')}/day" data-sveltekit-reload>{m.day_sign_in()}</a>
			{:else if sync.trouble === 'server'}
				{m.day_server()}
			{:else if offline || sync.trouble}
				{m.day_offline({
					time: formatShortDateTime(new Date(sync.heardAt).toISOString(), data.timeZone)
				})}
			{:else}
				{m.day_updated({
					time: formatShortDateTime(new Date(sync.heardAt).toISOString(), data.timeZone)
				})}
				{isKept ? m.day_kept() : ''}
			{/if}
			{#if sync.count > 0 && (offline || sync.trouble)}
				{sync.count === 1 ? m.day_waiting_one() : m.day_waiting({ count: sync.count })}
			{/if}
		</p>
	</header>

	{#if toPrepare.length > 0}
		<section class="card" aria-labelledby="prepare-title">
			<h2 id="prepare-title" tabindex="-1">{m.day_prepare_title()}</h2>
			<ul class="plain missing">
				{#each toPrepare as missing (missing)}
					<li>
						<!-- eslint-disable svelte/no-navigation-without-resolve -- resolved in `url` -->
						{#if missing === 'address'}
							<a class="tap" href="{url('/move/lists')}?list=tell">{prepared[missing].ask()} →</a>
						{:else if editing === missing}
							<h3>{prepared[missing].ask()}</h3>
							{#if missing === 'handover'}
								{@render timeForm('handover', 'prepare-title')}
							{:else if missing === 'out' || missing === 'street'}
								{@render partForm(outPart, 'out', 'prepare-title')}
							{:else if handover}
								{@render contactForm(handover, 'prepare-title')}
							{/if}
						{:else}
							<button
								type="button"
								class="link"
								onclick={() =>
									void open(
										missing,
										missing === 'handover'
											? 'handover-time'
											: missing === 'out'
												? `part-${outPart?.id ?? 'new'}-from`
												: missing === 'street'
													? `part-${outPart?.id}-street`
													: `contact-name-${handover?.id}`
									)}
							>
								{prepared[missing].ask()}
							</button>
						{/if}
						<!-- eslint-enable svelte/no-navigation-without-resolve -->
					</li>
				{/each}
			</ul>
		</section>
	{/if}

	{#if up.next}
		{@const { entry, state } = up.next}
		{@const contact = entry.task && contactOf(entry.task)}
		{@const map = entry.part && mapOf(entry.part)}
		<section class="card up-next" aria-labelledby="up-title">
			<p class="box-label">
				{state === 'now' ? m.day_now() : state === 'late' ? m.day_late() : m.move_tab_next()}
			</p>
			<h2 id="up-title">
				{#if whenOf(entry)}<span class="when">{whenOf(entry)}</span>{/if}
				<span class="what">{nameOf(entry)}</span>
			</h2>
			{#if entry.task?.note}<p class="text">{entry.task.note}</p>{/if}
			{#if entry.part && entry.part.coming.length > 0 && !crews.includes(entry.part)}
				<p>{m.day_coming({ names: coming(entry.part) })}</p>
			{/if}
			{#if entry.part && weatherOf(entry.part)}
				<p><WeatherLine part={entry.part} locale={language} /></p>
			{/if}
			{#if up.going}
				<p>
					{up.going.to
						? m.day_going_until({ what: nameOf(up.going), time: up.going.to })
						: m.day_going({ what: nameOf(up.going) })}
				</p>
			{/if}
			{#if up.then}
				<p>{m.day_then({ when: whenOf(up.then), what: nameOf(up.then) })}</p>
			{/if}
			{#if at?.text}
				<p>
					{at.text.replaceAll('\n', ', ')}{#if codes[at.home]}<br />{m.day_code()}
						<strong class="code">{codes[at.home]}</strong>{/if}
				</p>
			{/if}
			{#each crews as part (part.id)}
				<WhoIsHere
					{part}
					named={crews.length > 1 || part.id !== entry.part?.id}
					{lateSays}
					earlier={(one: Comer) => hereEarlier(day.parts, part, one)}
					ontick={(one: Comer, here: boolean) => setHere(part, one, here)}
				/>
			{/each}
			<div class="ways">
				{#if entry.task}
					{@const task = entry.task}
					<button type="button" class="big" onclick={() => setDone(task, true)}>
						{m.day_done()}<span class="visually-hidden">: {nameOf(entry)}</span>
					</button>
				{/if}
				{#if contact}{@render call(contact, true)}{/if}
				{#if map}
					<a class="button secondary big" href={map} target="_blank" rel="external noreferrer">
						{m.day_map()}
					</a>
				{/if}
			</div>
			{#if up.missed?.task}
				{@const missed = up.missed.task}
				<div class="missed">
					<p>{m.day_missed({ what: titleOf(missed), when: whenOf(up.missed) })}</p>
					<button type="button" class="secondary" onclick={() => setDone(missed, true)}>
						{m.day_done()}<span class="visually-hidden">: {titleOf(missed)}</span>
					</button>
				</div>
			{/if}
			<!-- Past all the times, which are long on the day. -->
			<a class="tap jump" href="#homes-title">{m.day_to_homes()}</a>
		</section>
	{:else if days.length > 0 && today >= span.first}
		<p class="all-done" role="status">{m.day_all_done()}</p>
	{/if}

	<section class="card" aria-labelledby="day-title">
		<div class="head">
			<h2 id="day-title" tabindex="-1">{m.day_times_title()}</h2>
			{#if !offline && days.length > 0}
				<button
					type="button"
					class="link"
					onclick={async () => {
						if (!changing) changing = true;
						else if (await open(null, 'day-title')) changing = false;
					}}
				>
					{changing ? m.day_change_done() : m.move_edit()}
				</button>
			{/if}
		</div>
		{#each days as { day: on, entries } (on)}
			<h3 class="on">{date(on)}</h3>
			<ol class="plain times">
				{#each entries as entry (entry.id)}
					{@const task = entry.task}
					{@const contact = task && contactOf(task)}
					<li class:done={task?.done_at} class:current={up.next?.entry.id === entry.id}>
						<span class="at">
							{#if entry.from}{entry.from}{#if entry.to}<span class="to">–{entry.to}</span>{/if}
							{:else}<span class="any">{m.day_no_time()}</span>{/if}
						</span>
						<div class="about">
							<p class="name">{nameOf(entry)}</p>
							{#if task}
								{#if who(task) || contact}
									<p class="small">
										{[who(task), contact && contact.name].filter(Boolean).join(' · ')}
									</p>
								{/if}
								{#if task.note}<p class="small text">{task.note}</p>{/if}
							{:else if entry.part}
								{#if weatherOf(entry.part)}<p class="small">
										<WeatherLine part={entry.part} locale={language} />
									</p>{/if}
								{#if entry.part.coming.length > 0 && on === today && !crews.includes(entry.part)}
									{@const part = entry.part}
									<!-- Somebody who came early, or a wrong tick from before. -->
									<details class="here">
										<summary>
											<span>
												{m.day_here_count({ here: hereOf(part), count: part.coming.length })} · {m.day_coming(
													{ names: coming(part) }
												)}
											</span>
										</summary>
										<WhoIsHere
											{part}
											counted={false}
											{lateSays}
											earlier={(one: Comer) => hereEarlier(day.parts, part, one)}
											ontick={(one: Comer, here: boolean) => setHere(part, one, here)}
										/>
									</details>
								{:else}
									<p class="small">
										{entry.part.coming.length > 0
											? [
													hereOf(entry.part) > 0 &&
														m.day_here_count({
															here: hereOf(entry.part),
															count: entry.part.coming.length
														}),
													m.day_coming({ names: coming(entry.part) })
												]
													.filter(Boolean)
													.join(' · ')
											: entry.part.needed
												? partStands({ ...entry.part, coming: 0 }, language)
												: ''}
									</p>
								{/if}
								{#if entry.part.jobs?.length}
									{@const over = isOver(entry, entries, today, time)}
									<ul class="plain small jobs" aria-label={m.invite_jobs_title()}>
										{#each entry.part.jobs as job (job.id)}
											{@const says = jobSays(job, over)}
											<li><strong>{job.name}</strong>{says && `: ${says}`}</li>
										{/each}
									</ul>
								{/if}
							{/if}
							{#if changing && editing !== entry.id && editing !== `contact:${entry.id}`}
								<button
									type="button"
									class="link"
									id="change-{entry.id}"
									aria-label="{m.move_edit()}: {nameOf(entry)}"
									onclick={() =>
										void open(entry.id, task ? `title-${task.id}` : `part-${entry.id}-day`)}
								>
									{m.move_edit()}
								</button>
							{/if}
							{#if changing && entry.part?.jobs?.length && editing !== entry.id}
								<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved in `url` -->
								<a class="link" href={url('/move/helpers')}>{m.day_jobs_change()} →</a>
							{/if}
						</div>
						{#if task}
							<button
								type="button"
								class="tick"
								id="day-tick-{task.id}"
								aria-label={task.done_at
									? m.move_untick({ task: titleOf(task) })
									: m.move_tick({ task: titleOf(task) })}
								onclick={() => setDone(task, !task.done_at)}
							>
								{@render tickBox(!!task.done_at)}
							</button>
						{/if}
						{#if editing === entry.id}
							<div class="form">
								{#if task}
									<TaskForm
										{task}
										appTitle={task.title ? '' : titleOf(task)}
										{members}
										values={form?.id === task.id
											? (form?.taskValues as Record<string, string>)
											: null}
										errors={form?.id === task.id ? (form?.taskErrors as TaskErrors) : null}
										{submit}
										oncancel={() => void open(null, `change-${entry.id}`)}
									/>
									<button
										type="button"
										class="link"
										onclick={() => void open(`contact:${entry.id}`, `contact-name-${task.id}`)}
									>
										{contact ? m.day_contact_change({ name: contact.name }) : m.move_contact_add()}
									</button>
								{:else if entry.part}
									{@render partForm(entry.part, entry.part.kind, `change-${entry.id}`)}
								{/if}
							</div>
						{:else if task && editing === `contact:${entry.id}`}
							<div class="form">
								<h4>{m.move_contact_add()}</h4>
								{@render contactForm(task, `change-${entry.id}`)}
							</div>
						{/if}
					</li>
				{/each}
			</ol>
		{:else}
			<p>{m.day_no_times()}</p>
		{/each}
		<WeatherSource
			parts={days.flatMap(({ entries }) => entries.flatMap(({ part }) => part ?? []))}
			locale={language}
		/>
		{#if !offline && (changing || days.length === 0)}
			{#if editing === 'new-time'}
				<h3>{m.day_time_add()}</h3>
				{@render timeForm('custom', 'add-time')}
			{:else}
				<button
					type="button"
					class="secondary"
					id="add-time"
					onclick={() => void open('new-time', 'new-time-title')}
				>
					{m.day_time_add()}
				</button>
			{/if}
		{/if}
	</section>

	<section class="card" aria-labelledby="homes-title">
		<h2 id="homes-title" tabindex="-1">{m.day_homes_title()}</h2>
		{#each homes as home (home.home)}
			<div class="place">
				<h3>{home.home === 'old' ? m.day_home_old() : m.day_home_new()}</h3>
				{#if home.text}
					<p class="address">{home.text}</p>
				{:else}
					<p class="muted">{m.day_no_address()}</p>
					{#if !offline && home.home === 'new'}
						<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved in `url` -->
						<a class="tap" href="{url('/move/lists')}?list=tell">{m.day_address_add()} →</a>
					{:else if !offline && editing === 'old-address'}
						{@render partForm(outPart, 'out', 'homes-title')}
					{:else if !offline}
						<button
							type="button"
							class="link"
							onclick={() => void open('old-address', `part-${outPart?.id ?? 'new'}-street`)}
						>
							{m.day_address_add()}
						</button>
					{/if}
				{/if}
				{#if home.floor !== null || home.lift !== null || home.parking}
					<p class="small">
						{[
							partWhere(
								{ town: null, floor: home.floor, lift: home.lift, from: null, to: null },
								language
							),
							home.parking
						]
							.filter(Boolean)
							.join(' · ')}
					</p>
				{/if}
				{#if home.mapUrl}
					<a
						class="button secondary"
						href={home.mapUrl}
						target="_blank"
						rel="external noreferrer"
						aria-label="{m.day_map()}: {home.home === 'old' ? m.day_home_old() : m.day_home_new()}"
					>
						{m.day_map()}
					</a>
				{/if}
				<DoorCode home={home.home} bind:value={codes[home.home]} />
			</div>
		{/each}
		<p class="small muted" id="code-hint">
			{ownLost
				? m.day_code_lost()
				: m.day_code_hint({ date: formatQueueDate(keptThrough(day), language) })}
		</p>
	</section>

	{#if !offline && today >= span.first && today <= span.last && day.parts.some((part) => part.coming.length > 0)}
		<VanLink
			van={day.van}
			seen={vanSeen(day.parts, today, addressesShow)}
			{form}
			onsaid={(text: string) => (announced = text)}
		/>
	{/if}

	{#if day.contacts.length > 0}
		<section class="card" aria-labelledby="call-title">
			<h2 id="call-title">{m.day_call_title()}</h2>
			<ul class="plain callees">
				{#each day.contacts as contact (contact.id)}
					<li>
						<p>
							<strong>{contact.name}</strong>
							<span class="small muted">{contact.role ?? titleOf(contact.about)}</span>
						</p>
						{#if contact.phone}
							<a class="button secondary" href="tel:{contact.phone}" rel="external">
								<span class="visually-hidden">{contact.name}: </span>
								{m.move_contact_call({ phone: formatPhone(contact.phone) })}
							</a>
						{:else if contact.email}
							<a class="tap" href="mailto:{contact.email}" rel="external">{contact.email}</a>
						{/if}
					</li>
				{/each}
			</ul>
		</section>
	{/if}

	{#if rows.length > 0}
		<section class="links" aria-label={m.move_tab_rows()}><AnswerRows {rows} /></section>
	{/if}

	<!-- From the evening before: until then nothing is to be carried out. -->
	{#if today >= addDays(span.first, -1)}
		<section class="card" aria-labelledby="lock-title">
			<h2 id="lock-title">{m.day_lock_title()}</h2>
			<p class="small muted">{m.day_lock_hint()}</p>
			{#if boxesLeft > 0}
				<p>
					<strong>
						{boxesLeft === 1 ? m.day_boxes_left_one() : m.day_boxes_left({ count: boxesLeft })}
					</strong>
				</p>
			{/if}
			<ul class="plain look">
				{#each LOOK_THROUGH as place (place)}
					<li>
						<label>
							<input
								class="visually-hidden"
								type="checkbox"
								checked={looked.includes(place)}
								onchange={(event) => {
									looked = event.currentTarget.checked
										? [...looked, place]
										: looked.filter((one) => one !== place);
								}}
							/>
							{@render tickBox(looked.includes(place))}
							{look[place]()}
						</label>
					</li>
				{/each}
			</ul>
			<p class="through" role="status">{allLooked ? m.day_lock_done() : ''}</p>
		</section>
	{/if}
</div>

{#snippet contactForm(task: DayTask, back: string)}
	<ContactForm
		id={task.id}
		contact={contactOf(task) ?? null}
		contacts={day.contacts.filter(({ id }) => id !== task.contact_id)}
		usedFor={day.tasks
			.filter((t) => t.id !== task.id && t.contact_id && t.contact_id === task.contact_id)
			.map(titleOf)}
		typed={form?.contactOf === task.id ? (form?.contactValues as Record<string, string>) : null}
		errors={form?.contactOf === task.id ? (form?.contactErrors as ContactErrors) : null}
		save={submit}
		oncancel={() => void open(null, back)}
	/>
{/snippet}

<UndoSlip
	removal={ticked}
	text={(task: DayTask) => m.move_ticked({ task: titleOf(task) })}
	onundo={undo}
/>

<style>
	.day-page {
		display: grid;
		gap: 1rem;
		max-width: 40rem;
		overflow-wrap: anywhere;
	}

	.day-page > :global(*) {
		margin: 0;
		min-width: 0;
	}

	header > * {
		margin: 0;
	}

	h2 {
		margin: 0 0 0.35rem;
		line-height: 1.2;
	}

	h2:focus {
		outline: none;
	}

	.plain {
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.text {
		white-space: pre-line;
	}

	.missing .link,
	.missing .tap,
	.place .link {
		display: flex;
		align-items: center;
		min-height: 2.75rem;
		margin: 0;
		text-align: left;
	}

	/* Read at arm's length, with a box under the other arm. */
	.up-next h2 {
		display: grid;
		margin: 0.15rem 0 0.5rem;
		font-size: 1.75rem;
		hyphens: auto;
	}

	.up-next .when {
		font-family: var(--font-carbon);
		font-size: 2.5rem;
		line-height: 1.05;
		color: var(--color-carbon);
	}

	.up-next p {
		margin: 0 0 0.5rem;
		font-size: 1.05rem;
	}

	.up-next .box-label {
		margin: 0;
		font-size: 0.85rem;
	}

	.up-next .code {
		font-family: var(--font-carbon);
		font-size: 1.35rem;
	}

	.missed {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0.35rem 1rem;
		margin-top: 0.75rem;
		padding-top: 0.75rem;
		border-top: 1px dashed var(--color-keyline);
	}

	.up-next .missed p {
		flex: 1 1 11rem;
		margin: 0;
	}

	.jump {
		display: inline-flex;
		align-items: center;
		min-height: 2.75rem;
		margin-top: 0.35rem;
	}

	.ways {
		display: flex;
		flex-wrap: wrap;
		gap: 0.6rem;
	}

	.big {
		flex: 1 1 9rem;
		display: flex;
		align-items: center;
		justify-content: center;
		min-height: 3.5rem;
		text-align: center;
		font-size: 1.2rem;
	}

	.all-done {
		font-size: 1.05rem;
		font-weight: 700;
	}

	.head {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		justify-content: space-between;
		gap: 0 1rem;
	}

	.plain > li,
	.callees li,
	section > p {
		margin-block: 0;
	}

	section > p:not(:last-child) {
		margin-bottom: 0.6rem;
	}

	.head button {
		min-width: 2.75rem;
		min-height: 2.75rem;
	}

	.on {
		margin: 0.25rem 0 0;
		font-size: 1rem;
	}

	.times {
		container-type: inline-size;
	}

	.times > li {
		display: grid;
		grid-template-columns: 4.5rem minmax(0, 1fr) 2.75rem;
		gap: 0 0.5rem;
		padding: 0.6rem 0;
	}

	/* Large text: the time above what happens, or a word gets a letter's width. */
	@container (max-width: 13rem) {
		.times > li {
			grid-template-columns: minmax(0, 1fr) 2.75rem;
		}

		.at {
			grid-column: 1 / -1;
		}
	}

	.times > li + li {
		border-top: 1px dashed var(--color-keyline);
	}

	.about .name {
		/* In line with the time and the box. */
		line-height: 1.6rem;
	}

	.at {
		display: grid;
		line-height: 1.6rem;
		align-content: start;
		font-family: var(--font-carbon);
		font-weight: 700;
		font-size: 1.2rem;
		color: var(--color-carbon);
	}

	.to,
	.any {
		font-size: 0.9rem;
		font-weight: 400;
	}

	.about p {
		margin: 0;
	}

	.name {
		font-size: 1.05rem;
		font-weight: 700;
	}

	.here summary {
		min-height: 2.75rem;
		padding-block: 0.6rem;
		font: inherit;
		font-size: 0.9rem;
		letter-spacing: normal;
		text-transform: none;
	}

	.jobs {
		display: grid;
		gap: 0.15rem;
		margin-top: 0.25rem;
	}

	.done .name {
		font-weight: 400;
		text-decoration: line-through;
	}

	.about .link,
	.form > .link {
		min-width: 2.75rem;
		min-height: 2.75rem;
		text-align: left;
	}

	.about a.link {
		display: flex;
		align-items: center;
		width: fit-content;
	}

	.form {
		grid-column: 1 / -1;
		padding: 0.5rem 0;
	}

	/* The whole square is the target; the box inside is what is seen. */
	.tick {
		display: grid;
		place-items: center end;
		width: 2.75rem;
		height: 2.75rem;
		min-height: 0;
		margin-top: -0.6rem;
		padding: 0;
		border: 0;
		background: none;
	}

	.box {
		display: grid;
		place-items: center;
		width: 1.6rem;
		height: 1.6rem;
		border: 2px solid var(--color-accent);
		border-radius: var(--radius);
		background: var(--color-surface);
	}

	.box.on {
		border-color: var(--color-success);
	}

	.box svg {
		width: 1.1rem;
		height: 1.1rem;
		fill: none;
		stroke: var(--color-success);
		stroke-width: 2;
	}

	.place + .place {
		margin-top: 1rem;
		padding-top: 0.75rem;
		border-top: 1px solid var(--color-keyline);
	}

	.place h3,
	.place p {
		margin: 0 0 0.35rem;
	}

	.place h3 {
		font-size: 1rem;
	}

	.address {
		font-size: 1.2rem;
		font-weight: 700;
		white-space: pre-line;
	}

	#code-hint {
		margin: 0.75rem 0 0;
	}

	.callees li {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0.35rem 1rem;
		padding: 0.5rem 0;
	}

	.callees p {
		display: grid;
		margin: 0;
	}

	.callees .button {
		min-width: 12.5rem;
		text-align: center;
		min-height: 2.75rem;
	}

	.look label {
		display: flex;
		align-items: center;
		gap: 0.75rem;
		min-height: 2.75rem;
		font-weight: 400;
	}

	.look .box {
		flex: none;
	}

	.look input:focus-visible + .box {
		outline: 2px solid var(--color-accent);
		outline-offset: 2px;
	}

	.through {
		margin: 0;
		font-weight: 700;
	}

	.through:not(:empty) {
		margin-top: 0.5rem;
	}
</style>
