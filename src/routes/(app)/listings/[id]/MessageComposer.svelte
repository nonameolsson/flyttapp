<script lang="ts">
	import { onMount, tick, untrack } from 'svelte';
	import { enhance, type SubmitFunction } from '$app/forms';
	import { resolve } from '$app/paths';
	import { SUMMARY_FIELDS, type SavingsMode, type SummaryOptions } from '#lib/finance/finance.ts';
	import { summaryFieldLabel } from '#lib/finance/summary.ts';
	import { formatDate, sourceText } from '#lib/listings/labels.ts';
	import {
		defaultTemplate,
		fillTemplate,
		mailtoLink,
		MESSAGE_MAX,
		messageSubject,
		parseStoredMessage,
		placeholderValues,
		shouldMarkApplied,
		storedMessageKey,
		templateBody,
		type MessageContext,
		type MessageTemplate,
		type StoredMessage,
		type StoredUndo
	} from '#lib/messages.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import type {
		Language,
		ListingSourceName,
		ListingStatusName,
		SummaryField
	} from '#lib/supabase/database.types.ts';

	type ShareLink = {
		id: string;
		label: string | null;
		language: Language;
		created_at: string;
		expires_at: string;
		url: string;
	};

	let {
		listingId,
		context,
		templates: saved,
		links,
		status,
		sources,
		sentSaved = false,
		sentError = false,
		pdfTaken = false,
		draft,
		onresume
	}: {
		/** Keys the text kept through a reload. */
		listingId: string;
		/** Everything a placeholder can be filled from, except the link chosen here. */
		context: Omit<MessageContext, 'summaryLink'>;
		templates: MessageTemplate[];
		/** The household's active share links to the landlord summary (spec 7.5). */
		links: ShareLink[];
		status: ListingStatusName | null;
		sources: { source: ListingSourceName; url: string | null }[];
		sentSaved?: boolean;
		sentError?: boolean;
		/** The member downloaded the application PDF: offer a line saying it is attached. */
		pdfTaken?: boolean;
		/** The AI draft (issue #22): whether AI is on, and the household's saved summary fields to start from. */
		draft: { available: boolean; options: SummaryOptions };
		/** Called when the member's own text was brought back after a reload, so the page can open the fold. */
		onresume?: () => void;
	} = $props();

	const languageName: Record<Language, () => string> = {
		sv: () => m.language_sv(),
		en: () => m.language_en()
	};
	/** The language's name inside a sentence ("på svenska"). */
	const languageInline: Record<Language, () => string> = {
		sv: () => m.language_sv_inline(),
		en: () => m.language_en_inline()
	};

	let templates = $derived(saved.length > 0 ? saved : [defaultTemplate()]);

	// The choices start from the first template, Swedish (spec 7.6) and the
	// newest link in that language; after that they are the member's.
	let templateId = $state(untrack(() => templates[0].id));
	let language = $state<Language>('sv');
	let linkId = $state(untrack(() => links.find((l) => l.language === 'sv')?.id ?? ''));

	let template = $derived(templates.find((t) => t.id === templateId) ?? templates[0]);
	let chosen = $derived(templateBody(template, language));
	/** Which languages the chosen template is written in. */
	let written = $derived<Record<Language, boolean>>({
		sv: Boolean(template.body_sv?.trim()),
		en: Boolean(template.body_en?.trim())
	});
	let link = $derived(links.find((l) => l.id === linkId) ?? null);
	let fullContext = $derived<MessageContext>({ ...context, summaryLink: link?.url ?? null });
	let subject = $derived(messageSubject(fullContext, chosen.language));

	function compose(): string {
		return fillTemplate(chosen.body, placeholderValues(fullContext, chosen.language));
	}

	let body = $state(untrack(compose));
	/** The text as the template last filled it in, to tell the member's own edits from it. */
	let composed = $state(untrack(() => body));
	let textarea = $state<HTMLTextAreaElement>();

	/**
	 * One step back for the text: the member's own text (or an AI draft) that
	 * a refill or a draft replaced, with the choices it was written under.
	 * Plain template text never takes its place, and a second draft keeps the
	 * first undo, so undo always leads back to what the member wrote.
	 */
	let undo = $state<StoredUndo | null>(null);

	/** One live region for everything the composer says, so screen readers hear each change. */
	let announcement = $state('');
	function announce(text: string) {
		// A repeat of the same words would not be read again.
		announcement = announcement === text ? `${text}\u00a0` : text;
	}

	/** The choices as they were before the member changed one, for the undo. */
	let previous = $state(untrack(() => ({ templateId, language, linkId })));

	function refill() {
		const replaced = body;
		const own = replaced.trim() !== '' && replaced !== composed;
		const before = previous;
		body = compose();
		composed = body;
		previous = { templateId, language, linkId };
		copied = null;
		// Only the member's own text (or a draft) is worth going back to; a
		// refill over plain template text keeps the undo there already.
		if (own && replaced !== body) {
			undo = { text: replaced, ...before, reason: 'refill' };
			announce(m.message_refilled());
		}
	}

	function changeLanguage() {
		// Follow the language with the link when the household has one in it.
		if (link && link.language !== language) {
			linkId = links.find((l) => l.language === language)?.id ?? linkId;
		}
		refill();
	}

	function takeBack() {
		if (!undo) return;
		templateId = undo.templateId;
		language = undo.language;
		linkId = undo.linkId;
		previous = { templateId, language, linkId };
		composed = compose();
		body = undo.text;
		undo = null;
		copied = null;
		textarea?.focus();
	}

	/** Set once the member copied the message or opened it somewhere. */
	let offered = $state(false);
	let copied = $state<'ok' | 'failed' | null>(null);
	let saving = $state(false);

	async function copy(select = true): Promise<void> {
		try {
			await navigator.clipboard.writeText(body);
			copied = 'ok';
			offered = true;
			announce(m.message_copied());
		} catch {
			// Select the text so the phone's own Copy is one tap away.
			copied = 'failed';
			if (select) {
				textarea?.focus();
				textarea?.select();
			}
			announce(m.message_copy_failed());
		}
	}

	/** The usual path in one tap: copy, then the source opens in a new tab to paste in. */
	function copyAndOpen() {
		// Started inside the tap, before the new tab takes focus.
		void copy(false);
		offered = true;
	}

	function linkName(l: ShareLink): string {
		return m.message_link_option({
			name: l.label || m.message_link_unnamed({ date: formatDate(l.created_at) }),
			language: languageInline[l.language](),
			date: formatDate(l.expires_at)
		});
	}

	/** "The summary is attached as a PDF", in the message's language. */
	let attachedLine = $derived(m.message_pdf_attached_line({}, { locale: chosen.language }));
	let hasAttachedLine = $derived(body.includes(attachedLine));

	function addAttachedLine() {
		body = `${body.trimEnd()}\n\n${attachedLine}`;
		copied = null;
	}

	/** The chosen link goes to a summary in another language than the letter. */
	let linkMismatch = $derived(link && link.language !== chosen.language ? link.language : null);

	// ---- The letter is shown whole (no scroll inside the scrolling page) ----

	const growsByItself = typeof CSS !== 'undefined' && CSS.supports('field-sizing', 'content');
	$effect(() => {
		void body;
		if (growsByItself || !textarea) return;
		textarea.style.height = 'auto';
		textarea.style.height = `${textarea.scrollHeight + 2}px`;
	});

	/** Shown from 4 000 characters, so the limit is seen before it is crossed. */
	const COUNT_FROM = 4000;
	let numberFormat = new Intl.NumberFormat(getLocale());

	// ---- Kept through a reload (the member leaves to paste at the source) ----

	let restored = false;
	onMount(() => {
		let kept: StoredMessage | null = null;
		try {
			kept = parseStoredMessage(sessionStorage.getItem(storedMessageKey(listingId)), {
				templateIds: templates.map((t) => t.id),
				linkIds: links.map((l) => l.id)
			});
		} catch {
			// Storage off (private mode): the composer starts afresh.
		}
		if (kept) {
			templateId = kept.templateId;
			language = kept.language;
			linkId = kept.linkId;
			previous = { templateId, language, linkId };
			composed = compose();
			body = kept.body;
			offered = kept.offered;
			undo = kept.undo;
			if (kept.offered || kept.body !== composed) onresume?.();
		}
		restored = true;
	});

	$effect(() => {
		const state: StoredMessage = { body, templateId, language, linkId, offered, undo };
		const changed = state.offered || state.body !== composed || state.undo !== null;
		if (!restored) return;
		try {
			const key = storedMessageKey(listingId);
			if (changed) sessionStorage.setItem(key, JSON.stringify(state));
			else sessionStorage.removeItem(key);
		} catch {
			// Storage full or off: nothing is kept, the composer still works.
		}
	});

	// ---- The AI draft (issue #22) ----

	// "Sent separately" is the summary's word for the documents ready; here
	// it would not say what the model gets.
	function fieldLabel(field: SummaryField): string {
		return field === 'documents' ? m.message_ai_field_documents() : summaryFieldLabel(field);
	}

	const ABOUT_FIELDS: SummaryField[] = [
		'names',
		'intro',
		'employment',
		'housing',
		'references',
		'pets_smoking',
		'documents'
	];
	const MONEY_FIELDS: SummaryField[] = ['income', 'ratio'];

	// The fields start from the household's saved summary defaults; only the
	// ticked ones are sent.
	let fields = $state<SummaryField[]>(
		untrack(() => SUMMARY_FIELDS.filter((f) => draft.options.fields.includes(f)))
	);
	let savings = $state<SavingsMode>(untrack(() => draft.options.savings));
	let editingFields = $state(false);

	/** "Namn, Inkomster, Sparande (spann)": what AI will be given, in one line. */
	let uses = $derived.by(() => {
		const names = SUMMARY_FIELDS.filter((f) => fields.includes(f)).map(fieldLabel);
		if (savings === 'range') names.push(summaryFieldLabel('savings_range'));
		if (savings === 'exact') names.push(summaryFieldLabel('savings'));
		return names;
	});

	let drafting = $state(false);
	let draftProblem = $state<string | null>(null);

	function draftErrorText(problem: string): string {
		switch (problem) {
			case 'off':
				return m.message_ai_off();
			case 'empty':
				return m.message_ai_empty();
			case 'too_long':
				return m.message_ai_too_long();
			case 'personnummer':
				return m.message_ai_personnummer();
			default:
				return m.message_ai_failed();
		}
	}

	const submitDraft: SubmitFunction = ({ cancel }) => {
		// The button stays focusable while busy (aria-disabled), so a second
		// press is ignored here instead.
		if (drafting || tooLong) {
			cancel();
			return;
		}
		drafting = true;
		draftProblem = null;
		announce(m.message_ai_working());
		// Not update(): the page's form result would reset the composer's choices.
		return async ({ result }) => {
			drafting = false;
			const answer: unknown =
				result.type === 'success' || result.type === 'failure' ? result.data : undefined;
			const { draft: text, draftError: problem } = (answer ?? {}) as {
				draft?: unknown;
				draftError?: unknown;
			};
			if (result.type === 'success' && typeof text === 'string') {
				if (undo?.reason !== 'draft') {
					undo = { text: body, templateId, language, linkId, reason: 'draft' };
				}
				body = text;
				copied = null;
				announce(m.message_ai_done());
				await tick();
				if (textarea) {
					textarea.focus({ preventScroll: true });
					textarea.setSelectionRange(0, 0);
					textarea.scrollTop = 0;
					// The letter's start, not wherever the button was.
					textarea.scrollIntoView({ block: 'start' });
				}
			} else {
				draftProblem =
					result.type === 'failure' && typeof problem === 'string' ? problem : 'failed';
				announce(draftErrorText(draftProblem));
			}
		};
	};

	// ---- Sending ----

	let contactSources = $derived(sources.filter((s): s is typeof s & { url: string } => !!s.url));
	/** The listing's own page is where the message is usually pasted, so it gets the button. */
	let mainSource = $derived(contactSources[0] ?? null);
	let tooLong = $derived(body.length > MESSAGE_MAX);

	$effect(() => {
		if (sentSaved) untrack(() => announce(m.message_saved_sent()));
	});
	$effect(() => {
		if (sentError) untrack(() => announce(m.error_generic()));
	});
