<script lang="ts">
	import { onMount, tick, untrack } from 'svelte';
	import { enhance, type SubmitFunction } from '$app/forms';
	import { Autosave } from '#lib/autosave/autosave.svelte.ts';
	import { formText } from '#lib/form.ts';
	import SaveState from '#lib/autosave/SaveState.svelte';
	import { confirmed, kept as keepPage, refocus } from '#lib/optimistic/optimistic.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import {
		defaultTemplate,
		PLACEHOLDERS,
		TEMPLATE_LIMITS,
		unknownFields,
		withField,
		type Placeholder,
		type TemplateErrors,
		type TemplateProblem
	} from '#lib/messages.ts';
	import {
		parseTemplateDraft,
		templateDraft,
		templateDraftKey,
		type TemplateFields
	} from '#lib/template-draft.ts';
	import type { ActionData, PageData } from './$types';

	/** The household's message templates (spec 7.6), a part of the Ansökan page. */
	let {
		templates,
		form,
		userId
	}: { templates: PageData['templates']; form: ActionData; userId: string } = $props();

	/** The fields' names on the buttons that put them in a text. */
	const fieldName: Record<Placeholder, () => string> = {
		address: m.templates_put_address,
		rent: m.templates_put_rent,
		landlord: m.templates_put_landlord,
		move_in: m.templates_put_move_in,
		our_names: m.templates_put_our_names,
		summary_link: m.templates_put_summary_link
	};

	const fieldHelp: Record<Placeholder, () => string> = {
		address: () => m.templates_field_address(),
		rent: () => m.templates_field_rent(),
		landlord: () => m.templates_field_landlord(),
		move_in: () => m.templates_field_move_in(),
		our_names: () => m.templates_field_our_names(),
		summary_link: () => m.templates_field_summary_link()
	};

	// Which templates are open. Kept here, so a reload after a save can't fold up
	// the template being edited; one that came back from a post starts open.
	let opened = $state<Record<string, boolean>>(
		untrack(() => (form && 'template' in form && form.template ? { [form.template]: true } : {}))
	);

	// A saved template saves as each field is left; a new one is added with its button.
	/** True while the new template is being added; its button waits for the answer. */
	let adding = $state(false);
	const addTemplate: SubmitFunction = async (input) => {
		adding = true;
		const answered = await keepPage()(input);
		return async (answer) => {
			if (answer.result.type === 'success') {
				draft = null;
				forget();
			}
			await answered?.(answer);
			// The emptied form's texts, for the note about unknown fields.
			if (answer.result.type === 'success') written = {};
			adding = false;
			// The answer takes the keyboard's place away from the button.
			void refocus(() => input.submitter);
		};
	};

	// A new template not added yet stays on this device, so leaving the page loses nothing.
	let draft = $state.raw<TemplateFields | null>(null);
	function forget() {
		try {
			localStorage.removeItem(templateDraftKey(userId));
		} catch {
			// Storage off: nothing was kept.
		}
	}
	/** The buttons need JavaScript. */
	let ready = $state(false);
	onMount(() => {
		ready = true;
		// What came back from a post is newer.
		if (form && 'templateValues' in form) return;
		try {
			draft = parseTemplateDraft(localStorage.getItem(templateDraftKey(userId)), Date.now());
		} catch {
			// Storage off: nothing was kept.
		}
	});
	function keep(event: Event) {
		const values = new FormData(event.currentTarget as HTMLFormElement);
		const now = {
			name: formText(values, 'name'),
			body_sv: formText(values, 'body_sv'),
			body_en: formText(values, 'body_en')
		};
		const raw = templateDraft(now, startFields, Date.now());
		try {
			if (raw) localStorage.setItem(templateDraftKey(userId), raw);
			else forget();
		} catch {
			// Storage off or full: the page still holds the text.
		}
	}

	/** Each text as it stands in its box, once it has been written in. */
	let written = $state<Record<string, string>>({});

	/** The text a field did not fit in, until it is changed. */
	let full = $state<string | null>(null);

	/** Puts a field in a text where the cursor is, or last in a text not touched yet. */
	const touched = new WeakSet<HTMLTextAreaElement>();
	async function put(id: string, field: Placeholder) {
		const box = document.getElementById(id) as HTMLTextAreaElement;
		const at = touched.has(box) ? [box.selectionStart, box.selectionEnd] : [];
		const end = box.value.length;
		const { text, cursor } = withField(box.value, field, at[0] ?? end, at[1] ?? end);
		full = text.length > TEMPLATE_LIMITS.body ? id : null;
		if (full) return;
		box.value = text;
		// Kept or saved like a typed change.
		box.dispatchEvent(new Event('input', { bubbles: true }));
		box.dispatchEvent(new Event('change', { bubbles: true }));
		await tick();
		box.focus();
		box.setSelectionRange(cursor, cursor);
	}

	// Not reactive on purpose: each Autosave holds its own state, and the map only finds it.
	// eslint-disable-next-line svelte/prefer-svelte-reactivity
	const saves = new Map<string, Autosave>();
	function saveFor(id: string): Autosave {
		let save = saves.get(id);
		if (!save) saves.set(id, (save = new Autosave({ slip: true })));
		return save;
	}

	/** This form's latest answer: from this visit's autosaves, or the page's `form`. */
	function answerFor(key: string): Record<string, unknown> | null {
		const answer = key === 'new' ? undefined : saveFor(key).answer;
		if (answer !== undefined) return answer;
		return form && 'template' in form && form.template === key ? form : null;
	}

	type Fields = { name: string; body_sv: string; body_en: string };

	/**
	 * The submitted values when a post without JavaScript (or adding) came back with
	 * errors, else the stored template. Autosave answers are left out: the fields
	 * already hold what was typed, and a late answer must not overwrite it.
	 */
	function fields(key: string, stored: Fields): Fields {
		if (form && 'templateValues' in form && form.templateValues && form.template === key) {
			const v = form.templateValues as Record<string, string | null>;
			return { name: v.name ?? '', body_sv: v.body_sv ?? '', body_en: v.body_en ?? '' };
		}
		return stored;
	}

	function errorsOf(key: string): TemplateErrors {
		const answer = answerFor(key);
		return (answer && 'errors' in answer && (answer.errors as TemplateErrors)) || {};
	}

	function problemText(problem: TemplateProblem): string {
		switch (problem) {
			case 'personnummer':
				return m.finances_error_personnummer();
			case 'too_long':
				return m.template_error_too_long();
			case 'empty':
				return m.template_error_empty();
			default:
				return m.template_error_name();
		}
	}

	const starter = defaultTemplate();
	const blank: Fields = { name: '', body_sv: '', body_en: '' };
	// The first template starts from the standard message, so there is something to adapt.
	let startFields = $derived(
		templates.length === 0
			? { name: '', body_sv: starter.body_sv ?? '', body_en: starter.body_en ?? '' }
			: blank
	);
	let newFields = $derived(draft ?? startFields);
