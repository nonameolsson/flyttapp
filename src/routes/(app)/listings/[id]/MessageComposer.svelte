<script lang="ts">
	import { untrack } from 'svelte';
	import { enhance, type SubmitFunction } from '$app/forms';
	import { resolve } from '$app/paths';
	import { SUMMARY_FIELDS, type SummaryOptions } from '#lib/finance/finance.ts';
	import { summaryFieldLabel } from '#lib/finance/summary.ts';
	import { formatDate, sourceText } from '#lib/listings/labels.ts';
	import {
		defaultTemplate,
		fillTemplate,
		mailtoLink,
		MESSAGE_MAX,
		messageSubject,
		placeholderValues,
		shouldMarkApplied,
		templateBody,
		type MessageContext,
		type MessageTemplate
	} from '#lib/messages.ts';
	import { m } from '#lib/paraglide/messages.js';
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
		context,
		templates: saved,
		links,
		status,
		sources,
		sentSaved = false,
		sentError = false,
		pdfTaken = false,
		draft
	}: {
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
	} = $props();

	const languageName: Record<Language, () => string> = {
		sv: () => m.language_sv(),
		en: () => m.language_en()
	};

	let templates = $derived(saved.length > 0 ? saved : [defaultTemplate()]);

	// The choices start from the first template, Swedish (spec 7.6) and the
	// newest link in that language; after that they are the member's.
	let templateId = $state(untrack(() => templates[0].id));
	let language = $state<Language>('sv');
	let linkId = $state(untrack(() => links.find((l) => l.language === 'sv')?.id ?? ''));

	let template = $derived(templates.find((t) => t.id === templateId) ?? templates[0]);
	let chosen = $derived(templateBody(template, language));
	let link = $derived(links.find((l) => l.id === linkId) ?? null);
	let fullContext = $derived<MessageContext>({ ...context, summaryLink: link?.url ?? null });
	let subject = $derived(messageSubject(fullContext, chosen.language));

	function compose(): string {
		return fillTemplate(chosen.body, placeholderValues(fullContext, chosen.language));
	}

	let body = $state(untrack(compose));

	function refill() {
		body = compose();
		copied = null;
		drafted = false;
		beforeDraft = null;
	}

	function changeLanguage() {
		// Follow the language with the link when the household has one in it.
		if (link && link.language !== language) {
			linkId = links.find((l) => l.language === language)?.id ?? linkId;
		}
		refill();
	}

	/** Set once the member copied the message or opened it in email. */
	let offered = $state(false);
	let copied = $state<'ok' | 'failed' | null>(null);
	let saving = $state(false);

	async function copy() {
		try {
			await navigator.clipboard.writeText(body);
			copied = 'ok';
		} catch {
			copied = 'failed';
		}
		offered = true;
	}

	function linkName(l: ShareLink): string {
		return m.message_link_option({
			name: l.label || m.message_link_unnamed({ date: formatDate(l.created_at) }),
			language: languageName[l.language](),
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

	// The AI draft (issue #22). The finance fields start from the household's
	// saved summary defaults; only the ticked ones are sent.
	// "Sent separately" is the summary's word for the documents ready; here
	// it would not say what the model gets.
	function fieldLabel(field: SummaryField): string {
		return field === 'documents' ? m.message_ai_field_documents() : summaryFieldLabel(field);
	}
	let drafting = $state(false);
	let drafted = $state(false);
	/** The text before the last draft, so the member can go back to it. */
	let beforeDraft = $state<string | null>(null);
	let draftProblem = $state<string | null>(null);

	function draftErrorText(problem: string): string {
		switch (problem) {
			case 'off':
				return m.message_ai_off();
			case 'empty':
				return m.message_ai_empty();
			case 'too_long':
				return m.message_sent_invalid();
			case 'personnummer':
				return m.message_ai_personnummer();
			default:
				return m.message_ai_failed();
		}
	}

	const submitDraft: SubmitFunction = () => {
		drafting = true;
		drafted = false;
		draftProblem = null;
		// Not update(): the page's form result would reset the composer's choices.
		return ({ result }) => {
			drafting = false;
			const answer: unknown =
				result.type === 'success' || result.type === 'failure' ? result.data : undefined;
			const { draft: text, draftError: problem } = (answer ?? {}) as {
				draft?: unknown;
				draftError?: unknown;
			};
			if (result.type === 'success' && typeof text === 'string') {
				beforeDraft = body;
				body = text;
				drafted = true;
				copied = null;
			} else if (result.type === 'failure') {
				draftProblem = typeof problem === 'string' ? problem : 'failed';
			} else {
				draftProblem = 'failed';
			}
		};
	};

	function undoDraft() {
		if (beforeDraft === null) return;
		body = beforeDraft;
		beforeDraft = null;
		drafted = false;
		copied = null;
	}

	let contactSources = $derived(sources.filter((s) => s.url));
	let tooLong = $derived(body.length > MESSAGE_MAX);
</script>

<!-- The listing page puts this under its own heading, in a fold. -->
<div class="composer">
	<p class="muted small">{m.message_intro()}</p>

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
					{languageName[option]()}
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
		<p class="muted small" role="status">
			{m.message_fallback_language({ language: languageName[chosen.language]() })}
		</p>
	{/if}

	{#if pdfTaken && !hasAttachedLine}
		<p class="small attach-offer" role="status">
			{m.message_pdf_attached_offer()}
			<button type="button" class="link" onclick={addAttachedLine}>
				{m.message_pdf_attached_add()}
			</button>
		</p>
	{/if}

	{#if draft.available}
		<details class="ai-draft">
			<summary>{m.message_ai_title()}</summary>
			<form method="POST" action="?/draft" use:enhance={submitDraft}>
				<p class="muted small">{m.message_ai_intro()}</p>
				<input type="hidden" name="body" value={body} />
				<input type="hidden" name="language" value={chosen.language} />
				<fieldset class="fields">
					<legend>{m.message_ai_fields_legend()}</legend>
					{#each SUMMARY_FIELDS as field (field)}
						<label class="checkbox">
							<input
								type="checkbox"
								name="f"
								value={field}
								checked={draft.options.fields.includes(field)}
							/>
							{fieldLabel(field)}
						</label>
					{/each}
					<label class="savings">
						{m.summary_savings_legend()}
						<select name="savings" value={draft.options.savings}>
							<option value="none">{m.summary_savings_none()}</option>
							<option value="range">{m.summary_savings_range()}</option>
							<option value="exact">{m.summary_savings_exact()}</option>
						</select>
					</label>
				</fieldset>
				<p class="muted small">{m.message_ai_privacy()}</p>
				<button
					type="submit"
					class="secondary"
					disabled={drafting || tooLong}
					aria-describedby={tooLong ? 'draft-too-long' : undefined}
				>
					{drafting ? m.message_ai_writing() : m.message_ai_write()}
				</button>
				{#if tooLong}
					<p class="muted small" id="draft-too-long">{m.message_ai_too_long()}</p>
				{/if}
				{#if drafted}
					<p class="success" role="status">
						{m.message_ai_done()}
						{#if beforeDraft !== null}
							<button type="button" class="link" onclick={undoDraft}>
								{m.message_ai_undo()}
							</button>
						{/if}
					</p>
				{/if}
				{#if draftProblem}<p class="error" role="alert">{draftErrorText(draftProblem)}</p>{/if}
			</form>
		</details>
	{/if}

	<label>
		{m.message_body_label()}
		<textarea
			bind:value={body}
			rows="12"
			lang={chosen.language}
			readonly={drafting}
			aria-busy={drafting}
			aria-describedby="message-hint"
			aria-invalid={tooLong ? true : undefined}
			oninput={() => (copied = null)}></textarea>
	</label>
	<p class="muted small" id="message-hint">{m.message_body_hint()}</p>
	{#if tooLong}<p class="error" role="alert">{m.message_sent_invalid()}</p>{/if}

	<div class="send">
		<button type="button" onclick={copy}>{m.message_copy()}</button>
		<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- a mailto: link -->
		<a class="button secondary" href={mailtoLink(subject, body)} onclick={() => (offered = true)}>
			{m.message_open_email()}
		</a>
	</div>
	{#if copied === 'ok'}<p class="success" role="status">{m.message_copied()}</p>{/if}
	{#if copied === 'failed'}<p class="error" role="alert">{m.message_copy_failed()}</p>{/if}

	{#if contactSources.length > 0}
		<p class="small sources">
			{#each contactSources as s, i (s.source)}
				{#if i > 0}·{/if}
				<a href={s.url} target="_blank" rel="noopener noreferrer external">
					{m.listing_open_at({ source: sourceText(s.source) })}
				</a>
			{/each}
		</p>
	{/if}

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
					if (result.type === 'success') offered = false;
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
	{#if sentSaved && !offered}<p class="success" role="status">{m.message_saved_sent()}</p>{/if}
	{#if sentError}<p class="error" role="alert">{m.error_generic()}</p>{/if}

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

	textarea {
		line-height: 1.45;
		margin-top: 0.25rem;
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

	.attach-offer button {
		min-height: 2.75rem;
	}

	.sources a {
		white-space: nowrap;
	}

	.ai-draft {
		margin-bottom: 0.75rem;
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

	/* Two columns even on a phone, so the message box stays near. */
	.ai-draft fieldset.fields {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(min(100%, 9rem), 1fr));
		gap: 0.25rem 1rem;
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
		justify-self: start;
		min-height: 2.75rem;
	}

	textarea[readonly] {
		opacity: 0.6;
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