</script>

<!-- The listing page puts this under its own heading, in a fold. -->
<div class="composer">
	<p class="visually-hidden" role="status">{announcement}</p>

	<div class="choices">
		{#if templates.length > 1}
			<label>
				{m.message_template_label()}
				<select bind:value={templateId} onchange={refill}>
					{#each templates as t (t.id)}
						<option value={t.id}>{t.name}</option>
					{/each}
				</select>
			</label>
		{/if}
		<fieldset class="language">
			<legend>{m.message_language_label()}</legend>
			{#each ['sv', 'en'] as const as option (option)}
				<label class="checkbox">
					<input
						type="radio"
						name="message-language"
						value={option}
						bind:group={language}
						onchange={changeLanguage}
					/>
					<span>
						{languageName[option]()}
						{#if !written[option]}
							<span class="muted small">({m.message_language_missing()})</span>
						{/if}
					</span>
				</label>
			{/each}
		</fieldset>
		{#if links.length > 0}
			<label>
				{m.message_link_label()}
				<select bind:value={linkId} onchange={refill}>
					<option value="">{m.message_link_none()}</option>
					{#each links as l (l.id)}
						<option value={l.id}>{linkName(l)}</option>
					{/each}
				</select>
			</label>
		{/if}
	</div>
	{#if links.length === 0}
		<p class="muted small">
			{m.message_no_links()}
			<a href={resolve('/(app)/finances/summary')}>{m.message_create_link()}</a>
		</p>
	{/if}
	{#if chosen.language !== language}
		<p class="small fallback">
			{m.message_fallback_language({ language: languageInline[chosen.language]() })}
		</p>
	{/if}
	{#if linkMismatch}
		<p class="small fallback">
			{m.message_link_other_language({ language: languageInline[linkMismatch]() })}
			<a href={resolve('/(app)/finances/summary')}>
				{m.message_link_create_other({ language: languageInline[chosen.language]() })}
			</a>
		</p>
	{/if}

	{#if pdfTaken && !hasAttachedLine}
		<div class="small attach-offer">
			<span>{m.message_pdf_attached_offer()}</span>
			<button type="button" class="link" onclick={addAttachedLine}>
				{m.message_pdf_attached_add()}
			</button>
		</div>
	{/if}

	<label>
		{m.message_body_label()}
		<textarea
			bind:this={textarea}
			bind:value={body}
			rows="12"
			lang={chosen.language}
			readonly={drafting}
			aria-busy={drafting}
			aria-describedby={tooLong ? 'message-hint message-length' : 'message-hint'}
			aria-invalid={tooLong ? true : undefined}
			oninput={() => (copied = null)}></textarea>
	</label>
	<p class="muted small" id="message-hint">{m.message_body_hint()}</p>
	{#if body.length >= COUNT_FROM}
		<p class="small count" class:error={tooLong} id="message-length">
			{m.message_length({
				count: numberFormat.format(body.length),
				max: numberFormat.format(MESSAGE_MAX)
			})}
			{#if tooLong}{m.message_sent_invalid()}{/if}
		</p>
	{/if}

	{#if undo}
		<div class="undo-slip">
			<span>{undo.reason === 'draft' ? m.message_ai_done() : m.message_refilled()}</span>
			<button type="button" class="link" onclick={takeBack}>
				{undo.reason === 'draft' ? m.message_ai_undo() : m.message_undo()}
			</button>
		</div>
	{/if}

	<div class="send">
		{#if mainSource}
			<a
				class="button"
				href={mainSource.url}
				target="_blank"
				rel="noopener noreferrer external"
				onclick={copyAndOpen}
			>
				{m.message_copy_open_at({ source: sourceText(mainSource.source) })}
			</a>
			<button type="button" class="secondary" onclick={() => copy()}>{m.message_copy()}</button>
		{:else}
			<button type="button" onclick={() => copy()}>{m.message_copy()}</button>
			<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- a mailto: link -->
			<a class="button secondary" href={mailtoLink(subject, body)} onclick={() => (offered = true)}>
				{m.message_open_email()}
			</a>
		{/if}
	</div>
	{#if copied === 'ok'}<p class="success">{m.message_copied()}</p>{/if}
	{#if copied === 'failed'}<p class="copy-failed">{m.message_copy_failed()}</p>{/if}

	{#if mainSource}
		<p class="small sources">
			<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- a mailto: link -->
			<a href={mailtoLink(subject, body)} onclick={() => (offered = true)}>
				{m.message_open_email()}
			</a>
			{#each contactSources.slice(1) as s (s.source)}
				·
				<a
					href={s.url}
					target="_blank"
					rel="noopener noreferrer external"
					onclick={() => (offered = true)}
				>
					{m.listing_open_at({ source: sourceText(s.source) })}
				</a>
			{/each}
		</p>
	{/if}
	<p class="muted small">{m.message_intro()}</p>

	{#if offered && !tooLong}
		<form
			method="POST"
			action="?/sent"
			class="sent"
			use:enhance={() => {
				saving = true;
				return async ({ result, update }) => {
					await update({ reset: false });
					saving = false;
					if (result.type === 'success') {
						offered = false;
						copied = null;
						undo = null;
						composed = body;
					}
				};
			}}
		>
			<h3>{m.message_sent_title()}</h3>
			<p class="small">{m.message_sent_hint()}</p>
			<input type="hidden" name="body" value={body} />
			{#if shouldMarkApplied(status)}
				<label class="checkbox">
					<input type="checkbox" name="applied" checked />
					{m.message_mark_applied()}
				</label>
			{/if}
			<button type="submit" class="secondary" disabled={saving}>
				{saving ? m.message_saving_sent() : m.message_save_sent()}
			</button>
		</form>
	{/if}
	{#if sentSaved && !offered}<p class="success">{m.message_saved_sent()}</p>{/if}
	{#if sentError}<p class="error">{m.error_generic()}</p>{/if}

	{#if draft.available}
		<details class="ai-draft">
			<summary>{m.message_ai_title()}</summary>
			<form method="POST" action="?/draft" use:enhance={submitDraft}>
				<p class="small privacy">{m.message_ai_privacy()}</p>
				<input type="hidden" name="body" value={body} />
				<input type="hidden" name="language" value={chosen.language} />
				<p class="small uses">
					<span>
						{uses.length > 0
							? m.message_ai_uses({ fields: uses.join(', ') })
							: m.message_ai_uses_none()}
					</span>
					<button
						type="button"
						class="link"
						aria-expanded={editingFields}
						aria-controls="ai-fields"
						aria-label={`${editingFields ? m.message_ai_fields_done() : m.message_ai_fields_change()}: ${m.message_ai_fields_object()}`}
						onclick={() => (editingFields = !editingFields)}
					>
						{editingFields ? m.message_ai_fields_done() : m.message_ai_fields_change()}
					</button>
				</p>
				<!-- Hidden, not removed: the ticked boxes are what the form sends. -->
				<div class="field-groups" id="ai-fields" hidden={!editingFields}>
					<fieldset class="fields">
						<legend>{m.message_ai_group_about()}</legend>
						{#each ABOUT_FIELDS as field (field)}
							<label class="checkbox">
								<input type="checkbox" name="f" value={field} bind:group={fields} />
								{fieldLabel(field)}
							</label>
						{/each}
					</fieldset>
					<fieldset class="fields">
						<legend>{m.message_ai_group_money()}</legend>
						{#each MONEY_FIELDS as field (field)}
							<label class="checkbox">
								<input type="checkbox" name="f" value={field} bind:group={fields} />
								{fieldLabel(field)}
							</label>
						{/each}
						<label class="savings">
							{m.summary_savings_legend()}
							<select name="savings" bind:value={savings}>
								<option value="none">{m.message_ai_savings_none()}</option>
								<option value="range">{m.summary_savings_range()}</option>
								<option value="exact">{m.summary_savings_exact()}</option>
							</select>
						</label>
					</fieldset>
				</div>
				<button
					type="submit"
					class="secondary"
					aria-disabled={drafting || tooLong}
					aria-describedby={tooLong ? 'draft-too-long' : undefined}
				>
					{drafting ? m.message_ai_writing() : m.message_ai_write()}
				</button>
				{#if tooLong}
					<p class="muted small" id="draft-too-long">{m.message_ai_too_long()}</p>
				{/if}
				{#if draftProblem}<p class="error">{draftErrorText(draftProblem)}</p>{/if}
			</form>
		</details>
	{/if}

	<p class="small manage">
		<a href={resolve('/(app)/finances/templates')}>{m.message_manage_templates()}</a>
	</p>
</div>

<style>
	.composer > p,
	.composer h3 {
		margin: 0 0 0.75rem;
	}

	.choices {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(12rem, 1fr));
		gap: 0.75rem;
		align-items: start;
		margin-bottom: 0.75rem;
	}

	fieldset.language {
		display: flex;
		flex-wrap: wrap;
		gap: 0.25rem 1rem;
		margin: 0;
		padding: 0;
		border: 0;
	}

	fieldset.language legend {
		width: 100%;
		margin-bottom: 0.25rem;
		padding: 0;
		font-family: var(--font-label);
		font-size: 1rem;
		font-weight: 700;
		letter-spacing: 0.02em;
		text-transform: none;
	}

	fieldset.language label {
		min-height: 2.75rem;
		align-items: center;
	}

	/* The whole letter shows, so the member sees what they copy; the page scrolls, not the box. */
	textarea {
		line-height: 1.45;
		margin-top: 0.25rem;
		field-sizing: content;
		min-height: calc(12lh + 1rem);
		resize: none;
	}

	/* Plain counter in carbon, read before the limit is crossed. */
	.count {
		font-variant-numeric: tabular-nums;
	}

	.composer > label {
		margin-bottom: 0.25rem;
	}

	.send {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		margin-bottom: 0.75rem;
	}

	.send button,
	.send a {
		min-height: 2.75rem;
	}

	/* A row like the undo slip, so the 44px button does not stretch a line of text. */
	.attach-offer {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0 0.75rem;
		margin: 0 0 0.75rem;
	}

	.attach-offer button,
	.undo-slip button,
	.ai-draft .uses button {
		min-height: 2.75rem;
		min-width: 2.75rem;
	}

	/* A next step, not an alarm: the text is already selected. */
	.copy-failed {
		color: var(--color-text);
	}

	form.sent label.checkbox {
		min-height: 2.75rem;
		align-items: center;
	}

	/* Text links still get a thumb-sized hit area. */
	.sources a,
	.manage a {
		display: inline-flex;
		align-items: center;
		min-height: 2.75rem;
		white-space: nowrap;
	}

	.sources,
	.manage {
		margin-top: -0.5rem;
	}

	/* A template without the chosen language: said plainly, not as a footnote. */
	.fallback {
		color: var(--color-text);
	}

	.ai-draft {
		margin: 0.75rem 0;
	}

	.ai-draft summary {
		min-height: 2.75rem;
		display: flex;
		align-items: center;
		font-weight: 700;
		cursor: pointer;
	}

	.ai-draft form {
		gap: 0.5rem;
	}

	.ai-draft form p {
		margin: 0;
	}

	/* What goes to the AI provider is said in body ink, before anything is chosen. */
	.ai-draft .privacy {
		color: var(--color-text);
	}

	.ai-draft .uses {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0 0.75rem;
	}

	.field-groups {
		display: grid;
		gap: 0.75rem;
	}

	.field-groups[hidden] {
		display: none;
	}

	/* Two columns even on a 320px phone, so the message box stays near. */
	.ai-draft fieldset.fields {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(min(100%, 8rem), 1fr));
		gap: 0.25rem 0.75rem;
		margin: 0;
		padding: 0;
		border: 0;
	}

	/* As the language legend above: a field group's name, not a heading. */
	.ai-draft fieldset.fields legend {
		width: 100%;
		margin-bottom: 0.25rem;
		padding: 0;
		font-family: var(--font-label);
		font-size: 1rem;
		font-weight: 700;
		letter-spacing: 0.02em;
		text-transform: none;
	}

	.ai-draft fieldset.fields label.savings {
		grid-column: 1 / -1;
	}

	.ai-draft fieldset.fields label.checkbox {
		min-height: 2.75rem;
		align-items: center;
	}

	.ai-draft button {
		min-height: 2.75rem;
	}

	.ai-draft button[type='submit'] {
		justify-self: start;
	}

	/* Busy, not disabled: still focusable, so a screen reader keeps its place.
	   Readable at full strength; the dashed edge says it is waiting. */
	.ai-draft button[aria-disabled='true'] {
		border-style: dashed;
		cursor: default;
	}

	/* While a draft is written the text stays readable; a dashed keyline says it is busy. */
	textarea[readonly] {
		border-style: dashed;
		border-color: var(--color-keyline);
	}

	.undo-slip {
		margin-top: 0.25rem;
	}

	form.sent {
		border-top: 2px dashed var(--color-keyline);
		padding-top: 0.75rem;
		margin: 0.75rem 0;
		gap: 0.5rem;
	}

	form.sent h3,
	form.sent p {
		margin: 0;
	}

	form.sent button {
		justify-self: start;
	}

	.manage {
		margin-bottom: 0;
	}
</style>
