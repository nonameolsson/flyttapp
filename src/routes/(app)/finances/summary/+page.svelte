<script lang="ts">
	import { onMount, tick, untrack } from 'svelte';
	import { enhance, type SubmitFunction } from '$app/forms';
	import { afterNavigate } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { Autosave } from '#lib/autosave/autosave.svelte.ts';
	import SaveState from '#lib/autosave/SaveState.svelte';
	import {
		FINANCE_LIMITS,
		SUMMARY_FIELD_PARTS,
		SUMMARY_FIELDS,
		linkState,
		type SummaryGap,
		parseLinkDays,
		shownParts,
		summaryQuery,
		withGuarantor
	} from '#lib/finance/finance.ts';
	import SummaryDocument from '#lib/finance/SummaryDocument.svelte';
	import { formatSekMonth, summaryFieldLabel } from '#lib/finance/summary.ts';
	import '#lib/finance/finance.css';
	import { formatShortDay } from '#lib/listings/labels.ts';
	import { confirmed, refocus, saveFailure } from '#lib/optimistic/optimistic.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import type { PageProps } from './$types';
	import MemberPhotos from './MemberPhotos.svelte';
	import Templates from './Templates.svelte';

	let { data, form }: PageProps = $props();

	const locale = getLocale();

	let options = $derived(data.options);
	let chosen = $derived(new Set(options.fields));
	let pdfHref = $derived(`${resolve('/(app)/finances/summary.pdf')}?${data.query}`);

	/** Submits the options form so the preview follows each change. */
	function refresh(event: Event) {
		(event.currentTarget as HTMLFormElement).requestSubmit();
	}

	let pending = $state<string | null>(null);
	/**
	 * `next` is where the keyboard goes when the pressed button is gone after the
	 * answer; `lost` what the slip says when there was none. The page stays then:
	 * `update()` would put the error page in its place.
	 */
	function submitting(
		key: string,
		next?: string,
		lost: () => string = m.request_no_answer
	): SubmitFunction {
		return ({ submitter }) => {
			pending = key;
			saveFailure.clear();
			return async ({ result, update }) => {
				if (result.type === 'error') saveFailure.show(lost());
				// Stays on this address, which holds the choices and the rent typed in.
				else await update({ navigate: false });
				pending = null;
				void refocus(() =>
					submitter?.isConnected || !next ? submitter : document.getElementById(next)
				);
			};
		};
	}

	/** The button is off while it waits, which drops the keyboard's place: it goes to the new link. */
	const sharing: SubmitFunction = ({ submitter }) => {
		pending = 'share';
		saveFailure.clear();
		return async ({ result, update }) => {
			if (result.type === 'error') saveFailure.show(m.summary_link_create_lost());
			else await update({ navigate: false });
			pending = null;
			if (result.type !== 'success') {
				void refocus(() => submitter);
				return;
			}
			await tick();
			document.getElementById(`send-${result.data?.created}`)?.focus();
		};
	};

	/** The same choices with contact details, for the one-tap way to add them. */
	let withContact = $derived(
		`?${summaryQuery({ ...options, fields: [...options.fields, 'contact'] })}`
	);

	/** The same choices with the members' photos. */
	let withPhoto = $derived(
		`?${summaryQuery({ ...options, fields: [...options.fields, 'photo'] })}`
	);

	/** The links still in use, by whether they show photos. */
	let links = $derived.by(() => {
		const active = data.links.filter(
			(link) => !link.revoked_at && Date.parse(link.expires_at) > Date.now()
		);
		const showing = active.filter((link) => link.fields.includes('photo')).length;
		return { showing, without: active.length - showing };
	});

	/** The line goes away once its link is followed, so the keyboard's place moves to the line above. */
	let addingContact = false;
	afterNavigate(() => {
		if (addingContact) void refocus(() => document.getElementById('preset-now'));
		addingContact = false;
	});

	/** Phones, and some computers, have a share menu. */
	let canShare = $state(false);
	onMount(() => (canShare = typeof navigator.share === 'function'));
	async function send(link: { id: string; url: string }) {
		try {
			await navigator.share({ title: data.doc.title, url: link.url });
		} catch (cause) {
			// Closed without sending, or a menu already open: nothing went wrong.
			const name = cause instanceof Error ? cause.name : '';
			if (name !== 'AbortError' && name !== 'InvalidStateError') await copy(link);
		}
	}

	let copied = $state<string | null>(null);
	/** The link the browser would not copy: its address is selected instead. */
	let uncopied = $state<string | null>(null);
	async function copy(link: { id: string; url: string }) {
		try {
			await navigator.clipboard.writeText(link.url);
			copied = link.id;
			uncopied = null;
			setTimeout(() => {
				if (copied === link.id) copied = null;
			}, 2500);
		} catch {
			// Clipboard refused (e.g. no permission): select the field so it can be copied by hand.
			const input = document.getElementById(`url-${link.id}`) as HTMLInputElement | null;
			input?.select();
			uncopied = link.id;
		}
	}

	let presetProblem = $derived(form && 'presetProblem' in form ? form.presetProblem : null);
	let presetSaved = $derived(Boolean(form && 'presetSaved' in form && form.presetSaved));

	let shareProblem = $derived(form && 'shareProblem' in form ? form.shareProblem : null);
	let shareValues = $derived(form && 'shareProblem' in form ? form.values : null);

	// The choices and a link's name and length are folded. Without JavaScript the
	// choices stay open once one has been sent.
	let choosing = $state(untrack(() => page.url.searchParams.has('set')));
	let linkMore = $derived(shareProblem === 'label' || shareProblem === 'days');
	let days = $derived(shareValues?.days ?? String(data.linkDays.default));

	/** The introduction, folded beside the choices; a link to either opens it. */
	let introOpen = $state(false);
	async function toLinked() {
		if (location.hash === '#intro') introOpen = true;
		if (location.hash !== '#choose-guarantor') return;
		choosing = true;
		await tick();
		// Its own field, among many that look the same.
		const field = document.getElementById('choose-guarantor');
		field?.scrollIntoView({ block: 'center' });
		field?.focus({ preventScroll: true });
	}
	afterNavigate(() => void toLinked());

	const gapText: Record<SummaryGap, (inputs: { name: string }) => string> = {
		employment: m.summary_missing_employment,
		income: m.summary_missing_income,
		savings: m.summary_missing_savings,
		references: m.summary_missing_references,
		pets_smoking: m.summary_missing_pets_smoking
	};

	/** What the chosen groups lack, each with the place to fill it in. */
	let missing = $derived([
		...data.missing.finances.map(({ gap, name, target }) => ({
			href: `${resolve('/(app)/finances')}#${target}`,
			text: gapText[gap]({ name })
		})),
		...(data.missing.documents
			? [
					{
						href: `${resolve('/(app)/finances')}#ready-title`,
						text: m.summary_missing_documents()
					}
				]
			: []),
		...(data.missing.contact
			? [
					{
						href: `${resolve('/(app)/settings/account')}#contact`,
						text: m.summary_missing_contact()
					}
				]
			: []),
		...(data.missing.moveIn
			? [{ href: resolve('/(app)/search'), text: m.summary_missing_move_in() }]
			: []),
		...(data.missing.intro ? [{ href: '#intro', text: m.summary_missing_intro() }] : [])
	]);

	/**
	 * The line under the open choices follows the bottom of the screen. Its height
	 * decides where a failed save's slip stands and how close to the edge the
	 * keyboard may go, so neither ends up on the same spot as the line.
	 */
	let choicesLine = $state<HTMLElement>();
	let choicesLineHeight = $state(0);
	$effect(() => {
		if (!choosing || !choicesLine || !choicesLineHeight) return;
		if (getComputedStyle(choicesLine).position !== 'sticky') return;
		const root = document.documentElement;
		root.style.setProperty('--undo-slip-space', `${choicesLineHeight + 8}px`);
		return () => root.style.removeProperty('--undo-slip-space');
	});

	/** A link as a member would tell it from the others: its name, or the day it was made. */
	function linkName(link: { label: string | null; created_at: string }): string {
		return link.label ?? m.summary_link_from({ date: formatShortDay(link.created_at) });
	}

	// The introduction saves as it is left.
	const introSave = new Autosave({ slip: true });
	/** How long it is once it is being written in. */
	let introTyped = $state<number | null>(null);
	let introLength = $derived(introTyped ?? data.household.summary_intro?.length ?? 0);
	/** The count shows from here, so the limit is seen before the typing stops. */
	const INTRO_COUNT_FROM = FINANCE_LIMITS.summary_intro - 300;
	const numberFormat = new Intl.NumberFormat(locale);
	let introAnswer = $derived(introSave.answer === undefined ? form : introSave.answer);
	let introProblem = $derived(
		introAnswer && 'introProblem' in introAnswer
			? (introAnswer.introProblem as 'personnummer' | 'too_long' | 'failed')
			: null
	);