</script>

{#snippet templateForm(key: string, stored: Fields)}
	{@const values = fields(key, stored)}
	{@const errors = errorsOf(key)}
	{@const isNew = key === 'new'}
	{@const save = isNew ? null : saveFor(key)}
	<form
		method="POST"
		action={isNew ? '?/addTemplate' : '?/saveTemplate'}
		novalidate={!isNew}
		oninput={isNew ? keep : undefined}
		use:enhance={save ? save.submit : addTemplate}
		{@attach (node: HTMLFormElement) => save?.form(node)}
	>
		{#if key !== 'new'}<input type="hidden" name="id" value={key} />{/if}
		<label>
			{m.template_name_label()}
			<input
				name="name"
				defaultValue={values.name}
				maxlength={TEMPLATE_LIMITS.name}
				required
				aria-invalid={errors.name ? true : undefined}
				aria-describedby={errors.name ? `name-error-${key}` : undefined}
			/>
		</label>
		{#if errors.name}
			<p class="error" role="alert" id="name-error-{key}">{problemText(errors.name)}</p>
		{/if}
		{#each ['body_sv', 'body_en'] as const as field (field)}
			{@const id = `${field}-${key}`}
			{@const label = field === 'body_sv' ? m.template_body_sv_label() : m.template_body_en_label()}
			{@const unknown = unknownFields(written[id] ?? values[field])}
			<label for={id}>
				{label}
				<textarea
					{id}
					onfocus={(event) => touched.add(event.currentTarget)}
					oninput={(event) => {
						written[id] = event.currentTarget.value;
						if (full === id) full = null;
					}}
					name={field}
					rows="9"
					maxlength={TEMPLATE_LIMITS.body}
					lang={field === 'body_sv' ? 'sv' : 'en'}
					aria-invalid={errors[field] || errors.body ? true : undefined}
					aria-describedby={[
						errors[field] ? `${field}-error-${key}` : null,
						unknown.length > 0 ? `unknown-${id}` : null
					]
						.filter(Boolean)
						.join(' ') || undefined}
					defaultValue={values[field]}></textarea>
			</label>
			<!-- With JavaScript only; without it the names in the list above can be typed. -->
			{#if ready}
				<div class="put" role="group" aria-label="{m.templates_put_label()}, {label}">
					{#each PLACEHOLDERS as name (name)}
						<!-- The text keeps the cursor while a button is pressed. -->
						<button
							type="button"
							class="chip"
							aria-controls={id}
							onmousedown={(event) => event.preventDefault()}
							onclick={() => put(id, name)}
						>
							+ {fieldName[name]()}
						</button>
					{/each}
				</div>
			{/if}
			{#if full === id}
				<p class="small unknown" role="alert">{m.templates_put_full()}</p>
			{/if}
			{#if unknown.length > 0}
				<p class="small unknown" id="unknown-{id}">
					{m.templates_unknown({ fields: unknown.map((name) => `{${name}}`).join(', ') })}
				</p>
			{/if}
			{#if errors[field]}
				<p class="error" role="alert" id="{field}-error-{key}">{problemText(errors[field])}</p>
			{/if}
		{/each}
		{#if errors.body}<p class="error" role="alert">{problemText(errors.body)}</p>{/if}
		<div class="actions">
			{#if save}
				<SaveState {save} />
				<noscript><button type="submit">{m.template_save()}</button></noscript>
				{#if form && 'templateSaved' in form && form.templateSaved && form.template === key}
					<p class="success" role="status">{m.template_saved()}</p>
				{/if}
			{:else}
				{#if form && 'templateFailed' in form && form.templateFailed && form.template === key}
					<p class="error" role="alert">{m.error_generic()}</p>
				{/if}
				<button type="submit" class="secondary" disabled={adding}>
					{adding ? m.template_saving() : m.template_add()}
				</button>
			{/if}
		</div>
	</form>
{/snippet}

<section id="templates" aria-labelledby="templates-title">
	<h2 id="templates-title" class="section-title">{m.templates_title()}</h2>
	<p>{m.templates_intro()}</p>

	<details class="card fields">
		<summary><h3>{m.templates_fields_title()}</h3></summary>
		<dl>
			{#each PLACEHOLDERS as name (name)}
				<dt><code>{`{${name}}`}</code></dt>
				<dd><strong>{fieldName[name]()}.</strong> {fieldHelp[name]()}</dd>
			{/each}
		</dl>
		<p class="muted small">{m.templates_fields_missing()}</p>
	</details>

	{#if form && 'templateRemoved' in form && form.templateRemoved}
		<p class="success" role="status">{m.template_removed()}</p>
	{/if}
	{#if form && 'templateAdded' in form && form.templateAdded}
		<p class="success" role="status">{m.template_saved()}</p>
	{/if}

	{#each templates as template (template.id)}
		<section class="card" aria-label={template.name}>
			<details bind:open={opened[template.id]}>
				<summary><h3>{template.name}</h3></summary>
				{@render templateForm(template.id, {
					name: template.name,
					body_sv: template.body_sv ?? '',
					body_en: template.body_en ?? ''
				})}
				<form
					method="POST"
					action="?/removeTemplate"
					use:enhance={confirmed(() => m.template_remove_confirm({ name: template.name }))}
					class="inline"
				>
					<input type="hidden" name="id" value={template.id} />
					<button type="submit" class="danger">{m.template_remove()}</button>
				</form>
			</details>
		</section>
	{/each}

	<section class="card">
		<h3>{m.template_add_title()}</h3>
		{#if templates.length === 0}<p class="muted">{m.templates_none()}</p>{/if}
		{#if draft}<p class="muted small">{m.template_draft_kept()}</p>{/if}
		{@render templateForm('new', newFields)}
	</section>
</section>

<style>
	summary h3 {
		margin: 0;
		font-size: 0.95rem;
	}

	details > summary {
		min-height: 2.75rem;
		cursor: pointer;
	}

	details[open] > summary {
		margin-bottom: 0.75rem;
	}

	.fields dl {
		display: grid;
		grid-template-columns: auto 1fr;
		gap: 0.5rem 0.75rem;
		margin: 0 0 0.75rem;
	}

	.fields dt code {
		font-family: var(--font-carbon);
		font-weight: 700;
		color: var(--color-carbon);
		white-space: nowrap;
	}

	.fields dd {
		margin: 0;
	}

	@media (max-width: 30rem) {
		.fields dl {
			grid-template-columns: 1fr;
			gap: 0.1rem;
		}

		.fields dt code {
			overflow-wrap: anywhere;
			white-space: normal;
		}

		.fields dd {
			margin-bottom: 0.5rem;
		}
	}

	.put {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		margin-top: -0.25rem;
	}

	.put .chip {
		min-height: 2.75rem;
	}

	.unknown {
		margin: 0;
		color: var(--color-error);
	}

	.actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.75rem;
	}

	.actions p {
		margin: 0;
	}

	textarea {
		line-height: 1.45;
	}
</style>
