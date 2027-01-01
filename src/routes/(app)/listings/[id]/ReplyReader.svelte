<script lang="ts">
	// Reads a landlord's pasted reply (issue #159; spec 7.3, 7.5, 7.7): AI
	// suggests a status, a viewing time, a last day and the documents asked
	// for, each with the landlord's own words. Nothing is saved until the
	// member saves that suggestion, through the page's own form actions, so the
	// history and the reminders work as when it is typed in. Until the member is
	// done, the text and what they filled in stay on this device, so a phone
	// that reloads the page loses nothing. The listing page puts this under its
	// own heading, in a fold.
	import AiMark from '#lib/ai-work/AiMark.svelte';
	import AiButtonLabel from '#lib/ai-work/AiButtonLabel.svelte';
	import AiSlow from '#lib/ai-work/AiSlow.svelte';
	import { onMount, tick } from 'svelte';
	import { enhance } from '$app/forms';
	import type { SubmitFunction } from '$app/forms';
	import { resolve } from '$app/paths';
	import { applicationItemLabel } from '#lib/finance/summary.ts';
	import { earliestAnswerDay, formatNumber, statusLabel } from '#lib/listings/labels.ts';
	import {
		lastDayChanges,
		listingChanges,
		setStatus,
		statusStep
	} from '#lib/listings/listing-changes.ts';
	import { addNote, noteChanges, type NoteRef } from '#lib/listings/note-changes.ts';
	import {
		isDay,
		isSameStatus,
		parseNoteForm,
		parseStatusForm,
		type StatusPick
	} from '#lib/listings/status.ts';
	import { refocus, sameTap } from '#lib/optimistic/optimistic.svelte.ts';
	import {
		MAX_REPLY_CHARS,
		dropKeptReplies,
		keptReplyKey,
		offerAnswerDay,
		parseKeptReply,
		statusQuote,
		suggestedStatus,
		viewingValue,
		type KeptReply,
		type ReadReply,
		type ReplyKind,
		type ReplyViewing
	} from '#lib/listings/reply.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import type { ApplicationItem, ListingStatusName } from '#lib/supabase/database.types.ts';

	type Props = {
		listingId: string;
		userId: string;
		/** The listing's name, for a failure said on another page. */
		name: string;
		current: StatusPick | null;
		timeZone: string;
		/** The booked viewing as local time (YYYY-MM-DDTHH:MM), or empty. */
		viewing: string;
		/** Display names by member id. */
		members: Record<string, string>;
		/** Called when a kept reply was brought back, so the page can open the fold. */
		onresume: () => void;
		/** Takes the member to the page's own status steps. */
		onstatus: () => void;
		/** Called when a save here changes the status. */
		onsave: () => void;
	};

	type DocumentState = { item: ApplicationItem; ready: boolean; missing: string[] };
	type Part = 'status' | 'lastDay' | 'note';

	let {
		listingId,
		userId,
		name,
		current,
		timeZone,
		viewing,
		members,
		onresume,
		onstatus,
		onsave
	}: Props = $props();
	let status = $derived(current?.status ?? 'new');

	let text = $state('');
	/** The paste form gives way to the suggestions once a reply is read. */
	let pasting = $state(true);
	let reading = $state(false);
	let problem = $state<string | null>(null);
	/** The problem is with the text itself, not with reading it. */
	let textInvalid = $state(false);
	let reply = $state.raw<ReadReply | null>(null);
	let documents = $state.raw<DocumentState[]>([]);
	/** Kept once saved: saving it changes the listing's own status. */
	let savedStatus = $state<ListingStatusName | null>(null);
	// An offer already saved can still get its day to answer by.
	let suggestion = $derived(
		savedStatus ??
			(reply &&
				(suggestedStatus(reply, status) ?? (offerAnswerDay(reply, current) ? 'offered' : null)))
	);
	/** Which of several proposed times the member chose; none until they do. */
	let picked = $state<number | null>(null);
	// Two fields, so a day the landlord gave without a time is kept.
	let viewingDay = $state('');
	let viewingTime = $state('');
	let lastDay = $state('');
	/** The day to answer the offer by, saved with the status. */
	let answerDay = $state('');
	let note = $state('');
	/** The saved note, so a corrected one replaces it. */
	let noteId = $state<string | null>(null);

	let failed = $state<Partial<Record<Part, boolean>>>({});
	/** What each saved suggestion says in place of its form, from the tap on. */
	let saved = $state<Partial<Record<Part, string>>>({});
	/** Saves without an answer yet, by their number: not kept on the device as saved. */
	let pending = $state<Partial<Record<Part, number>>>({});
	let saves = 0;

	/**
	 * This reply's note through its rewordings. One saved again before the
	 * first has its id still replaces it: the id is read when it is sent.
	 */
	type ReplyNote = { key: string | null; savedId: string | null; earlier: NoteRef[] };
	const replyNote = (id: string | null): ReplyNote => ({
		key: id,
		savedId: id,
		earlier: id ? [{ id, savedId: id }] : []
	});
	let noteSaves = replyNote(null);

	/** The answer to the landlord that was copied, or that could not be. */
	let copied = $state<'done' | 'failed' | null>(null);

	/** The part whose saved line takes the focus; one brought back after a reload does not. */
	let justSaved: Part | null = null;

	let root = $state<HTMLElement>();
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
	function dayText(day: string, language: string = getLocale()): string {
		return new Intl.DateTimeFormat(language === 'en' ? 'en-GB' : 'sv-SE', {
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

	/** A status in words, with the viewing's day and time when it has them. */
	function statusText(name: ListingStatusName, at: string): string {
		const label = statusLabel[name]();
		if (name !== 'viewing_booked' || !at) return label;
		const [day, time] = at.split('T');
		return `${label}, ${m.reply_viewing_time({ day: dayText(day), time })}`;
	}

	/** In Swedish in either language, as the message to the landlord starts out. */
	let answerText = $derived(
		viewingDay && viewingTime
			? m.reply_answer_text({ day: dayText(viewingDay, 'sv'), time: viewingTime }, { locale: 'sv' })
			: ''
	);

	async function copyAnswer() {
		try {
			await navigator.clipboard.writeText(answerText);
			copied = 'done';
		} catch {
			copied = 'failed';
		}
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
		copied = null;
		viewingDay = option?.date ?? '';
		viewingTime = option?.time ?? '';
	}

	function show(read: ReadReply, states: DocumentState[]) {
		reply = read;
		documents = states;
		savedStatus = null;
		noteId = null;
		noteSaves = replyNote(null);
		// One proposed time is filled in; between several the member chooses.
		picked = null;
		pickViewing(read.viewings.length === 1 ? read.viewings[0] : undefined);
		lastDay = read.lastDay?.purpose === 'apply' ? read.lastDay.date : '';
		answerDay = read.lastDay?.purpose === 'answer' ? read.lastDay.date : '';
		const lines = [read.summary && m.reply_note_heading({ summary: read.summary })];
		// A day already saved with the status is not repeated in the note.
		if (read.lastDay?.purpose === 'answer' && read.lastDay.date !== current?.answer_by)
			lines.push(m.reply_answer_by({ date: dayText(read.lastDay.date) }));
		note = lines.filter(Boolean).join('\n');
		saved = {};
		pending = {};
		failed = {};
		pasting = false;
	}

	// ---- Kept on this device until the member is done ----

	/** What is kept: a save still under way counts as not done, so nothing is lost if it fails. */
	function keeping(): Omit<KeptReply, 'at'> {
		const done = { ...saved };
		for (const part of Object.keys(pending) as Part[]) delete done[part];
		return {
			text,
			pasting,
			reply,
			savedStatus: pending.status ? null : savedStatus,
			picked,
			viewingDay,
			viewingTime,
			lastDay,
			answerDay,
			note,
			noteId,
			saved: done
		};
	}

	function resume(kept: Omit<KeptReply, 'at'>) {
		({ text, pasting, reply, savedStatus, picked, lastDay, note, noteId, saved } = kept);
		({ viewingDay, viewingTime, answerDay } = kept);
		noteSaves = replyNote(noteId);
		onresume();
	}

	/** Changes what is kept once this page has been left; null leaves it as it is. */
	function amend(change: (kept: KeptReply | null) => Omit<KeptReply, 'at'> | null) {
		try {
			const key = keptReplyKey(userId, listingId);
			const next = change(parseKeptReply(localStorage.getItem(key), Date.now()));
			if (next) localStorage.setItem(key, JSON.stringify({ ...next, at: Date.now() }));
		} catch {
			// Storage full or off: nothing is kept.
		}
	}

	let restored = $state(false);
	onMount(() => {
		try {
			dropKeptReplies(localStorage, 'old');
			const kept = parseKeptReply(
				localStorage.getItem(keptReplyKey(userId, listingId)),
				Date.now()
			);
			if (kept) resume(kept);
		} catch {
			// Storage off (private mode): the field starts empty.
		}
		restored = true;
	});

	$effect(() => {
		const now = keeping();
		if (!restored) return;
		try {
			const key = keptReplyKey(userId, listingId);
			if (text.trim() || reply)
				localStorage.setItem(key, JSON.stringify({ at: Date.now(), ...now }));
			else localStorage.removeItem(key);
		} catch {
			// Storage full or off: nothing is kept, the field still works.
		}
	});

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
		return (input) => {
			const follow = follows(part, done());
			switch (part) {
				case 'status': {
					const change = parseStatusForm(input.formData, timeZone);
					if (!change) break;
					const step = isSameStatus(current, change) ? null : statusStep(change, userId);
					// Saved with the status from here on: a note saying it too would go stale.
					if (change.answer_by && reply?.lastDay?.purpose === 'answer') {
						const line = m.reply_answer_by({ date: dayText(reply.lastDay.date) });
						note = note
							.split('\n')
							.filter((other) => other !== line)
							.join('\n');
					}
					return listingChanges.submit({
						...follow,
						// Also the reader's own: a status picked on the steps meanwhile is another change.
						key: [listingId, 'reply-status'],
						change: () => step && setStatus(step),
						onstart: () => {
							follow.onstart();
							onsave();
						},
						onsaved: (data) => {
							if (step) step.savedId = (data?.undo as { id: string } | undefined)?.id ?? null;
							follow.onsaved(null);
						}
					})(input);
				}
				case 'lastDay': {
					const day = input.formData.get('closes_at');
					if (typeof day !== 'string' || !isDay(day)) break;
					return lastDayChanges.submit({
						...follow,
						key: listingId,
						change: () => () => day,
						onsaved: () => follow.onsaved(null)
					})(input);
				}
				case 'note': {
					const body = parseNoteForm(input.formData);
					if (!body) break;
					const wordings = noteSaves;
					const step = addNote(body, userId, [...wordings.earlier]);
					wordings.earlier.push(step);
					wordings.key ??= step.id;
					return noteChanges.submit({
						...follow,
						key: [listingId, wordings.key],
						change: () => (notes) => step.apply(notes),
						before: (formData) => {
							if (wordings.savedId) formData.set('replaces', wordings.savedId);
						},
						onsaved: (data) => {
							step.savedId = (data?.noteId as string | undefined) ?? null;
							wordings.savedId = step.savedId ?? wordings.savedId;
							follow.onsaved(wordings.savedId);
						}
					})(input);
				}
			}
			failed[part] = true;
			input.cancel();
		};
	}

	/** What the reader does at the tap, once it is saved, and when it was not. */
	function follows(part: Part, message: string) {
		const mine = ++saves;
		const answered = reply;
		const before = $state.snapshot(keeping());
		const status = part === 'status' ? suggestion : null;
		const elsewhere = m.save_failed_for({ name });
		const open = () => root?.isConnected ?? false;
		return {
			onstart() {
				if (status) savedStatus = status;
				delete failed[part];
				justSaved = part;
				saved[part] = message;
				pending[part] = mine;
			},
			onsaved(id: string | null) {
				if (!open()) {
					amend((kept) =>
						kept?.reply && JSON.stringify(kept.reply) === JSON.stringify(answered)
							? {
									...kept,
									savedStatus: status ?? kept.savedStatus,
									noteId: id ?? kept.noteId,
									saved: { ...kept.saved, [part]: message }
								}
							: null
					);
				} else if (reply === answered) {
					if (id) noteId = id;
					if (pending[part] === mine) delete pending[part];
				}
			},
			onfailed() {
				// Left: kept as not saved. Cleared since ("Done"): it comes back.
				if (!open()) return amend((kept) => (kept ? null : before));
				if (reply !== answered) {
					if (reply || text.trim()) return;
					resume({ ...before, reply: answered });
				}
				delete saved[part];
				delete pending[part];
				failed[part] = true;
				void refocus(() =>
					result?.querySelector<HTMLElement>(`[data-part='${part}'] button[type='submit']`)
				);
			},
			failed: () => (open() && reply === answered ? m.reply_error_save() : elsewhere)
		};
	}

	/** The saved line takes the focus its form's button had. */
	function takeFocus(part: Part) {
		return (node: HTMLElement) => {
			if (justSaved === part) node.focus({ preventScroll: true });
		};
	}

	/** Back to the form, still filled in, with the focus in its first field. */
	async function change(part: Part) {
		// Save turned into this button under the finger.
		if (sameTap()) return;
		delete saved[part];
		await tick();
		result
			?.querySelector<HTMLElement>(
				`[data-part='${part}'] :is(input:not([type='hidden']), textarea)`
			)
			?.focus();
	}

	async function pasteAgain() {
		pasting = true;
		await tick();
		field?.focus();
	}

	async function clear() {
		reply = null;
		pasting = true;
		savedStatus = null;
		noteId = null;
		noteSaves = replyNote(null);
		saved = {};
		pending = {};
		failed = {};
		problem = null;
		textInvalid = false;
		text = '';
		await tick();
		field?.focus();
	}
</script>

{#snippet outcome(part: Part)}
	<!-- Read out by the slip that says the same. -->
	{#if failed[part]}<p class="error">{m.reply_error_save()}</p>{/if}
{/snippet}

{#snippet savedLine(part: Part, message: string, label: string, onclick: () => unknown)}
	<p class="success" role="status" tabindex="-1" {@attach takeFocus(part)}>{message}</p>
	<button type="button" class="link" {onclick}>{label}</button>
{/snippet}

{#snippet proposals(viewings: ReplyViewing[], words: string | null)}
	{#each viewings as option, i (i)}
		<p>{viewingText(option)}</p>
		{#if option.quote !== words}<q>{option.quote}</q>{/if}
	{/each}
{/snippet}

<div class="reader" bind:this={root}>
	<p class="visually-hidden" role="status">{reading ? m.reply_reading() : ''}</p>
	{#if reply && !pasting}
		<button type="button" class="link" onclick={pasteAgain}>{m.reply_paste_again()}</button>
	{/if}
	<form method="POST" action="?/reply" use:enhance={read} hidden={reply !== null && !pasting}>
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
		<p class="small" id="reply-privacy">{m.reply_privacy_short()}</p>
		<button type="submit" class="secondary" aria-disabled={reading || undefined}>
			<AiButtonLabel working={reading} idle={m.reply_button()} busy={m.reply_reading()} />
		</button>
		<AiSlow working={reading} />
		{#if problem}<p class="error" id="reply-problem" role="alert">{problem}</p>{/if}
		<details class="handling">
			<summary>{m.reply_privacy_title()}</summary>
			<p class="muted small">{m.reply_privacy_rest()}</p>
		</details>
	</form>

	{#if reply}
		<!-- A new reading starts its radio buttons over. -->
		{#key reply}
			{@const words = statusQuote(reply)}
			<section class="found" aria-labelledby="reply-result" tabindex="-1" bind:this={result}>
				<div>
					<h4 id="reply-result"><AiMark />{m.reply_result()}</h4>
					<p>{kindText[reply.kind]()}</p>
					{#if words}<q>{words}</q>{/if}
				</div>

				{#if suggestion}
					{@const label = statusLabel[suggestion]()}
					{@const isViewing = suggestion === 'viewing_booked'}
					{@const isOffer = suggestion === 'offered'}
					{@const timed = reply.viewings.length > 0}
					<div class="suggestion" data-part="status">
						{#if saved.status}
							{@render savedLine(
								'status',
								saved.status,
								isOffer && answerDay ? m.reply_last_day_change() : m.reply_status_change(),
								() => (isViewing || isOffer ? change('status') : onstatus())
							)}
						{:else}
							<form
								method="POST"
								action="?/status"
								use:enhance={save('status', () =>
									isOffer && answerDay
										? m.reply_status_saved_answer_by({ status: label, date: dayText(answerDay) })
										: m.reply_status_saved({
												status: statusText(suggestion, viewingValue(viewingDay, viewingTime))
											})
								)}
							>
								<h4>
									{isViewing
										? m.reply_viewing_title()
										: isOffer && status === 'offered'
											? m.reply_answer_by_title()
											: m.reply_status_title({ status: label })}
								</h4>
								<p class="muted small">
									{status === suggestion
										? m.reply_status_now({ status: statusText(status, viewing) })
										: m.reply_status_becomes({ from: statusText(status, viewing), to: label })}
								</p>
								<input type="hidden" name="status" value={suggestion} />
								{#if isOffer}
									{#if reply.lastDay?.purpose === 'answer' && reply.lastDay.quote !== words}
										<q>{reply.lastDay.quote}</q>
									{/if}
									<label>
										{m.status_answer_by()}
										<input
											type="date"
											name="answer_by"
											min={earliestAnswerDay(current?.answer_by ?? null, timeZone)}
											bind:value={answerDay}
											oninvalid={(event) =>
												event.currentTarget.setCustomValidity(m.status_answer_by_past())}
											oninput={(event) => event.currentTarget.setCustomValidity('')}
										/>
									</label>
									{#if answerDay}<p class="small">{dayText(answerDay)}</p>{/if}
									{#if current?.answer_by && current.answer_by !== answerDay}
										<p class="small">
											{m.reply_answer_by_saved_now({ date: dayText(current.answer_by) })}
										</p>
									{/if}
									<p class="small muted">{m.status_answer_by_hint()}</p>
								{/if}
								{#if isViewing}
									{#if reply.viewings.length > 1}
										<fieldset>
											<legend>{m.reply_viewings()}</legend>
											{#each reply.viewings as option, i (i)}
												<label class="checkbox">
													<input
														type="radio"
														name="reply_viewing"
														required
														checked={i === picked}
														onchange={() => {
															picked = i;
															pickViewing(option);
														}}
													/>
													<span>{viewingText(option)}<q>{option.quote}</q></span>
												</label>
											{/each}
										</fieldset>
									{:else}
										{@render proposals(reply.viewings, words)}
									{/if}
									<!-- Required when the reply gives a time, or when one of the two is filled in:
								     a viewing saved without its day and time gives no reminder, and would
								     erase a time already booked. Else both empty is a viewing not yet set. -->
									<input
										type="hidden"
										name="viewing_at"
										value={viewingValue(viewingDay, viewingTime)}
									/>
									<div class="when">
										<label>
											{m.reply_viewing_day()}
											<input
												type="date"
												required={timed || viewingTime !== ''}
												bind:value={viewingDay}
											/>
										</label>
										<label>
											{m.reply_viewing_clock()}
											<input
												type="time"
												required={timed || viewingDay !== ''}
												aria-describedby={viewingDay && !viewingTime ? 'reply-no-time' : undefined}
												bind:value={viewingTime}
											/>
										</label>
									</div>
									{#if viewingDay && !viewingTime}
										<p class="small" id="reply-no-time">{m.reply_viewing_no_time()}</p>
									{/if}
									{#if answerText}
										<div class="answer">
											<p class="small">{m.reply_answer_hint()}</p>
											<p>{answerText}</p>
											<button type="button" class="secondary" onclick={copyAnswer}>
												{m.reply_answer_copy()}
											</button>
											<p class="small" role="status">
												{copied === 'done'
													? m.reply_answer_copied()
													: copied === 'failed'
														? m.reply_answer_copy_failed()
														: ''}
											</p>
										</div>
									{/if}
									<p class="muted small">{m.reply_viewing_hint()}</p>
								{/if}
								<button type="submit">
									{isViewing
										? m.status_viewing_save()
										: isOffer && status === 'offered'
											? m.reply_answer_by_save()
											: m.reply_status_save()}
								</button>
								{@render outcome('status')}
							</form>
						{/if}
					</div>
				{:else if reply.viewings.length > 0 || ['viewing', 'offer', 'rejection'].includes(reply.kind)}
					<div class="suggestion">
						<h4>{m.reply_status_now({ status: statusText(status, viewing) })}</h4>
						<p class="muted small">{m.reply_status_kept()}</p>
						{@render proposals(reply.viewings, words)}
					</div>
				{/if}

				{#if reply.lastDay?.purpose === 'apply'}
					<div class="suggestion" data-part="lastDay">
						{#if saved.lastDay}
							{@render savedLine('lastDay', saved.lastDay, m.reply_last_day_change(), () =>
								change('lastDay')
							)}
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
								<p class="muted small">
									{status === 'new' || status === 'saved'
										? m.reply_last_day_hint()
										: m.reply_last_day_no_reminder({ status: statusLabel[status]() })}
								</p>
								<button type="submit" class="secondary">
									{m.reply_last_day_save()}
								</button>
								{@render outcome('lastDay')}
							</form>
						{/if}
					</div>
				{:else if reply.lastDay && suggestion !== 'offered'}
					<div class="suggestion">
						<h4>{m.reply_answer_by({ date: dayText(reply.lastDay.date) })}</h4>
						<q>{reply.lastDay.quote}</q>
						{#if current?.answer_by !== reply.lastDay.date}
							<p class="muted small">{m.reply_answer_by_hint()}</p>
						{/if}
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
										<!-- A landlord asking for a credit report wants the document, not the
											     checklist's "checked our own". -->
										{document.item === 'credit_check'
											? m.application_item_credit_report()
											: document.item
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

				<div class="suggestion" data-part="note">
					{#if saved.note}
						{@render savedLine('note', saved.note, m.reply_note_change(), () => change('note'))}
					{:else}
						<form
							method="POST"
							action="?/note"
							use:enhance={save('note', () => m.reply_note_saved())}
						>
							<input type="hidden" name="source" value="reply" />
							<h4>{m.reply_note_title()}</h4>
							<textarea
								name="body"
								rows="3"
								maxlength="5000"
								required
								aria-label={m.reply_note_label()}
								bind:value={note}></textarea>
							<button type="submit" class="secondary">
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
	/* Quieter than a fold with something to do in it. */
	.handling summary {
		min-height: 2.75rem;
		color: var(--color-muted);
		font: inherit;
		font-size: 0.9rem;
		letter-spacing: normal;
		text-transform: none;
		cursor: pointer;
	}

	.handling p {
		margin: 0;
	}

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

	form[hidden] {
		display: none;
	}

	p,
	h4 {
		margin: 0;
	}

	/* The ready answer, set apart from what is saved in the app. */
	.answer {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 0.5rem;
		padding: 0.75rem;
		border: 1px dashed var(--color-keyline);
		border-radius: var(--radius);
		overflow-wrap: anywhere;
	}

	.answer [role='status']:empty {
		display: none;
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
