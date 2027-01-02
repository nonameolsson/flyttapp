<script lang="ts">
	import { onMount, tick, untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import { browser } from '$app/env';
	import { afterNavigate } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { linkState } from '#lib/finance/finance.ts';
	import { hasBoxes, helperPage, LABEL_MAX } from '#lib/helper-link.ts';
	import { lacking } from '#lib/bring.ts';
	import BringCard from '#lib/helpers/BringCard.svelte';
	import HeavyThings from '#lib/helpers/HeavyThings.svelte';
	import InviteAnswer from '#lib/helpers/InviteAnswer.svelte';
	import InviteMessages from '#lib/helpers/InviteMessages.svelte';
	import InviteParts from '#lib/helpers/InviteParts.svelte';
	import InvitePeople from '#lib/helpers/InvitePeople.svelte';
	import WhereTo from '#lib/helpers/WhereTo.svelte';
	import { openJobs, type MessageKind } from '#lib/invite-messages.ts';
	import { photosSay } from '#lib/memories.ts';
	import { addressRule, boxesFirst, settingsSay } from '#lib/invite.ts';
	import { formatShortDate, formatShortDateTime, listingName } from '#lib/listings/labels.ts';
	import { unread } from '#lib/notifications/unread.svelte.ts';
	import { confirmed, kept, refocus } from '#lib/optimistic/optimistic.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { formatQueueDate } from '#lib/queues.ts';
	import type { Language, MovePartKind } from '#lib/supabase/database.types.ts';
	import type { PageProps } from './$types';
	import '#lib/finance/finance.css';

	let { data, form }: PageProps = $props();

	/** To the plan, which for the move under way is the tab Flytten. */
	const inTab = $derived((browser ? unread.move : data.move)?.id === data.listing.id);
	const planUrl = $derived(
		inTab ? resolve('/(app)/move') : resolve('/(app)/listings/[id]/move', { id: data.listing.id })
	);
	/** All of it is behind them: what is left to write is a thank-you. */
	const moved = $derived(data.today > data.lastDay);
	const ahead = $derived(data.parts.some(({ day }) => day >= data.today));
	const answers = $derived(form && 'about' in form ? form : null);
	/** When friends see the address that is being written. */
	const rule = (part: { id?: string; kind: MovePartKind; day: string }) =>
		addressRule(
			data.settings,
			part.day,
			[...data.parts.filter(({ id }) => id !== part.id), part],
			data.today,
			data.language
		);
	let messages = $state<{ open: (what: MessageKind) => void }>();
	let changingInvite = $state(false);
	/** Parts taken away while the page is open, which friends had said yes to. */
	let cancelled = $state<(typeof data.parts)[number][]>([]);
	const invited = (done: () => string) =>
		kept({
			navigate: false,
			settled: () => (changingInvite = false),
			after: (type) => {
				if (type === 'success') said = done();
				const made = answers?.madeLink;
				opened = type === 'success' && data.open ? (made ?? active[0]?.id ?? null) : null;
				void tick().then(() => toLink(opened, type === 'success' && data.open));
			}
		});
	/** The next step is to send the link: brought into view, with the keyboard's place. */
	function toLink(id: string | null, write = false) {
		const title =
			(write && document.getElementById('messages-title')) ||
			document.getElementById(id ? `link-title-${id}` : 'invite-title');
		title?.focus({ preventScroll: true });
		title?.scrollIntoView({ block: id ? 'center' : 'nearest' });
	}
	const date = (iso: string) => formatShortDate(iso, 'Europe/Stockholm');
	/** With the time when nothing else tells two links apart. */
	const made = ({ label, created_at }: (typeof data.links)[number]) =>
		label ? date(created_at) : formatShortDateTime(created_at, 'Europe/Stockholm');
	/** What a link is called here, which the helpers never see. */
	const nameOf = (link: (typeof data.links)[number]) =>
		link.label ?? (link.language === 'sv' ? m.helpers_link_sv() : m.helpers_link_en());

	/** The day that was wrong has been changed since. */
	let corrected = $state(false);
	const problem = $derived(form && 'problem' in form && !corrected ? form.problem : null);
	// Read once: the page's data comes again when a link is revoked, and must not undo what is chosen.
	let draft = $state(
		untrack(() => ({
			until: data.days.suggested,
			language: data.language,
			label: '',
			...(form && 'values' in form ? form.values : null)
		}))
	);
	/** The link ends before the move, as when that is more than a month away. */
	const early = $derived(
		draft.until && draft.until < data.lastDay && data.lastDay >= data.days.first
			? data.lastDay
			: null
	);
	const shown = $derived(helperPage(data.payload, draft.language));
	const active = $derived(data.links.filter((link) => linkState(link) === 'active'));
	const working = $derived(active.length > 0);
	/** What a new link shows first. */
	const asksFirst = $derived(data.open && !(hasBoxes(shown) && boxesFirst(data.parts, data.today)));
	/** The link to send now: just made, or there when the invite was opened. */
	let opened = $state<string | null>(null);
	const fresh = $derived(opened ?? data.created);
	/** The form is folded while a link works, and never folds over what went wrong in it. */
	let making = $state(untrack(() => problem !== null));

	let pending = $state(false);
	const creating = kept({
		reset: false,
		lost: m.summary_link_create_lost,
		settled: () => (pending = false),
		after: (type) => {
			corrected = false;
			if (type !== 'failure') return;
			const wrong = problem === 'until' ? 'link-until' : 'create';
			void tick().then(() => document.getElementById(wrong)?.focus());
		}
	});
	let fold = $state<HTMLDetailsElement>();
	/** To the button that makes a link, in the fold: open at once, or it can't take the focus. */
	async function newLinkIn() {
		if (fold) fold.dataset.instant = '';
		making = true;
		await tick();
		document.getElementById('create')?.focus();
		requestAnimationFrame(() => delete fold?.dataset.instant);
	}
	/** What was done to a link, said aloud. */
	let said = $state('');
	/** The page lets go of the keyboard's place when a link has been revoked or deleted. */
	const ending = (id: string, lost: () => string, done: () => string) =>
		kept({
			lost,
			navigate: false,
			after: (type) => {
				said = type === 'success' ? done() : '';
				void refocus(
					() =>
						document.getElementById(`link-title-${id}`) ??
						document.getElementById('links-title') ??
						document.getElementById('invite-title')
				);
			}
		});
	const extended = (link: (typeof data.links)[number]) =>
		m.helpers_extended({ date: formatQueueDate(link.lastDay, data.language) });
	const extendedNow = (id: string) => {
		const link = data.links.find((one) => one.id === id);
		return link ? extended(link) : '';
	};

	type Link = (typeof data.links)[number];
	/** Sending it is not the next step: with the invite open, the message with the link is. */
	const isSent = (link: Link) => data.open || fresh !== link.id;
	/** With the invite open the message has the link, so its own buttons are with the other links. */
	const inFull = (link: Link) => !data.open || data.created === link.id;
	const viewsOf = ({ views }: Link) => {
		const count =
			views.count === 0
				? m.summary_link_views_none()
				: views.count === 1
					? m.summary_link_views_one()
					: m.summary_link_views({ count: views.count });
		return views.last ? `${count}, ${m.summary_link_last_view({ date: date(views.last) })}` : count;
	};

	// Only where the phone or browser has a share menu.
	let canShare = $state(false);
	onMount(() => {
		canShare = 'share' in navigator;
		// A notice says that a message is ready, which waits for a link that works.
		if (data.message && !document.getElementById('messages-title')) toLink(null);
	});

	// The keyboard's place goes to the new link once it is made.
	afterNavigate(() => {
		if (!data.created) return;
		// The next link is for someone else.
		draft.label = '';
		making = false;
		opened = null;
		toLink(data.created);
	});

	let copied = $state<string | null>(null);
	let refused = $state<string | null>(null);
	async function copy(link: { id: string; url: string }) {
		refused = null;
		try {
			await navigator.clipboard.writeText(link.url);
			copied = link.id;
			setTimeout(() => {
				if (copied === link.id) copied = null;
			}, 2500);
		} catch {
			// Clipboard refused: select the field so it can be copied by hand.
			const field = document.getElementById(`url-${link.id}`) as HTMLInputElement | null;
			field?.focus();
			field?.select();
			refused = link.id;
		}
	}
	async function share(link: (typeof data.links)[number]) {
		try {
			await navigator.share({
				title: data.open
					? m.invite_page_title({}, { locale: link.language })
					: m.helpers_page_title({}, { locale: link.language }),
				url: link.url
			});
		} catch {
			// Closed without sharing.
		}
	}
</script>

<svelte:head>
	<title>{m.helpers_title()} · {listingName(data.listing)} · {m.app_name()}</title>
</svelte:head>

<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved in planUrl -->
<p class="back"><a class="tap" href={planUrl}>← {inTab ? m.nav_move() : m.move_title()}</a></p>
<h1>{m.helpers_title()}</h1>
<p>{listingName(data.listing)}</p>
<p class="muted">
	{m.invite_lede()}
	{m.invite_move_in({ date: formatQueueDate(data.moveOn, data.language) })}
</p>
{#if data.photos}
	<p>
		<a class="tap" href={resolve('/(app)/listings/[id]/move/memories', { id: data.listing.id })}>
			{m.memories_title()}
		</a>
		<span class="muted">{photosSay(data.photos)}</span>
	</p>
{/if}

<!-- Said aloud: the button's new label alone is not announced. -->
<p class="visually-hidden" role="status">{copied ? m.summary_link_copied() : said}</p>

<div class="columns">
	<InviteParts
		parts={data.parts}
		jobs={data.jobs}
		people={data.people}
		moveOn={data.moveOn}
		today={data.today}
		town={data.town}
		street={data.street}
		addressRule={rule}
		form={answers}
		onsaid={(text: string) => (said = text)}
		oncancelled={(part: (typeof data.parts)[number]) => {
			cancelled = [...cancelled, part];
			if (!data.open || !working) return false;
			void tick().then(() => toLink(null, true));
			return true;
		}}
	>
		{#if data.parts.length > 0}
			<HeavyThings
				heavy={data.heavy}
				furniture={data.furniture}
				form={answers}
				onsaid={(text: string) => (said = text)}
			/>
		{/if}
	</InviteParts>
	<div class="side">
		{@render invite()}
		{#if data.parts.length > 0}
			<BringCard
				asks={data.asks}
				question={data.foodQuestion}
				items={data.items}
				toBuy={data.toBuy}
				people={data.people}
				open={data.open}
				form={answers}
				onsaid={(text: string) => (said = text)}
				onwrite={data.open && working && ahead ? () => messages?.open('jobs') : undefined}
			/>
		{/if}
	</div>
	<InvitePeople
		dayUrl={resolve('/(app)/listings/[id]/move/day', { id: data.listing.id })}
		people={data.people}
		parts={data.parts}
		jobs={data.jobs}
		items={data.items}
		asks={data.asks}
		foodQuestion={data.foodQuestion}
		today={data.today}
		form={answers}
		onsaid={(text: string) => (said = text)}
	/>
</div>

{#snippet invite()}
	<section class="card invite" aria-labelledby="invite-title">
		<div class="share-link-head">
			<h2 id="invite-title" tabindex="-1">{m.invite_open_title()}</h2>
			<span class="stamp" class:good={data.open} class:closed={!data.open}>
				{data.open ? m.invite_open_open() : m.invite_open_closed()}
			</span>
		</div>
		{#if data.open}
			{#if working}
				<p>{m.invite_open_now()}</p>
			{:else}
				<p><strong>{m.invite_open_no_link()}</strong></p>
				<form
					method="POST"
					action="?/open"
					use:enhance={(input) => {
						changingInvite = true;
						return invited(m.invite_link_made)(input);
					}}
				>
					<button type="submit" disabled={changingInvite || !ahead}>
						{m.invite_open_new_link()}
					</button>
				</form>
			{/if}
		{:else}
			<p>
				{m.invite_open_body()}
				{#if working}{m.invite_open_links()}{/if}
			</p>
		{/if}
		{#if moved || (data.open && working && (ahead || cancelled.length > 0))}
			<InviteMessages
				bind:this={messages}
				parts={data.parts}
				changed={data.changed}
				{cancelled}
				jobs={openJobs(data.jobs, data.people, data.parts)}
				missing={(language: Language) =>
					lacking(data.people, data.items, data.asks, language).needed}
				onlanguage={(language: Language) => {
					draft.language = language;
					void newLinkIn();
				}}
				settings={data.settings}
				today={data.today}
				{moved}
				recap={data.recap}
				takesPhotos={data.takesPhotos}
				links={active}
				asked={data.message}
				language={data.language}
				userId={data.userId}
				listingId={data.listing.id}
			/>
		{/if}
		{#if data.open && working}{@render toSend()}{/if}
		{#if data.parts.length > 0}
			<div class="shows">
				<h3>{m.invite_settings_title()}</h3>
				<ul>
					{#each settingsSay(data.settings, data.parts, data.today, data.language) as line (line)}<li>
							{line}
						</li>{/each}
				</ul>
				<a
					class="tap"
					href={resolve('/(app)/listings/[id]/move/helpers/shows', { id: data.listing.id })}
				>
					{m.invite_settings_open()}
				</a>
			</div>
		{/if}
		{#if !data.open && ahead}
			<form
				method="POST"
				action="?/open"
				use:enhance={(input) => {
					changingInvite = true;
					return invited(m.invite_opened)(input);
				}}
			>
				<button type="submit" disabled={changingInvite}>{m.invite_open_button()}</button>
			</form>
		{:else if !data.open}
			<p class="muted">{m.invite_open_first()}</p>
		{/if}
		{#if answers?.about === 'invite' && answers.inviteFailed}
			<p class="error" role="alert">{m.error_generic()}</p>
		{/if}
		{#if !data.open && working}{@render toSend()}{/if}
		{#if data.open}
			<p class="muted small">
				{m.invite_open_kept({ date: formatQueueDate(data.keptUntil, data.language) })}
			</p>
			<form
				method="POST"
				action="?/close"
				use:enhance={confirmed(m.invite_close_confirm, (input) => {
					changingInvite = true;
					return invited(m.invite_closed)(input);
				})}
			>
				<button type="submit" class="secondary" disabled={changingInvite}>
					{m.invite_close_button()}
				</button>
			</form>
		{/if}
		<!-- Opening the invite makes a link, so a new one is for one more, or for the boxes alone. -->
		<details class="new-fold" bind:open={making} bind:this={fold}>
			<summary>{data.links.length > 0 ? m.invite_links_manage() : m.model_new()}</summary>
			<div class="new">
				{#if data.links.length > 0}
					{@render links()}
					<h3>{m.model_new()}</h3>
				{/if}
				{@render newLink()}
			</div>
		</details>
	</section>
{/snippet}

{#snippet newLink()}
	<!-- Under "New link", which is a heading only below the links there are. -->
	{@const heading = data.links.length > 0 ? 'h4' : 'h3'}
	<div class="what">
		<div>
			<svelte:element this={heading}>{m.helpers_shows_title()}</svelte:element>
			<ul>
				<li>{m.helpers_shows_invite()}</li>
				<li>{m.helpers_shows_boxes()}</li>
				<li>{m.helpers_shows_names()}</li>
				<li>{m.helpers_shows_sketch()}</li>
				{#if data.settings.photos}<li>{m.helpers_shows_photos()}</li>{/if}
			</ul>
		</div>
		<div>
			<svelte:element this={heading}>{m.helpers_hides_title()}</svelte:element>
			<ul>
				<li>{m.helpers_hides_address()}</li>
				<li>{m.helpers_hides_contents()}</li>
				<li>{m.helpers_hides_drawing()}</li>
			</ul>
		</div>
	</div>
	<form
		id="new-link"
		method="POST"
		action="?/create"
		use:enhance={(input) => {
			pending = true;
			return creating(input);
		}}
	>
		<div class="field">
			<label for="link-until">{m.helpers_until()}</label>
			<input
				id="link-until"
				name="until"
				type="date"
				required
				min={data.days.first}
				max={data.days.last}
				bind:value={draft.until}
				oninput={() => (corrected = true)}
				aria-invalid={problem === 'until' ? true : undefined}
				aria-describedby="until-hint{problem === 'until' ? ' until-error' : ''}{early
					? ' until-early'
					: ''}"
			/>
			<p class="muted small" id="until-hint">
				{m.helpers_until_hint({ last: formatQueueDate(data.days.last, data.language) })}
			</p>
			{#if problem === 'until'}
				<p class="field-error" id="until-error" role="alert">
					{m.helpers_until_error({ last: formatQueueDate(data.days.last, data.language) })}
				</p>
			{:else if early}
				<p class="small" id="until-early">
					{m.helpers_until_early({ date: formatQueueDate(early, data.language) })}
				</p>
			{/if}
		</div>
		<div class="field">
			<label for="link-language">{m.shortlist_language()}</label>
			<select
				id="link-language"
				name="language"
				aria-describedby={draft.language === data.language ? undefined : 'language-hint'}
				bind:value={draft.language}
			>
				<option value="sv">{m.language_sv()}</option>
				<option value="en">{m.language_en()}</option>
			</select>
			{#if draft.language !== data.language}
				<p class="muted small" id="language-hint">{m.helpers_language_hint()}</p>
			{/if}
		</div>
		<div class="field">
			<label for="link-label">{m.summary_link_label()}</label>
			<input
				id="link-label"
				name="label"
				maxlength={LABEL_MAX}
				autocomplete="off"
				bind:value={draft.label}
				aria-describedby="label-hint"
			/>
			<p class="muted small" id="label-hint">{m.summary_link_label_hint()}</p>
		</div>
	</form>
	<details>
		<summary>{asksFirst ? m.helpers_preview() : m.helpers_preview_boxes()}</summary>
		<div class="preview" lang={draft.language}>
			{#if asksFirst}
				<p class="preview-name">{m.invite_page_title({}, { locale: draft.language })}</p>
				<InviteAnswer
					parts={data.asSeen?.parts ?? []}
					heavy={data.asSeen?.heavy}
					names={data.settings.show_names}
					keepDays={data.settings.keep_days}
					locale={draft.language}
					today={data.today}
					own
				/>
			{:else}
				<p class="preview-name">{m.helpers_page_title({}, { locale: draft.language })}</p>
				{#if hasBoxes(shown)}<p>{m.helpers_page_lead({}, { locale: draft.language })}</p>{/if}
				<WhereTo {shown} locale={draft.language} />
			{/if}
		</div>
	</details>
	{#if problem === 'gone'}
		<p class="error" role="alert">{m.helpers_error_gone()}</p>
	{:else if problem === 'failed'}
		<p class="error" role="alert">{m.error_generic()}</p>
	{/if}
	<button id="create" type="submit" form="new-link" disabled={pending}>
		{m.shortlist_create()}
	</button>
	<p class="muted small">{m.helpers_follows()}</p>
{/snippet}

{#snippet toSend()}
	<ul class="share-links">
		{#each active as link (link.id)}
			{@const isNew = fresh === link.id}
			{@const extendTo = link.early ? link.early.extendTo : link.longer}
			<li class="share-link" class:fresh={isNew}>
				<h3 class="share-link-title" id="link-title-{link.id}" tabindex="-1">{nameOf(link)}</h3>
				{#if isNew && inFull(link)}
					<p class="success">{canShare ? m.helpers_created() : m.helpers_created_copy()}</p>
				{/if}
				{#if link.early || link.longer}
					<div class="early">
						<p>
							{#if link.early}
								{@const moving = { date: formatQueueDate(data.lastDay, data.language) }}
								{extendTo ? m.helpers_ends_early(moving) : m.helpers_ends_early_far(moving)}
							{:else}
								{m.helpers_ends_soon({ date: formatQueueDate(link.lastDay, data.language) })}
							{/if}
						</p>
						{#if extendTo}
							<form
								method="POST"
								action="?/extend"
								use:enhance={ending(link.id, m.helpers_extend_lost, () => extendedNow(link.id))}
							>
								<input type="hidden" name="id" value={link.id} />
								<input type="hidden" name="until" value={extendTo} />
								<button
									type="submit"
									class={link.early ? undefined : 'secondary'}
									aria-describedby="link-title-{link.id}"
								>
									{m.helpers_extend({ date: formatQueueDate(extendTo, data.language) })}
								</button>
							</form>
						{/if}
					</div>
				{:else if form && 'extended' in form && form.extended === link.id}
					<p class="success">{extended(link)}</p>
				{/if}
				{#if inFull(link)}
					{@render address(link)}
				{:else}
					<div class="share-link-actions">{@render see(link)}</div>
				{/if}
				<p class="share-link-meta">{viewsOf(link)}</p>
				{@render linkError(link.id)}
			</li>
		{/each}
	</ul>
{/snippet}

{#snippet see(link: Link)}
	<!-- eslint-disable svelte/no-navigation-without-resolve -- the full share URL -->
	<a href={link.url} target="_blank" rel="noopener" aria-describedby="link-title-{link.id}">
		{m.invite_link_see()}
	</a>
	<!-- eslint-enable svelte/no-navigation-without-resolve -->
{/snippet}

{#snippet address(link: Link)}
	<label class="visually-hidden" for="url-{link.id}">{m.helpers_url()}</label>
	<input id="url-{link.id}" class="url" value={link.url} readonly />
	<div class="share-link-actions">
		{#if canShare}
			<button
				type="button"
				class={isSent(link) ? 'secondary' : undefined}
				aria-describedby="link-title-{link.id}"
				onclick={() => share(link)}
			>
				{m.shortlist_send()}
			</button>
		{/if}
		<button
			type="button"
			class={isSent(link) || canShare ? 'secondary' : undefined}
			aria-describedby="link-title-{link.id}"
			onclick={() => copy(link)}
		>
			{copied === link.id ? m.summary_link_copied() : m.summary_link_copy()}
		</button>
		{@render see(link)}
	</div>
	{#if refused === link.id}
		<p class="small" role="status">{m.model_copy_refused()}</p>
	{/if}
{/snippet}

{#snippet linkError(id: string)}
	{#if form && 'linkError' in form && form.linkError === id}
		<p class="error" role="alert">{m.error_generic()}</p>
	{/if}
{/snippet}

{#snippet links()}
	<div>
		<h3 id="links-title" tabindex="-1">{m.helpers_links()}</h3>
		<ul class="share-links">
			{#each data.links as link (link.id)}
				{@const state = linkState(link)}
				<li class="share-link" class:ended={state !== 'active'}>
					<div class="share-link-head">
						<h4 class="share-link-title" id="manage-title-{link.id}">{nameOf(link)}</h4>
						<span class="stamp" class:good={state === 'active'}>
							{state === 'active'
								? m.summary_link_active()
								: state === 'expired'
									? m.summary_link_expired()
									: m.shortlist_revoked()}
						</span>
					</div>
					<p class="share-link-meta">
						{state === 'active'
							? m.summary_link_meta({
									created: made(link),
									expires: date(link.expires_at)
								})
							: m.summary_link_meta_ended({
									created: made(link),
									ended: date(link.revoked_at ?? link.expires_at)
								})}
					</p>
					{#if link.label}
						<p class="share-link-meta">
							{link.language === 'sv' ? m.helpers_link_sv() : m.helpers_link_en()}
						</p>
					{/if}
					{#if state !== 'active'}<p class="share-link-meta">{viewsOf(link)}</p>{/if}
					{#if state === 'active' && !inFull(link)}{@render address(link)}{/if}
					<!-- A form of its own for each: use:enhance keeps the handler it started with. -->
					{#key state}
						<form
							method="POST"
							action="?/{state === 'active' ? 'revoke' : 'remove'}"
							class="inline"
							use:enhance={state === 'active'
								? confirmed(
										() => m.helpers_revoke_confirm({ name: nameOf(link) }),
										ending(link.id, m.helpers_revoke_lost, () =>
											m.helpers_revoked({ name: nameOf(link) })
										)
									)
								: ending(link.id, m.request_no_answer, m.helpers_removed)}
						>
							<input type="hidden" name="id" value={link.id} />
							<button
								type="submit"
								class={state === 'active' ? 'danger' : 'link'}
								aria-describedby="manage-title-{link.id}"
							>
								{state === 'active' ? m.helpers_revoke() : m.summary_link_delete()}
							</button>
						</form>
					{/key}
					{#if state !== 'active'}{@render linkError(link.id)}{/if}
				</li>
			{/each}
		</ul>
	</div>
{/snippet}

<style>
	/* The answers, and the link beside them. */
	@media (min-width: 60rem) {
		.columns {
			display: grid;
			grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
			grid-template-rows: auto 1fr;
			align-items: start;
			gap: 0 1.5rem;
		}

		.side {
			grid-row: span 2;
		}
	}

	.invite {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 0.75rem;
	}

	.invite > *,
	.invite h2 {
		margin: 0;
	}

	.shows h3,
	.shows ul {
		margin: 0;
	}

	.shows ul {
		padding: 0;
		list-style: none;
	}

	/* Not opened yet, which is no fault. */
	.closed {
		color: var(--color-muted);
	}

	.invite :is(h2, h3, h4):focus {
		outline: none;
	}

	.new {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 0.75rem;
	}

	.new-fold[open] > summary {
		margin-bottom: 0.75rem;
	}

	.new input,
	.new select,
	.url {
		min-height: 2.75rem;
	}

	.new > * {
		margin: 0;
	}

	.new > button {
		justify-self: start;
	}

	.what {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 15rem), 1fr));
		gap: 0.75rem 1.5rem;
	}

	.what :is(h3, h4) {
		margin: 0 0 0.25rem;
	}

	.what ul {
		margin: 0;
		padding-inline-start: 1.2rem;
	}

	/* The links stand in the invite's card, without one of their own. */
	.share-link:not(.fresh) {
		padding: 0.75rem 0;
		border-width: 1px 0 0;
		border-radius: 0;
	}

	.early {
		display: grid;
		justify-items: start;
		gap: 0.5rem;
	}

	.early p {
		margin: 0;
		font-weight: 700;
	}

	summary {
		min-height: 2.75rem;
		padding-block: 0.6rem;
		font-weight: 700;
	}

	.preview {
		max-width: 26rem;
		margin-top: 0.75rem;
		padding: 1rem;
		border: 1px dashed var(--color-keyline);
		border-radius: var(--radius);
	}

	.preview > p {
		margin: 0 0 0.75rem;
	}

	.preview-name {
		font-weight: 700;
	}

	.url {
		width: 100%;
	}

	.share-link-actions > a {
		display: inline-flex;
		align-items: center;
		min-height: 2.75rem;
	}
</style>