</script>

<svelte:window onhashchange={toLinked} />

{#snippet saveDefault(next: string, look: 'secondary' | 'link')}
	<form method="POST" action="?/preset" use:enhance={submitting('preset', next)}>
		<input type="hidden" name="set" value="1" />
		{#each options.fields as field (field)}
			{#if field !== 'savings' && field !== 'savings_range'}
				<input type="hidden" name="f" value={field} />
			{/if}
		{/each}
		<input type="hidden" name="savings" value={options.savings} />
		<input type="hidden" name="lang" value={options.language} />
		<button type="submit" class={look} disabled={pending === 'preset'}>
			{m.summary_preset_save()}
		</button>
	</form>
{/snippet}

<svelte:head>
	<title>{m.finances_nav_application()} · {m.nav_us()} · {m.app_name()}</title>
</svelte:head>

<h1>{m.finances_nav_application()}</h1>
<p class="lede">{m.application_page_lede()}</p>
<p class="muted small">{m.application_page_queue()}</p>

<h2 class="section-title">{m.summary_preview()}</h2>

<details class="card choices options" bind:open={choosing}>
	<summary>{m.summary_change()}</summary>
	<!-- A plain GET form: the choices live in the address, so the preview, the PDF and a reload agree. -->
	<form
		method="GET"
		class="summary-options"
		onchange={refresh}
		data-sveltekit-keepfocus
		data-sveltekit-noscroll
		data-sveltekit-replacestate
	>
		<input type="hidden" name="set" value="1" />
		<p class="choose-title">{m.summary_choose()}</p>
		{#each [['about', m.message_ai_group_about()], ['money', m.message_ai_group_money()]] as const as [part, legend] (part)}
			<fieldset class="plain">
				<legend>{legend}</legend>
				<div class="choice-grid">
					{#each withGuarantor(SUMMARY_FIELD_PARTS[part], data.household.has_guarantor) as field (field)}
						<label class="checkbox">
							<input
								id={field === 'guarantor' ? 'choose-guarantor' : undefined}
								type="checkbox"
								name="f"
								value={field}
								checked={chosen.has(field)}
							/>
							{summaryFieldLabel(field)}
						</label>
					{/each}
				</div>
				{#if part === 'money'}
					<!-- What the rent beside the income is worked out from. -->
					<div class="field">
						<label for="f-rent">
							{m.summary_rent_label()}<span class="visually-hidden"> ({m.unit_sek_month()})</span>
						</label>
						<span class="unit-input">
							<input
								id="f-rent"
								name="rent"
								inputmode="numeric"
								autocomplete="off"
								class="figure has-unit"
								value={options.rent ?? ''}
								aria-describedby="rent-hint"
							/>
							<span class="unit" aria-hidden="true">{m.unit_sek_month()}</span>
						</span>
						<p class="muted small" id="rent-hint">
							{chosen.has('ratio') && options.rent === null
								? m.summary_ratio_needs_rent()
								: m.summary_rent_hint()}
						</p>
					</div>
				{/if}
			</fieldset>
		{/each}

		<fieldset class="plain">
			<legend>{m.summary_savings_legend()}</legend>
			<div class="segmented">
				{#each [['none', m.summary_savings_none()], ['range', m.summary_savings_range()], ['exact', m.summary_savings_exact()]] as [mode, label] (mode)}
					<label class="checkbox">
						<input type="radio" name="savings" value={mode} checked={options.savings === mode} />
						{label}
					</label>
				{/each}
			</div>
		</fieldset>

		<hr class="perforation" />

		<div class="field">
			<label for="f-lang">{m.summary_language()}</label>
			<select id="f-lang" name="lang" value={options.language}>
				<option value="sv">{m.language_sv()}</option>
				<option value="en">{m.language_en()}</option>
			</select>
		</div>
		<noscript><button type="submit" class="secondary">{m.summary_update()}</button></noscript>
	</form>
	<!-- Follows the bottom of the screen: the summary itself is out of sight below. -->
	<div class="choices-now" bind:this={choicesLine} bind:offsetHeight={choicesLineHeight}>
		<span role="status" id="choices-count" tabindex="-1">
			{m.summary_shows_count({
				count: shownParts(options),
				total: withGuarantor(SUMMARY_FIELDS, data.household.has_guarantor).length + 1
			})}
			<!-- Beside the boxes, since these do not save as the ones on Om er do. -->
			{#if !data.inUse && !data.doc.empty}{m.summary_not_standard()}{/if}
		</span>
		<a href="#preview">{m.summary_to_preview()}</a>
		{#if !data.inUse && !data.doc.empty}
			{@render saveDefault('choices-count', 'link')}
		{:else if presetSaved}
			<span class="choices-saved">{m.summary_preset_saved()}</span>
		{/if}
	</div>
</details>

<!-- Its text stands in the summary below, so it is written beside it. -->
<details class="card choices" id="intro" bind:open={introOpen}>
	<summary>{m.summary_write_intro()}</summary>
	<form method="POST" action="?/intro" use:enhance={introSave.submit} {@attach introSave.form}>
		<div class="field">
			<label for="f-summary_intro">{m.finances_intro_label()}</label>
			<textarea
				id="f-summary_intro"
				name="summary_intro"
				rows="4"
				maxlength={FINANCE_LIMITS.summary_intro}
				oninput={(event) => (introTyped = event.currentTarget.value.length)}
				aria-describedby="intro-hint{introProblem ? ' intro-error' : ''}{introLength >=
				INTRO_COUNT_FROM
					? ' intro-count'
					: ''}"
				aria-invalid={introProblem && introProblem !== 'failed' ? true : undefined}
				defaultValue={form && 'introValue' in form
					? form.introValue
					: (data.household.summary_intro ?? '')}></textarea>
			<p class="muted small" id="intro-hint">{m.finances_intro_hint()}</p>
			{#if introLength >= INTRO_COUNT_FROM}
				<p class="small intro-count" id="intro-count">
					{m.message_length({
						count: numberFormat.format(introLength),
						max: numberFormat.format(FINANCE_LIMITS.summary_intro)
					})}
				</p>
			{/if}
			{#if introProblem}
				<p class="field-error" id="intro-error">
					{introProblem === 'personnummer'
						? m.finances_error_personnummer()
						: introProblem === 'too_long'
							? m.finances_error_too_long()
							: m.error_generic()}
				</p>
			{/if}
		</div>
		<div class="save-row">
			<SaveState save={introSave} invalid={m.autosave_invalid()} />
			<noscript>
				<button type="submit" class="secondary">{m.finances_intro_save()}</button>
			</noscript>
		</div>
	</form>
</details>

{#if data.photos}
	<MemberPhotos {...data.photos} {links} shown={chosen.has('photo')} {withPhoto} />
{/if}

<!-- The household's default: what the listing page's one-tap PDF uses (spec 7.5). -->
<div class="preset">
	<p class="muted small" id="preset-now" role="status" tabindex="-1">
		{#if data.inUse}
			{presetSaved ? m.summary_preset_saved() : ''}
			{m.summary_preset_in_use()}
		{:else}
			{m.summary_preset_differs()}
		{/if}
	</p>
	{#if !data.inUse && !data.doc.empty}
		{@render saveDefault('preset-now', 'secondary')}
	{/if}
</div>
{#if presetProblem}<p class="error" role="alert">{m.error_generic()}</p>{/if}

{#if !chosen.has('contact') && !data.doc.empty}
	<p class="no-contact">
		{m.summary_no_contact()}
		<!-- eslint-disable svelte/no-navigation-without-resolve -- this page with one more choice -->
		<a
			href={withContact}
			data-sveltekit-noscroll
			data-sveltekit-replacestate
			onclick={() => (addingContact = true)}
		>
			{m.summary_add_contact()}
		</a>
		<!-- eslint-enable svelte/no-navigation-without-resolve -->
	</p>
{/if}

{#if missing.length > 0}
	<div class="missing">
		<p>{m.summary_missing_title()}</p>
		<ul>
			{#each missing as item (item.href)}
				<li>
					<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved where the list is made -->
					<a href={item.href}>{item.text}</a>
				</li>
			{/each}
		</ul>
	</div>
{/if}

<div id="preview" class="preview">
	{#if data.doc.empty}
		<p class="card muted">{m.summary_empty()}</p>
	{:else}
		<SummaryDocument doc={data.doc} level={3} />
		<div class="summary-actions">
			<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved, plus the query -->
			<a class="button" href={pdfHref} download>{m.summary_download()}</a>
		</div>
	{/if}
</div>

<section class="card share" aria-labelledby="share-title">
	<h2 id="share-title">{m.summary_share_title()}</h2>
	<p class="muted small">{m.summary_share_lede()}</p>
	<form
		method="POST"
		action="?/share"
		use:enhance={sharing}
		onreset={() => (days = String(data.linkDays.default))}
		novalidate
	>
		<input type="hidden" name="set" value="1" />
		{#each options.fields as field (field)}
			{#if field !== 'savings' && field !== 'savings_range'}
				<input type="hidden" name="f" value={field} />
			{/if}
		{/each}
		<input type="hidden" name="savings" value={options.savings} />
		<input type="hidden" name="rent" value={options.rent ?? ''} />
		<input type="hidden" name="lang" value={options.language} />
		<details class="link-more" bind:open={linkMore}>
			<summary>{m.summary_link_more()}</summary>
			<div class="pair wide">
				<div class="field">
					<label for="f-label">{m.summary_link_label()}</label>
					<input
						id="f-label"
						name="label"
						maxlength="100"
						autocomplete="off"
						value={shareValues?.label ?? ''}
						aria-describedby="label-hint"
						aria-invalid={shareProblem === 'label' ? true : undefined}
					/>
					<p class="muted small" id="label-hint">{m.summary_link_label_hint()}</p>
				</div>
				<div class="field">
					<label for="f-days">
						{m.summary_link_days()}<span class="visually-hidden"> ({m.summary_unit_days()})</span>
					</label>
					<span class="unit-input">
						<input
							id="f-days"
							name="days"
							inputmode="numeric"
							autocomplete="off"
							class="figure has-unit"
							value={shareValues?.days ?? data.linkDays.default}
							oninput={(event) => (days = event.currentTarget.value)}
							aria-invalid={shareProblem === 'days' ? true : undefined}
							aria-describedby={shareProblem === 'days' ? 'days-error' : undefined}
						/>
						<span class="unit" aria-hidden="true">{m.summary_unit_days()}</span>
					</span>
					{#if shareProblem === 'days'}
						<p class="field-error" id="days-error">
							{m.summary_link_error_days({ min: data.linkDays.min, max: data.linkDays.max })}
						</p>
					{/if}
				</div>
			</div>
		</details>
		{#if parseLinkDays(days) !== null}
			<p class="muted small">{m.summary_link_lasts({ days: parseLinkDays(days) ?? 0 })}</p>
		{/if}
		{#if shareProblem === 'fields'}<p class="error" role="alert">
				{m.summary_link_error_fields()}
			</p>{/if}
		{#if shareProblem === 'label'}<p class="error" role="alert">
				{m.summary_link_error_label()}
			</p>{/if}
		{#if shareProblem === 'failed'}<p class="error" role="alert">{m.error_generic()}</p>{/if}
		<div>
			<button type="submit" class="secondary" disabled={pending === 'share' || data.doc.empty}>
				{m.summary_link_create()}
			</button>
		</div>
	</form>
</section>

<section id="links" aria-labelledby="links-title">
	<h2 id="links-title" class="section-title" tabindex="-1">{m.summary_links_title()}</h2>
	<!-- Says that a link was copied: the button's own new text may not be read out. -->
	<p class="visually-hidden" role="status">{copied ? m.summary_link_copied() : ''}</p>
	{#if data.links.length === 0}
		<p class="muted">{m.summary_links_none()}</p>
	{:else}
		<ul class="share-links">
			{#each data.links as link (link.id)}
				{@const state = linkState(link)}
				{@const isNew = form && 'created' in form && form.created === link.id}
				<li class="share-link" class:ended={state !== 'active'} class:fresh={isNew}>
					<div class="share-link-head">
						<h3 class="share-link-title" id="link-title-{link.id}" tabindex="-1">
							{link.label ?? m.summary_link_untitled()}
						</h3>
						<span class="stamp" class:status={state === 'active'}>
							{state === 'active'
								? m.summary_link_active()
								: state === 'expired'
									? m.summary_link_expired()
									: m.summary_link_revoked()}
						</span>
					</div>
					<p class="share-link-meta">
						{state === 'active'
							? m.summary_link_meta({
									created: formatShortDay(link.created_at),
									expires: formatShortDay(link.expires_at)
								})
							: m.summary_link_meta_ended({
									created: formatShortDay(link.created_at),
									ended: formatShortDay(link.revoked_at ?? link.expires_at)
								})}
						·
						{link.views.count === 0
							? m.summary_link_views_none()
							: link.views.count === 1
								? m.summary_link_views_one()
								: m.summary_link_views({ count: link.views.count })}{#if link.views.last}, {m.summary_link_last_view(
								{ date: formatShortDay(link.views.last) }
							)}{/if}
					</p>
					<p class="share-link-fields">
						<span class="visually-hidden">{m.summary_link_shows()}:</span>
						<span class="badge">{link.language === 'sv' ? m.language_sv() : m.language_en()}</span>
						{#each link.fields as field (field)}
							<span class="badge">{summaryFieldLabel(field)}</span>
						{/each}
						{#if link.rent_sek}
							<span class="badge">
								{m.summary_link_rent({ rent: formatSekMonth(link.rent_sek, locale) })}
							</span>
						{/if}
					</p>
					{#if isNew}<p class="success" role="status">{m.summary_link_created()}</p>{/if}
					{#if state === 'active'}
						<div class="share-link-url">
							<label class="visually-hidden" for="url-{link.id}">{m.summary_link_url()}</label>
							<input id="url-{link.id}" class="url" value={link.url} readonly />
							{#if canShare}
								<button
									type="button"
									id="send-{link.id}"
									class:secondary={!isNew}
									aria-describedby="link-title-{link.id}"
									onclick={() => send(link)}
								>
									{m.summary_link_share()}
								</button>
							{/if}
							<button
								type="button"
								id={canShare ? undefined : `send-${link.id}`}
								class:secondary={canShare || !isNew}
								aria-describedby="link-title-{link.id}"
								onclick={() => copy(link)}
							>
								{copied === link.id ? m.summary_link_copied() : m.summary_link_copy()}
							</button>
						</div>
						{#if uncopied === link.id}
							<p class="error small" role="alert">{m.share_copy_failed()}</p>
						{/if}
					{/if}
					<div class="share-link-actions">
						{#if state === 'active'}
							<!-- eslint-disable svelte/no-navigation-without-resolve -- the full share URL -->
							<a
								href={link.url}
								target="_blank"
								rel="noopener"
								aria-describedby="link-title-{link.id}"
							>
								{m.summary_link_open()}
							</a>
							<!-- eslint-enable svelte/no-navigation-without-resolve -->
							<form
								method="POST"
								action="?/revoke"
								class="inline"
								use:enhance={confirmed(
									() => m.summary_link_revoke_confirm({ name: linkName(link) }),
									submitting(`revoke-${link.id}`, `link-title-${link.id}`, () =>
										m.summary_link_revoke_lost({ name: linkName(link) })
									)
								)}
							>
								<input type="hidden" name="id" value={link.id} />
								<button
									type="submit"
									class="danger"
									aria-describedby="link-title-{link.id}"
									disabled={pending === `revoke-${link.id}`}
								>
									{m.summary_link_revoke()}
								</button>
							</form>
						{:else}
							<form
								method="POST"
								action="?/remove"
								class="inline"
								use:enhance={submitting(`remove-${link.id}`, 'links-title')}
							>
								<input type="hidden" name="id" value={link.id} />
								<button
									type="submit"
									class="link"
									aria-describedby="link-title-{link.id}"
									disabled={pending === `remove-${link.id}`}
								>
									{m.summary_link_delete()}
								</button>
							</form>
						{/if}
					</div>
					{#if form && 'linkError' in form && form.linkError === link.id}
						<p class="error" role="alert">{m.error_generic()}</p>
					{/if}
				</li>
			{/each}
		</ul>
	{/if}
</section>

<section class="card autofill-link" aria-labelledby="autofill-title">
	<h2 id="autofill-title">{m.autofill_title()}</h2>
	<p class="muted small">{m.autofill_card()}</p>
	<p>
		<a class="button secondary" href={resolve('/(app)/finances/autofill')}>{m.autofill_open()}</a>
	</p>
</section>

<Templates templates={data.templates} {form} userId={data.profile.id} />

<style>
	.autofill-link p {
		margin: 0 0 0.5rem;
	}

	.preset {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem 0.75rem;
		margin-bottom: 0.75rem;
	}

	.preset p,
	.preset form {
		margin: 0;
	}

	.choices > summary,
	.link-more > summary {
		display: flex;
		align-items: center;
		min-height: 2.75rem;
		cursor: pointer;
		font-weight: 700;
	}

	.card.choices {
		display: block;
		padding-block: 0.25rem;
	}

	.card.choices[open] {
		padding-bottom: 1rem;
	}

	.choices > form {
		margin: 0.25rem 0 0;
	}

	.choose-title {
		margin: 0;
		font-weight: 700;
	}

	.choices-now {
		position: sticky;
		bottom: var(--dock);
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0 0.75rem;
		margin: 0.75rem 0 0;
		padding: 0.25rem 0.75rem;
		background: var(--color-surface);
		border: 1px solid var(--color-keyline);
		border-radius: var(--radius);
	}

	/* Room for the line above, so it never covers the field the keyboard is on. */
	:global(html:has(.choices.options[open])) {
		scroll-padding-bottom: calc(var(--dock) + var(--undo-slip-space, 0px) + 0.5rem);
	}

	.choices-now form {
		margin: 0;
	}

	.choices-now button {
		min-height: 2.75rem;
	}

	.choices-saved {
		color: var(--color-success);
	}

	.intro-count {
		font-variant-numeric: tabular-nums;
	}

	/* Lines of a comfortable length on a computer. */
	p {
		max-width: 65ch;
	}

	.options {
		container-type: inline-size;
	}

	/* Enlarged text on a phone: the line would cover the choices, so it stays below them. */
	@container (max-width: 15rem) {
		.choices-now {
			position: static;
		}
	}

	.choices-now a {
		display: inline-flex;
		align-items: center;
		min-height: 2.75rem;
	}

	.missing,
	.no-contact {
		margin: 0 0 0.75rem;
	}

	.missing p {
		margin: 0;
		font-weight: 700;
	}

	/* Side by side: with many parts chosen the list must not push the summary away. */
	.missing ul {
		display: flex;
		flex-wrap: wrap;
		column-gap: 1.25rem;
		list-style: none;
		margin: 0;
		padding: 0;
	}

	.no-contact a,
	.missing a {
		display: inline-flex;
		align-items: center;
		min-height: 2.75rem;
	}

	.preview {
		scroll-margin-top: 1rem;
	}

	.share {
		display: grid;
		gap: 0.5rem;
	}

	.share > *,
	.share p {
		margin: 0;
	}

	.share form {
		gap: 0.5rem;
	}

	@media (max-width: 39.99rem) {
		/* Two short columns, so more of the choices fit on the screen */
		.summary-options .choice-grid {
			grid-template-columns: repeat(auto-fit, minmax(min(100%, 9.25rem), 1fr));
		}
	}
</style>
