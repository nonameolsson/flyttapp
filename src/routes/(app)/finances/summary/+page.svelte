<script lang="ts">
	import { untrack } from 'svelte';
	import { enhance, type SubmitFunction } from '$app/forms';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { Autosave } from '#lib/autosave/autosave.svelte.ts';
	import SaveState from '#lib/autosave/SaveState.svelte';
	import {
		FINANCE_LIMITS,
		SUMMARY_FIELDS,
		linkState,
		parseLinkDays
	} from '#lib/finance/finance.ts';
	import SummaryDocument from '#lib/finance/SummaryDocument.svelte';
	import { formatSekMonth, summaryFieldLabel } from '#lib/finance/summary.ts';
	import '#lib/finance/finance.css';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import type { PageProps } from './$types';
	import Templates from './Templates.svelte';

	let { data, form }: PageProps = $props();

	const locale = getLocale();

	let options = $derived(data.options);
	let chosen = $derived(new Set(options.fields));
	let pdfHref = $derived(`${resolve('/(app)/finances/summary.pdf')}?${data.query}`);

	function shortDate(iso: string): string {
		return new Date(iso).toLocaleDateString(locale === 'sv' ? 'sv-SE' : 'en-GB', {
			day: 'numeric',
			month: 'short',
			hour: undefined
		});
	}

	/** Submits the options form so the preview follows each change. */
	function refresh(event: Event) {
		(event.currentTarget as HTMLFormElement).requestSubmit();
	}

	let pending = $state<string | null>(null);
	function submitting(key: string): SubmitFunction {
		return () => {
			pending = key;
			return async ({ update }) => {
				await update();
				pending = null;
			};
		};
	}

	let copied = $state<string | null>(null);
	async function copy(link: { id: string; url: string }) {
		try {
			await navigator.clipboard.writeText(link.url);
			copied = link.id;
			setTimeout(() => {
				if (copied === link.id) copied = null;
			}, 2500);
		} catch {
			// Clipboard refused (e.g. no permission): select the field so it can be copied by hand.
			const input = document.getElementById(`url-${link.id}`) as HTMLInputElement | null;
			input?.select();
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

	// The introduction saves as it is left.
	const introSave = new Autosave();
	let introAnswer = $derived(introSave.answer === undefined ? form : introSave.answer);
	let introProblem = $derived(
		introAnswer && 'introProblem' in introAnswer
			? (introAnswer.introProblem as 'personnummer' | 'too_long' | 'failed')
			: null
	);
</script>

<svelte:head>
	<title>{m.finances_nav_application()} · {m.finances_title()} · {m.app_name()}</title>
</svelte:head>

<h1>{m.finances_nav_application()}</h1>
<p class="lede">{m.application_page_lede()}</p>
<p class="muted small">{m.application_page_queue()}</p>

<h2 class="section-title">{m.summary_preview()}</h2>

<!-- The household's default: what the listing page's one-tap PDF uses (spec 7.5). -->
<div class="preset">
	<p class="preset-state" role="status">
		{#if data.isPreset}
			{presetSaved ? m.summary_preset_saved() : m.summary_preset_is_default()}
		{:else}
			{data.hasPreset ? m.summary_not_default() : m.summary_no_default()}
		{/if}
	</p>
	{#if !data.isPreset && !data.doc.empty}
		<form method="POST" action="?/preset" use:enhance={submitting('preset')}>
			<input type="hidden" name="set" value="1" />
			{#each options.fields as field (field)}
				{#if field !== 'savings' && field !== 'savings_range'}
					<input type="hidden" name="f" value={field} />
				{/if}
			{/each}
			<input type="hidden" name="savings" value={options.savings} />
			<input type="hidden" name="lang" value={options.language} />
			<button type="submit" class="secondary" disabled={pending === 'preset'}>
				{m.summary_preset_save()}
			</button>
		</form>
	{/if}
</div>
{#if presetProblem}<p class="error" role="alert">{m.error_generic()}</p>{/if}

<details class="card choices" bind:open={choosing}>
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
		<fieldset class="plain">
			<legend>{m.summary_choose()}</legend>
			<div class="choice-grid">
				{#each SUMMARY_FIELDS as field (field)}
					<label class="checkbox">
						<input type="checkbox" name="f" value={field} checked={chosen.has(field)} />
						{summaryFieldLabel(field)}
					</label>
				{/each}
			</div>
		</fieldset>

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

		<div class="pair wide">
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
			<div class="field">
				<label for="f-lang">{m.summary_language()}</label>
				<select id="f-lang" name="lang" value={options.language}>
					<option value="sv">{m.language_sv()}</option>
					<option value="en">{m.language_en()}</option>
				</select>
			</div>
		</div>
		<noscript><button type="submit" class="secondary">{m.summary_update()}</button></noscript>
	</form>
</details>

<!-- Where the answers of the chosen groups come from, when they are not on this page. -->
{#if data.missing.contact}
	<p class="muted small">
		{m.summary_hint_contact()}
		<a href="{resolve('/(app)/settings/account')}#contact">{m.summary_hint_contact_link()}</a>
	</p>
{/if}
{#if data.missing.moveIn}
	<p class="muted small">
		{m.summary_hint_move_in()}
		<a href={resolve('/(app)/search')}>{m.summary_hint_move_in_link()}</a>
	</p>
{/if}
{#if data.missing.household}
	<p class="muted small">
		{m.summary_hint_household()}
		<a href={resolve('/(app)/finances')}>{m.summary_hint_household_link()}</a>
	</p>
{/if}

{#if data.doc.empty}
	<p class="card muted">{m.summary_empty()}</p>
{:else}
	<SummaryDocument doc={data.doc} level={3} />
	<div class="summary-actions">
		<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved, plus the query -->
		<a class="button" href={pdfHref} download>{m.summary_download()}</a>
	</div>
	<p class="muted small preset-hint">{m.summary_preset_hint()}</p>
{/if}

<section class="card" aria-labelledby="share-title">
	<h2 id="share-title">{m.summary_share_title()}</h2>
	<p class="muted small">{m.summary_share_lede()}</p>
	<form
		method="POST"
		action="?/share"
		use:enhance={submitting('share')}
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
			<button type="submit" disabled={pending === 'share' || data.doc.empty}>
				{m.summary_link_create()}
			</button>
		</div>
	</form>
</section>

<section id="links" aria-labelledby="links-title">
	<h2 id="links-title" class="section-title">{m.summary_links_title()}</h2>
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
						<h3 class="share-link-title" id="link-title-{link.id}">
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
									created: shortDate(link.created_at),
									expires: shortDate(link.expires_at)
								})
							: m.summary_link_meta_ended({
									created: shortDate(link.created_at),
									ended: shortDate(link.revoked_at ?? link.expires_at)
								})}
						·
						{link.views.count === 0
							? m.summary_link_views_none()
							: link.views.count === 1
								? m.summary_link_views_one()
								: m.summary_link_views({ count: link.views.count })}{#if link.views.last}, {m.summary_link_last_view(
								{ date: shortDate(link.views.last) }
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
							<button
								type="button"
								class="secondary"
								aria-describedby="link-title-{link.id}"
								onclick={() => copy(link)}
							>
								{copied === link.id ? m.summary_link_copied() : m.summary_link_copy()}
							</button>
						</div>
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
								use:enhance={(event) => {
									if (!confirm(m.summary_link_revoke_confirm())) return event.cancel();
									return submitting(`revoke-${link.id}`)(event);
								}}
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
								use:enhance={submitting(`remove-${link.id}`)}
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

<section id="intro" class="card" aria-labelledby="intro-title">
	<h2 id="intro-title">{m.finances_intro_title()}</h2>
	<form method="POST" action="?/intro" use:enhance={introSave.submit} {@attach introSave.form}>
		<div class="field">
			<label for="f-summary_intro">{m.finances_intro_label()}</label>
			<textarea
				id="f-summary_intro"
				name="summary_intro"
				rows="4"
				maxlength={FINANCE_LIMITS.summary_intro}
				aria-describedby="intro-hint{introProblem ? ' intro-error' : ''}"
				aria-invalid={introProblem && introProblem !== 'failed' ? true : undefined}
				defaultValue={form && 'introValue' in form
					? form.introValue
					: (data.household.summary_intro ?? '')}></textarea>
			<p class="muted small" id="intro-hint">{m.finances_intro_hint()}</p>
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
</section>

<Templates templates={data.templates} {form} />

<style>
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

	.choices > summary {
		margin: -0.5rem 0;
	}

	.choices[open] > summary {
		margin-bottom: 0.5rem;
	}

	.link-more {
		margin-bottom: 0.5rem;
	}

	#intro {
		margin-top: 1.25rem;
	}
</style>
