<script lang="ts">
	// Reads a landlord's pasted reply (issue #159; spec 7.3, 7.5, 7.7): AI
	// suggests a status, a viewing time, a last day and the documents asked
	// for, each with the landlord's own words. Nothing is saved until the
	// member saves that suggestion, through the page's own form actions, so the
	// history and the reminders work as when it is typed in. The listing page
	// puts this under its own heading, in a fold.
	import { tick } from 'svelte';
	import { enhance } from '$app/forms';
	import type { SubmitFunction } from '$app/forms';
	import { refreshAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { applicationItemLabel } from '#lib/finance/summary.ts';
	import { formatNumber, statusLabel } from '#lib/listings/labels.ts';
	import {
		MAX_REPLY_CHARS,
		statusQuote,
		suggestedStatus,
		viewingValue,
		type ReadReply,
		type ReplyKind,
		type ReplyViewing
	} from '#lib/listings/reply.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import type { ApplicationItem, ListingStatusName } from '#lib/supabase/database.types.ts';

	type Props = {
		status: ListingStatusName;
		/** Display names by member id. */
		members: Record<string, string>;
	};

	type DocumentState = { item: ApplicationItem; ready: boolean; missing: string[] };
	type Part = 'status' | 'lastDay' | 'note';

	let { status, members }: Props = $props();

	let text = $state('');
	let reading = $state(false);
	let problem = $state<string | null>(null);
	/** The problem is with the text itself, not with reading it. */
	let textInvalid = $state(false);
	let reply = $state.raw<ReadReply | null>(null);
	let documents = $state.raw<DocumentState[]>([]);
	/** Kept from when the reply was read: saving it changes the listing's own status. */
	let suggestion = $state<ReturnType<typeof suggestedStatus>>(null);
	// Two fields, so a day the landlord gave without a time is kept.
	let viewingDay = $state('');
	let viewingTime = $state('');
	let lastDay = $state('');
	let note = $state('');

	let saving = $state<Part | null>(null);
	let failed = $state<Part | null>(null);
	/** What each saved suggestion says in place of its form. */
	let saved = $state<Partial<Record<Part, string>>>({});

	let result = $state<HTMLElement>();
	let field = $state<HTMLTextAreaElement>();

	const kindText: Record<ReplyKind, () => string> = {
		viewing: () => m.reply_kind_viewing(),
		offer: () => m.reply_kind_offer(),
		rejection: () => m.reply_kind_rejection(),
		documents: () => m.reply_kind_documents(),
		other: () => m.reply_kind_other()
	};

	/** With the weekday, so a wrongly read date is easy to spot. */
	function dayText(day: string): string {
		return new Intl.DateTimeFormat(getLocale() === 'en' ? 'en-GB' : 'sv-SE', {
			weekday: 'long',
			day: 'numeric',
			month: 'long',
			timeZone: 'UTC'
		}).format(new Date(`${day}T12:00:00Z`));
	}

	function viewingText(option: ReplyViewing): string {
		const day = dayText(option.date);
		return option.time
			? m.reply_viewing_time({ day, time: option.time })
			: m.reply_viewing_day_only({ day });
	}

	function errorText(code: unknown): string {
		switch (code) {
			case 'empty':
				return m.reply_error_empty();
			case 'too_long':
				return m.reply_error_long({ max: formatNumber(MAX_REPLY_CHARS) });
			case 'nothing':
				return m.reply_error_nothing();
			default:
				return m.reply_error_failed();
		}
	}

	function pickViewing(option: ReplyViewing | undefined) {
		viewingDay = option?.date ?? '';
		viewingTime = option?.time ?? '';
	}

	function show(read: ReadReply, states: DocumentState[]) {
		reply = read;
		documents = states;
		suggestion = suggestedStatus(read, status);
		pickViewing(read.viewings[0]);
		lastDay = read.lastDay?.purpose === 'apply' ? read.lastDay.date : '';
		const lines = [read.summary && m.reply_note_heading({ summary: read.summary })];
		if (read.lastDay?.purpose === 'answer')
			lines.push(m.reply_answer_by({ date: dayText(read.lastDay.date) }));
		note = lines.filter(Boolean).join('\n');
		saved = {};
		failed = null;
	}

	const read: SubmitFunction = ({ cancel }) => {
		if (reading) return cancel();
		reading = true;
		problem = null;
		textInvalid = false;
		// The last suggestions stay until new ones replace them: a failed read
		// must not take an edited note with it.
		return async ({ result: answer }) => {
			reading = false;
			if (answer.type === 'success' && answer.data?.reply) {
				show(answer.data.reply as ReadReply, (answer.data.documents ?? []) as DocumentState[]);
				await tick();
				result?.focus();
			} else {
				const code: unknown = answer.type === 'failure' ? answer.data?.replyError : 'failed';
				problem = errorText(code);
				textInvalid = code === 'empty' || code === 'too_long';
			}
		};
	};

	/** Saves one suggestion; its form gives way to a line that says what was saved. */
	function save(part: Part, done: () => string): SubmitFunction {
		return ({ cancel }) => {
			if (saving) return cancel();
			saving = part;
			failed = null;
			const message = done();
			return async ({ result: answer }) => {
				saving = null;
				if (answer.type !== 'success') {
					failed = part;
					return;
				}
				saved[part] = message;
				await refreshAll();
			};
		};
	}

	/** The saved line takes the focus its form's button had. */
	function takeFocus(node: HTMLElement) {
		node.focus({ preventScroll: true });
	}

	async function clear() {
		reply = null;
		problem = null;
		textInvalid = false;
		text = '';
		await tick();
		field?.focus();
	}
</script>

{#snippet outcome(part: Part)}
	{#if failed === part}<p class="error" role="alert">{m.reply_error_save()}</p>{/if}
{/snippet}

{#snippet savedLine(message: string)}
	<p class="success" role="status" tabindex="-1" {@attach takeFocus}>{message}</p>
{/snippet}

<div class="reader">
	<p class="visually-hidden" role="status">{reading ? m.reply_reading() : ''}</p>
	<form method="POST" action="?/reply" use:enhance={read}>
		<p class="small" id="reply-note">{m.reply_note()}</p>
		<label for="reply-text">{m.reply_label()}</label>
		<textarea
			id="reply-text"
			name="reply"
			rows="4"
			aria-describedby={textInvalid
				? 'reply-problem reply-note reply-privacy'
				: 'reply-note reply-privacy'}
			aria-invalid={textInvalid ? 'true' : undefined}
			readonly={reading}
			bind:value={text}
			bind:this={field}></textarea>
		<p class="small" id="reply-privacy">{m.reply_privacy()}</p>
		<button type="submit" class="secondary" aria-disabled={reading || undefined}>
			{reading ? m.reply_reading() : m.reply_button()}
		</button>
		{#if problem}<p class="error" id="reply-problem" role="alert">{problem}</p>{/if}
	</form>

	{#if reply}
		<!-- A new reading starts its radio buttons over. -->
		{#key reply}
			{@const words = statusQuote(reply)}
			<section class="found" aria-labelledby="reply-result" tabindex="-1" bind:this={result}>
				<div>
					<h4 id="reply-result">{m.reply_result()}</h4>
					<p>{kindText[reply.kind]()}</p>
					{#if words}<q>{words}</q>{/if}
				</div>

				{#if suggestion}
					{@const label = statusLabel[suggestion]()}
					<div class="suggestion">
						{#if saved.status}
							{@render savedLine(saved.status)}
						{:else}
							<form
								method="POST"
								action="?/status"
								use:enhance={save('status', () => m.reply_status_saved({ status: label }))}
							>
								<h4>{m.reply_status_title({ status: label })}</h4>
								<input type="hidden" name="status" value={suggestion} />
								{#if suggestion === 'viewing_booked'}
									{#if reply.viewings.length > 1}
										<fieldset>
											<legend>{m.reply_viewings()}</legend>
											{#each reply.viewings as option, i (i)}
												<label class="checkbox">
													<input
														type="radio"
														name="reply_viewing"
														checked={i === 0}
														onchange={() => pickViewing(option)}
													/>
													<span>{viewingText(option)}<q>{option.quote}</q></span>
												</label>
											{/each}
										</fieldset>
									{:else if reply.viewings.length === 1}
										<p>{viewingText(reply.viewings[0])}</p>
										{#if reply.viewings[0].quote !== words}<q>{reply.viewings[0].quote}</q>{/if}
									{/if}
									<!-- With one filled in the other is required: a viewing saved without its
								     day and time gives no reminder. Both empty is a viewing not yet set. -->
									<input
										type="hidden"
										name="viewing_at"
										value={viewingValue(viewingDay, viewingTime)}
									/>
									<div class="when">
										<label>
											{m.reply_viewing_day()}
											<input type="date" required={viewingTime !== ''} bind:value={viewingDay} />
										</label>
										<label>
											{m.reply_viewing_clock()}
											<input
												type="time"
												required={viewingDay !== ''}
												aria-describedby={viewingDay && !viewingTime ? 'reply-no-time' : undefined}
												bind:value={viewingTime}
											/>
										</label>
									</div>
									{#if viewingDay && !viewingTime}
										<p class="small" id="reply-no-time">{m.reply_viewing_no_time()}</p>
									{/if}
									<p class="muted small">{m.reply_viewing_hint()}</p>
								{/if}
								<button type="submit" aria-disabled={saving !== null || undefined}>
									{m.reply_status_save()}
								</button>
								{@render outcome('status')}
							</form>
						{/if}
					</div>
				{/if}

				{#if reply.lastDay?.purpose === 'apply'}
					<div class="suggestion">
						{#if saved.lastDay}
							{@render savedLine(saved.lastDay)}
						{:else}
							<form
								method="POST"
								action="?/lastDay"
								use:enhance={save('lastDay', () =>
									m.reply_last_day_saved({ date: dayText(lastDay) })
								)}
							>
								<h4><label for="reply-last-day">{m.reply_last_day_title()}</label></h4>
								{#if lastDay}<p>{dayText(lastDay)}</p>{/if}
								<q>{reply.lastDay.quote}</q>
								<input
									id="reply-last-day"
									type="date"
									name="closes_at"
									required
									bind:value={lastDay}
								/>
								<p class="muted small">{m.reply_last_day_hint()}</p>
								<button type="submit" aria-disabled={saving !== null || undefined}>
									{m.reply_last_day_save()}
								</button>
								{@render outcome('lastDay')}
							</form>
						{/if}
					</div>
				{:else if reply.lastDay}
					<div class="suggestion">
						<h4>{m.reply_answer_by({ date: dayText(reply.lastDay.date) })}</h4>
						<q>{reply.lastDay.quote}</q>
						<p class="muted small">{m.reply_answer_by_hint()}</p>
					</div>
				{/if}

				{#if reply.documents.length > 0}
					<div class="suggestion">
						<h4>{m.reply_documents_title()}</h4>
						<ul>
							{#each reply.documents as document, i (i)}
								{@const state = documents.find((d) => document.item && d.item === document.item)}
								<li>
									<span class="document">
										{document.item
											? applicationItemLabel(document.item, getLocale() === 'en' ? 'en' : 'sv')
											: document.name}
										{#if state?.ready}
											<span class="badge">{m.reply_document_ready()}</span>
										{:else if state?.missing.length}
											<span class="badge muted">
												{m.reply_document_missing({
													names: state.missing.map((id) => members[id] ?? '').join(', ')
												})}
											</span>
										{/if}
									</span>
									<q>{document.quote}</q>
								</li>
							{/each}
						</ul>
						<p class="small checklist-link">
							<a href={resolve('/(app)/finances')}>{m.reply_documents_link()}</a>
						</p>
					</div>
				{/if}

				<div class="suggestion">
					{#if saved.note}
						{@render savedLine(saved.note)}
					{:else}
						<form
							method="POST"
							action="?/note"
							use:enhance={save('note', () => m.reply_note_saved())}
						>
							<h4>{m.reply_note_title()}</h4>
							<textarea
								name="body"
								rows="3"
								maxlength="5000"
								required
								aria-label={m.reply_note_label()}
								bind:value={note}></textarea>
							<button type="submit" class="secondary" aria-disabled={saving !== null || undefined}>
								{m.reply_note_save()}
							</button>
							{@render outcome('note')}
						</form>
					{/if}
				</div>

				<button type="button" class="link" onclick={clear}>{m.reply_done()}</button>
			</section>
		{/key}
	{/if}
</div>

<style>
	.reader,
	.found {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 0.75rem;
	}

	/* minmax(0, …): at large text the fields shrink instead of widening the page. */
	form {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 0.5rem;
		margin: 0;
	}

	p,
	h4 {
		margin: 0;
	}

	h4 {
		font-size: 1rem;
		overflow-wrap: anywhere;
	}

	h4 label {
		font: inherit;
		letter-spacing: inherit;
	}

	/* Side by side where they fit, else one above the other. */
	.when {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 9rem), 1fr));
		gap: 0.5rem 0.75rem;
	}

	input {
		min-width: 0;
	}

	.checklist-link a {
		display: inline-flex;
		align-items: center;
		min-height: 2.75rem;
	}

	textarea {
		width: 100%;
		resize: vertical;
	}

	/* The pasted text stays readable while it is read. */
	textarea[readonly] {
		border-style: dashed;
		border-color: var(--color-keyline);
	}

	button {
		justify-self: start;
		min-height: 2.75rem;
	}

	/* Busy, not disabled, so focus stays where it was. */
	button[aria-disabled='true'] {
		border-style: dashed;
		cursor: default;
	}

	.found {
		padding-top: 0.75rem;
		border-top: 2px dashed var(--color-keyline);
	}

	.found:focus,
	.success:focus {
		outline: none;
	}

	.suggestion {
		padding-top: 0.75rem;
		border-top: 1px solid var(--color-border);
	}

	/* The landlord's own words, as on the AI summary. */
	q {
		display: block;
		color: var(--color-muted);
		font-size: 0.875rem;
		font-style: italic;
		overflow-wrap: anywhere;
	}

	fieldset {
		display: grid;
		gap: 0.25rem;
		margin: 0;
		padding: 0;
		border: 0;
		min-width: 0;
	}

	fieldset label.checkbox {
		min-height: 2.75rem;
		align-items: center;
	}

	fieldset label.checkbox span {
		min-width: 0;
		overflow-wrap: anywhere;
	}

	legend {
		padding: 0;
	}

	ul {
		display: grid;
		gap: 0.5rem;
		margin: 0.35rem 0 0.5rem;
		padding: 0;
		list-style: none;
	}

	.document {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.25rem 0.6rem;
	}
</style>
