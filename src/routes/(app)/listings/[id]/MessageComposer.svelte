<script lang="ts">
	import AiMark from '#lib/ai-work/AiMark.svelte';
	import AiButtonLabel from '#lib/ai-work/AiButtonLabel.svelte';
	import AiSlow from '#lib/ai-work/AiSlow.svelte';
	import { onMount, tick, untrack } from 'svelte';
	import { enhance, type SubmitFunction } from '$app/forms';
	import { refreshAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import {
		SUMMARY_FIELD_PARTS,
		AI_SUMMARY_FIELDS,
		RENEWED_LINK_DAYS,
		type SavingsMode,
		type SummaryOptions
	} from '#lib/finance/finance.ts';
	import { summaryFieldLabel } from '#lib/finance/summary.ts';
	import { formatShortDate, sourceText, unbroken } from '#lib/listings/labels.ts';
	import {
		addQuestions,
		defaultTemplate,
		emptyFields,
		expiresSoon,
		fillTemplate,
		mailtoLink,
		MESSAGE_MAX,
		messageSubject,
		parseSentForm,
		parseStoredMessage,
		placeholderValues,
		pushUndo,
		sentNote,
		addLink,
		shortLetter,
		shouldMarkApplied,
		storedMessageKey,
		swapLink,
		templateBody,
		type MessageContext,
		type MessageTemplate,
		type Placeholder,
		type Question,
		type ShortLetter,
		type StoredMessage,
		type StoredUndo,
		type UndoReason
	} from '#lib/messages.ts';
	import { listingChanges, setStatus, statusStep } from '#lib/listings/listing-changes.ts';
	import { addNote, noteChanges } from '#lib/listings/note-changes.ts';
	import { refocus, saveFailure } from '#lib/optimistic/optimistic.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { copyNow, copyText } from '#lib/copy.ts';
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
		userId,
		name,
		context,
		templates: saved,
		links,
		status,
		warned = false,
		sources,
		remembered = { templateId: null, language: null },
		draft,
		timeZone,
		asksAfterwards = false,
		nextAsk = null,
		otherWrote = null,
		outSince = $bindable(null),
		onresume,
		onstatus
	}: {
		/** Keys the text kept through a reload. */
		listingId: string;
		userId: string;
		/** The listing's name, for a failure said on another page. */
		name: string;
		/** Everything a placeholder can be filled from, except the link chosen here. */
		context: Omit<MessageContext, 'summaryLink'>;
		templates: MessageTemplate[];
		/** The household's active share links to the landlord summary (spec 7.5). */
		links: ShareLink[];
		status: ListingStatusName | null;
		/** The home has warning signs (spec 7.9): the household's finances stay out until chosen. */
		warned?: boolean;
		sources: { source: ListingSourceName; url: string | null }[];
		/** The template and language this member last copied or opened a message with (spec 7.6). */
		remembered?: { templateId: string | null; language: Language | null };
		/** The AI draft (issue #22): whether AI is on, and the household's saved summary fields to start from. */
		draft: { available: boolean; options: SummaryOptions };
		timeZone: string;
		/** The app asks whether the landlord has answered, counted from a saved letter (spec 7.7). */
		asksAfterwards?: boolean;
		/** When it asks next, as a sentence. */
		nextAsk?: string | null;
		/** The other member has written lately, as a sentence: two letters would be one too many. */
		otherWrote?: string | null;
		/** Since when a letter has been copied or opened without an answer to whether it was sent. */
		outSince?: number | null;
		/** Called when the member's own text was brought back, so the page can open the fold. */
		onresume?: () => void;
		/** Called when saving the message also changes the status. */
		onstatus?: () => void;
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

	// The choices start from what this member last used (spec 7.6), else the
	// first template in Swedish, with the newest link in that language.
	let templateId = $state(
		untrack(() =>
			templates.some((t) => t.id === remembered.templateId)
				? (remembered.templateId as string)
				: templates[0].id
		)
	);
	let language = $state<Language>(untrack(() => remembered.language ?? 'sv'));
	/** The newest link in the letter's language. */
	const newestLink = () => (links.find((l) => l.language === language) ?? links[0])?.id ?? '';
	// Nothing about the household goes to someone who may not be a landlord,
	// until the member says so (spec 7.9).
	let linkId = $state(untrack(() => (warned ? '' : newestLink())));
	/** The member chose to send their finances, warned or not. */
	let sendAnyway = $state(false);
	let withheld = $derived(warned && !sendAnyway);

	let template = $derived(templates.find((t) => t.id === templateId) ?? templates[0]);
	/** The app's short letter that the text began as; null for the template's. */
	let short = $state<ShortLetter | null>(null);
	let chosen = $derived(
		short ? { body: shortLetter(short, language), language } : templateBody(template, language)
	);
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
	let slip = $state<HTMLElement>();
	let bodyLabel = $state<HTMLElement>();

	/** Template, language and link sit folded in one line until the member opens them. */
	let choosing = $state(false);

	/**
	 * Steps back, newest last: the member's own text (or an AI draft) that a
	 * refill or a draft replaced, with the choices it was written under. Plain
	 * template text is never kept, so undo always leads to what was written.
	 */
	let undo = $state<StoredUndo[]>([]);
	let lastStep = $derived(undo.at(-1) ?? null);

	/** One live region for everything the composer says, so screen readers hear each change. */
	let announcement = $state('');
	function announce(text: string) {
		// A repeat of the same words would not be read again.
		announcement = announcement === text ? `${text}\u00a0` : text;
	}

	/** The choices as they were before the member changed one, for the undo. */
	const choices = () => ({ templateId, language, linkId, short });
	let previous = $state(untrack(choices));

	function refill() {
		const replaced = body;
		// A short letter that gives way to a template can be had back too.
		const own = replaced.trim() !== '' && (replaced !== composed || previous.short !== short);
		const before = previous;
		body = compose();
		composed = body;
		previous = choices();
		copied = null;
		if (own && replaced !== body) {
			undo = pushUndo(undo, { text: replaced, ...before, reason: 'refill' });
			announce(stepText.refill.done());
		}
	}

	/** The select has the short letter too, while it is the one that is shown. */
	function chooseTemplate(event: Event & { currentTarget: HTMLSelectElement }) {
		short = null;
		templateId = event.currentTarget.value;
		refill();
	}

	function changeLanguage() {
		// Follow the language with the link when the household has one in it.
		if (link && link.language !== language) {
			linkId = links.find((l) => l.language === language)?.id ?? linkId;
		}
		refill();
	}

	/** A new link is a small change: in the member's own text it is swapped in place. */
	function changeLink() {
		const from = links.find((l) => l.id === previous.linkId)?.url ?? null;
		// A short letter has no line for it: it gets one, and keeps its own words.
		const added = short && link && !(from && body.includes(from));
		const swapped = added
			? addLink(body, link.url, chosen.language)
			: short || body !== composed
				? swapLink(body, from, link?.url ?? null)
				: null;
		if (swapped === null) {
			refill();
			return;
		}
		body = swapped;
		composed = compose();
		previous = choices();
		copied = null;
		announce(link ? m.message_link_swapped() : m.message_link_removed());
	}

	// Signs that arrive, or are checked, while the page is open: the link follows,
	// in a letter the member has not made their own.
	let wasWarned = untrack(() => warned);
	$effect(() => {
		const now = warned;
		if (now === wasWarned) return;
		wasWarned = now;
		untrack(() => {
			if (sendAnyway) return;
			chooseFields(now);
			const next = now ? '' : newestLink();
			if (next === linkId || body !== composed) return;
			linkId = next;
			if (short) previous = choices();
			else changeLink();
		});
	});

	async function addAnyway() {
		sendAnyway = true;
		chooseFields(false);
		if (!linkId && links.length > 0) {
			linkId = newestLink();
			changeLink();
		}
		// The button went with the line that held it.
		await tick();
		bodyLabel?.focus({ preventScroll: true });
	}

	async function takeBack() {
		const step = undo.at(-1);
		if (!step) return;
		undo = undo.slice(0, -1);
		templateId = step.templateId;
		language = step.language;
		linkId = step.linkId;
		short = step.short;
		previous = choices();
		composed = compose();
		body = step.text;
		copied = null;
		announce(m.message_undone());
		await tick();
		// A step left: its slip keeps focus. Else the text's label, so a phone's
		// keyboard does not open over the text that just came back.
		(slip ?? bodyLabel)?.focus();
	}

	/** Puts the notice away and keeps the text as it is; the steps back go with it. */
	async function keepText() {
		undo = [];
		await tick();
		bodyLabel?.focus();
	}

	// ---- Copying and opening ----

	/** Set once the member copied the message or opened it somewhere. */
	let offered = $state(false);
	let offeredAt = $state(0);
	function offer() {
		offered = true;
		offeredAt = Date.now();
	}
	$effect(() => {
		outSince = offered ? offeredAt : null;
	});
	let copied = $state<'ok' | 'failed' | 'email' | null>(null);
	let tooLong = $derived(body.length > MESSAGE_MAX);
	let over = $derived(body.length - MESSAGE_MAX);

	function copiedOk() {
		copied = 'ok';
		offer();
		announce(
			tooLong ? m.message_copied_too_long({ count: numberFormat.format(over) }) : m.message_copied()
		);
		remember();
	}

	function copyFailed() {
		// Select the text so the phone's own Copy is one tap away.
		copied = 'failed';
		textarea?.focus();
		textarea?.select();
		announce(m.message_copy_failed());
	}

	async function copy(): Promise<void> {
		if (await copyText(body)) copiedOk();
		else copyFailed();
	}

	/**
	 * The usual path in one tap: copy, then the source opens in a new tab. The
	 * tab opens only once the text is on the clipboard, so the member never
	 * arrives at the source with nothing to paste.
	 */
	function copyAndOpen(event: MouseEvent, url: string) {
		if (copyNow(body)) {
			copiedOk();
			return;
		}
		event.preventDefault();
		void navigator.clipboard.writeText(body).then(() => {
			copiedOk();
			window.open(url, '_blank', 'noopener,noreferrer');
		}, copyFailed);
	}

	/** Mail apps cut long mailto: links, so a long text is copied and only the subject goes in. */
	const MAILTO_BODY_MAX = 1800;
	let mailBody = $derived(body.length > MAILTO_BODY_MAX ? '' : body);

	function openEmail() {
		offer();
		remember();
		if (body.length > MAILTO_BODY_MAX) {
			copied = copyNow(body) ? 'email' : 'failed';
			announce(copied === 'email' ? m.message_email_copied() : m.message_copy_failed());
		}
	}

	function opened() {
		offer();
		remember();
	}

	function shortcut(event: KeyboardEvent) {
		if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
			event.preventDefault();
			void copy();
		}
	}

	// ---- Remembering the member's choice (spec 7.6) ----

	let rememberedNow = $state(untrack(() => ({ ...remembered })));

	/** Saves the template and language for this member's next listing; best effort. */
	function remember() {
		const templateToKeep = templateId;
		if (rememberedNow.templateId === templateToKeep && rememberedNow.language === language) return;
		rememberedNow = { templateId: templateToKeep, language };
		const form = new FormData();
		form.set('template', templateToKeep);
		form.set('language', language);
		void fetch('?/remember', {
			method: 'POST',
			body: form,
			headers: { accept: 'application/json', 'x-sveltekit-action': 'true' }
		}).catch(() => {
			// Not remembered: the next listing starts from the first template.
		});
	}

	function linkName(l: ShareLink): string {
		return m.message_link_option({
			name: l.label || m.message_link_unnamed({ date: formatShortDate(l.created_at, timeZone) }),
			language: languageInline[l.language](),
			date: formatShortDate(l.expires_at, timeZone)
		});
	}

	/** "Kort intro · svenska · länk Standard": the folded choices, in one line. */
	let choicesLine = $derived(
		[
			short ? m.message_short_letter() : templates.length > 1 ? template.name : null,
			languageInline[language](),
			link && (!short || body.includes(link.url))
				? m.message_choices_link({
						name:
							link.label ||
							m.message_link_unnamed({ date: formatShortDate(link.created_at, timeZone) })
					})
				: links.length > 0 && !short
					? m.message_choices_no_link()
					: null
		]
			.filter(Boolean)
			.join(' · ')
	);

	/** Set once the member took the one-tap application PDF, to offer a line saying it is attached. */
	let pdfTaken = $state(false);
	/** "The summary is attached as a PDF", in the message's language. */
	let attachedLine = $derived(m.message_pdf_attached_line({}, { locale: chosen.language }));
	let hasAttachedLine = $derived(body.includes(attachedLine));

	let attachNote = $state<HTMLElement>();

	async function addAttachedLine() {
		body = `${body.trimEnd()}\n\n${attachedLine}`;
		copied = null;
		announce(m.message_pdf_attached_added());
		// The button went with the offer; what replaced it says that the line is there.
		await tick();
		attachNote?.focus({ preventScroll: true });
	}

	/** Whether the letter has the question, in the letter's language. */
	export function holds(question: Question): boolean {
		return body.includes(question[chosen.language].trim());
	}

	/** Puts questions to the landlord in the letter, above its sign-off, with a way back. */
	export function ask(questions: readonly Question[]) {
		// The draft on its way would replace them.
		if (drafting) return announce(m.message_ai_working());
		const asked = addQuestions(body, questions, chosen.language);
		// Already there: say so, and leave the letter as it is.
		if (asked === null) return announce(m.message_questions_added());
		undo = pushUndo(undo, { text: body, ...choices(), reason: 'questions' });
		body = asked;
		copied = null;
		announce(m.message_questions_added());
	}

	/** The short letter asked for while a text of their own was there, which is kept. */
	let ownText = $state<ShortLetter | null>(null);

	/**
	 * One of the app's short letters, after a viewing or some time after the
	 * application, unless the member has a text of their own under way.
	 */
	export function write(kind: ShortLetter, replace = false) {
		if (drafting) return announce(m.message_ai_working());
		// A short letter that is there already, changed or not, is the one asked for.
		if (short === kind && !replace) return;
		if (body !== composed && !replace) {
			ownText = kind;
			return;
		}
		ownText = null;
		undo = pushUndo(undo, { text: body, ...choices(), reason: kind });
		// In the language of the letter it follows.
		language = chosen.language;
		short = kind;
		body = compose();
		composed = body;
		previous = choices();
		copied = null;
		announce(stepText[kind].done());
	}

	/** Their own text for the short letter; the undo above the text brings it back. */
	function swapOwn() {
		if (ownText) write(ownText, true);
		void refocus(() => textarea);
	}

	const stepText: Record<UndoReason, { done: () => string; undo: () => string }> = {
		refill: {
			done: () => (short ? m.message_refilled_short() : m.message_refilled()),
			undo: m.message_undo
		},
		draft: { done: m.message_ai_done, undo: m.message_ai_undo },
		questions: { done: m.message_questions_added, undo: m.message_questions_undo },
		goOn: { done: m.message_go_on_done, undo: m.message_go_on_undo },
		followUp: { done: m.message_follow_up_done, undo: m.message_go_on_undo }
	};

	/** The chosen link goes to a summary in another language than the letter. */
	let linkMismatch = $derived(
		link && link.language !== chosen.language && (!short || body.includes(link.url))
			? link.language
			: null
	);
	/** The link in the text stops working soon, perhaps before the landlord reads the message. */
	let linkEnding = $derived(
		link && body.includes(link.url) && expiresSoon(link.expires_at) ? link.expires_at : null
	);

	/** The new link that took the place of one about to end, said until another is chosen. */
	let renewed = $state<string | null>(null);
	let renewing = $state(false);
	let renewNote = $state<HTMLElement>();

	const submitRenew: SubmitFunction = ({ cancel }) => {
		if (renewing) return cancel();
		renewing = true;
		saveFailure.clear();
		// Not update(): the page's form result would reset the composer's choices.
		return async ({ result }) => {
			const id = result.type === 'success' ? (result.data?.renewedLink as unknown) : null;
			if (typeof id === 'string') await refreshAll();
			renewing = false;
			if (typeof id !== 'string' || !links.some((l) => l.id === id)) {
				saveFailure.show(m.message_link_renew_failed());
				return;
			}
			linkId = id;
			renewed = id;
			changeLink();
			await tick();
			renewNote?.focus({ preventScroll: true });
		};
	};

	/** What the template asks for and the home or the household does not say; those lines are gone. */
	const fieldName: Record<Placeholder, () => string> = {
		address: m.templates_put_address,
		rent: m.templates_put_rent,
		landlord: m.templates_put_landlord,
		move_in: m.templates_put_move_in,
		our_names: m.templates_put_our_names,
		summary_link: m.templates_put_summary_link
	};
	let leftOut = $derived(
		body === composed
			? emptyFields(chosen.body, placeholderValues(fullContext, chosen.language))
					// Whether there is a link stands in the line of choices.
					.filter((name) => name !== 'summary_link')
					.map((name) => fieldName[name]())
			: []
	);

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
	const numberFormat = new Intl.NumberFormat(getLocale());

	// ---- Kept on this device for a week (the member leaves to paste, or finishes tomorrow) ----

	let restored = false;
	onMount(() => {
		let kept: StoredMessage | null = null;
		try {
			kept = parseStoredMessage(localStorage.getItem(storedMessageKey(userId, listingId)), {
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
			// A link in a kept letter was the member's to have.
			if (kept.linkId) sendAnyway = true;
			// One kept before this was noted is known by the step that brought it.
			const brought = kept.undo.at(-1)?.reason;
			short = kept.short ?? (brought === 'goOn' || brought === 'followUp' ? brought : null);
			previous = choices();
			composed = compose();
			body = kept.body;
			keptText = { body, at: kept.at };
			offered = kept.offered;
			offeredAt = kept.offeredAt;
			undo = kept.undo;
			if (kept.offered || short || kept.body !== composed) onresume?.();
		}
		restored = true;
	});

	/** The week runs from the last change to the text, not from the last look at it. */
	let keptText = { body: '', at: 0 };
	function stored(): StoredMessage {
		if (keptText.body !== body) keptText = { body, at: Date.now() };
		return { at: keptText.at, body, ...choices(), offered, offeredAt, undo };
	}

	$effect(() => {
		const state = stored();
		const changed =
			state.offered ||
			state.body !== composed ||
			state.undo.length > 0 ||
			(state.short !== null && !done);
		if (!restored) return;
		try {
			const key = storedMessageKey(userId, listingId);
			if (changed) localStorage.setItem(key, JSON.stringify(state));
			else localStorage.removeItem(key);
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

	const ABOUT_FIELDS = AI_SUMMARY_FIELDS.filter((field) =>
		SUMMARY_FIELD_PARTS.about.includes(field)
	);
	const MONEY_FIELDS = AI_SUMMARY_FIELDS.filter((field) =>
		SUMMARY_FIELD_PARTS.money.includes(field)
	);

	// The fields start from the household's saved summary defaults; only the
	// ticked ones are sent.
	const startFields = (hold: boolean) =>
		AI_SUMMARY_FIELDS.filter(
			(f) => draft.options.fields.includes(f) && !(hold && MONEY_FIELDS.includes(f))
		);
	let fields = $state<SummaryField[]>(untrack(() => startFields(warned)));
	let savings = $state<SavingsMode>(untrack(() => (warned ? 'none' : draft.options.savings)));
	/** The AI draft starts without the money on a warned home, as the letter does. */
	function chooseFields(hold: boolean) {
		fields = startFields(hold);
		savings = hold ? 'none' : draft.options.savings;
	}
	let editingFields = $state(false);

	/** "Namn, Inkomster, Sparande (spann)": what AI will be given, in one line. */
	let uses = $derived.by(() => {
		const names = AI_SUMMARY_FIELDS.filter((f) => fields.includes(f)).map(fieldLabel);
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
				undo = pushUndo(undo, { text: body, ...choices(), reason: 'draft' });
				short = null;
				previous = choices();
				composed = compose();
				body = text;
				copied = null;
				announce(m.message_ai_done());
				await tick();
				// The slip sits right above the draft's first line. Focusing it, not
				// the text, keeps a phone's keyboard from covering the draft.
				slip?.focus({ preventScroll: true });
				slip?.scrollIntoView({ block: 'start' });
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

	/** What the sent message was saved as; "applied" when the status went with it. */
	let sent = $state<'note' | 'applied' | null>(null);
	let sentProblem = $state(false);
	/** Sent and saved: the letter is no longer what to do next. */
	let done = $derived(sent !== null && !offered);
	let sentForm = $state<HTMLFormElement>();
	let savedNote = $state<HTMLElement>();
	/** What is said once it is saved, with when the app asks next. */
	let savedText = $derived(
		[sent === 'applied' ? m.message_saved_applied() : m.message_saved_sent(), nextAsk]
			.filter(Boolean)
			.join(' ')
	);

	/** The answer was given on the page's "Now" card, which goes on from there itself. */
	let fromCard = false;
	/** "Yes, it is sent", from the card; false when the letter needs a look first. */
	export function saveSent(): boolean {
		if (tooLong || !sentForm) return false;
		fromCard = true;
		sentForm.requestSubmit();
		return true;
	}
	export function notSent() {
		offered = false;
	}

	/**
	 * "Yes, I sent it" shows at the tap (spec 7.3): the note, the status and
	 * the stamp here. When it cannot be saved the question comes back with the
	 * text, also after a visit to another page.
	 */
	const submitSent: SubmitFunction = (input) => {
		const stay = fromCard;
		fromCard = false;
		const parsed = parseSentForm(input.formData);
		if (tooLong || !parsed.ok) {
			sentProblem = !tooLong;
			return input.cancel();
		}
		const before = { composed, copied, stored: $state.snapshot(stored()) };
		const key = storedMessageKey(userId, listingId);
		const note = addNote(sentNote(parsed.body), userId);
		const step =
			parsed.markApplied && shouldMarkApplied(status)
				? statusStep({ status: 'applied', viewing_at: null, answer_by: null }, userId)
				: null;
		const elsewhere = m.save_failed_for({ name });
		const here = () => textarea?.isConnected ?? false;

		return noteChanges.submit({
			// Its own id too: a note written right after does not take its place.
			key: [listingId, note.id],
			change: () => (notes) => note.apply(notes),
			onstart: () => {
				offered = false;
				copied = null;
				undo = [];
				composed = body;
				sentProblem = false;
				sent = step ? 'applied' : 'note';
				if (step) onstatus?.();
				void tick().then(() => {
					announce(savedText);
					if (stay) return;
					// The stamp is at the top of the letter, and the button was below it.
					savedNote?.focus({ preventScroll: true });
					savedNote?.scrollIntoView({ block: 'center' });
				});
			},
			onsaved: (saved) => {
				note.savedId = (saved?.noteId as string | undefined) ?? null;
				if (step) step.savedId = (saved?.statusId as string | undefined) ?? null;
				// The other member may have moved the listing on meanwhile.
				if (sent) sent = saved?.sentApplied ? 'applied' : 'note';
			},
			onfailed: () => {
				if (!here()) {
					try {
						// Nothing newer is kept: the question is there on the next visit.
						if (!localStorage.getItem(key))
							localStorage.setItem(key, JSON.stringify(before.stored));
					} catch {
						// Storage full or off: only the slip says it.
					}
					return;
				}
				sent = null;
				offered = true;
				copied = before.copied;
				if (undo.length === 0) undo = before.stored.undo;
				if (composed === before.stored.body) composed = before.composed;
				if (stay) return;
				onresume?.();
				void refocus(() => sentForm?.querySelector<HTMLElement>("button[type='submit']"));
			},
			failed: () => (here() ? m.message_sent_failed() : elsewhere),
			with: step
				? listingChanges.submit({ key: listingId, change: () => setStatus(step), failed: null })
				: undefined
		})(input);
	};
</script>

<!-- One tap: the household's default summary with this listing's rent and address (spec 7.5). -->
{#snippet pdf()}
	<div class="pdf" hidden={withheld}>
		<a
			class="button secondary"
			href="{resolve('/(app)/finances/summary.pdf')}?listing={listingId}"
			download
			onclick={() => (pdfTaken = true)}
		>
			{m.application_pdf()}
		</a>
		{#if pdfTaken && hasAttachedLine}
			<p class="small success" tabindex="-1" bind:this={attachNote}>
				{m.message_pdf_attached_added()}
			</p>
		{:else if pdfTaken}
			<div class="small attach-offer">
				<span role="status">{m.message_pdf_attached_offer()}</span>
				<button type="button" class="link" onclick={addAttachedLine}>
					{m.message_pdf_attached_add()}
				</button>
			</div>
		{:else}
			<p class="muted small">{m.application_pdf_hint()}</p>
		{/if}
	</div>
{/snippet}

<!-- The listing page puts this under its own heading, in a fold. -->
<div class="composer">
	<p class="visually-hidden" role="status">{announcement}</p>

	{#if done}
		<p class="saved" tabindex="-1" bind:this={savedNote}>
			<span class="stamp good">{m.message_stamp_sent()}</span>
			<span>{savedText}</span>
		</p>
	{/if}

	<!-- Template, language and link: right nine times in ten, so folded into one line. -->
	<p class="small choices-line">
		<span>{choicesLine}</span>
		<button
			type="button"
			class="link"
			aria-expanded={choosing}
			aria-controls="message-choices"
			aria-label={choosing ? m.message_choices_done_label() : m.message_choices_change_label()}
			onclick={() => (choosing = !choosing)}
		>
			{choosing ? m.message_ai_fields_done() : m.message_ai_fields_change()}
		</button>
	</p>
	<div class="choices" id="message-choices" hidden={!choosing}>
		{#if templates.length > 1 || short}
			<label>
				{m.message_template_label()}
				<select value={short ? '' : templateId} onchange={chooseTemplate}>
					{#if short}<option value="">{m.message_short_letter()}</option>{/if}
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
						{#if !short && !written[option]}
							<span class="muted small">({m.message_language_missing()})</span>
						{/if}
					</span>
				</label>
			{/each}
		</fieldset>
		{#if links.length > 0}
			<label class="link-choice">
				{m.message_link_label()}
				<select
					bind:value={linkId}
					onchange={() => {
						if (linkId) sendAnyway = true;
						changeLink();
					}}
				>
					<option value="">{m.message_link_none()}</option>
					{#each links as l (l.id)}
						<option value={l.id}>{linkName(l)}</option>
					{/each}
				</select>
			</label>
		{/if}
		<p class="small manage">
			<a href="{resolve('/(app)/finances/summary')}#templates">{m.message_manage_templates()}</a>
			<a href={resolve('/(app)/finances/summary')}>{m.application_pdf_contents()}</a>
		</p>
	</div>
	{#if links.length === 0}
		<p class="muted small no-links">
			{m.message_no_links()}
			<a href={resolve('/(app)/finances/summary')}>{m.message_create_link()}</a>
		</p>
	{/if}
	{#if withheld}
		<p class="small withheld">
			{m.message_warned_left_out()}
			<button type="button" class="link" onclick={addAnyway}>{m.message_warned_add()}</button>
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
	{#if linkEnding}
		<p class="small fallback">
			{m.message_link_expires({ date: unbroken(formatShortDate(linkEnding, timeZone)) })}
		</p>
		<form method="POST" action="?/renewLink" class="renew" use:enhance={submitRenew}>
			<input type="hidden" name="link" value={linkId} />
			<button type="submit" class="link" aria-disabled={renewing || undefined}>
				{m.message_link_renew({ days: RENEWED_LINK_DAYS })}
			</button>
		</form>
	{:else if link && renewed === link.id}
		<p class="small success" tabindex="-1" bind:this={renewNote}>
			{m.message_link_renewed({ date: unbroken(formatShortDate(link.expires_at, timeZone)) })}
		</p>
	{/if}

	{#if otherWrote && short === 'followUp' && !done}
		<p class="small fallback" role="status">{otherWrote}</p>
	{/if}
	{#if ownText && body !== composed}
		<div class="own-text" role="status">
			<p class="small fallback">{m.message_own_kept()}</p>
			<button type="button" class="link" onclick={swapOwn}>{m.message_own_swap()}</button>
		</div>
	{/if}

	<!-- Right above the text it is about, and near the choice that changed it. -->
	{#if lastStep}
		<div class="text-undo" tabindex="-1" bind:this={slip}>
			<span>
				{#if lastStep.reason === 'draft'}<AiMark />{/if}{stepText[lastStep.reason].done()}
			</span>
			<button type="button" class="link" onclick={takeBack}>
				{stepText[lastStep.reason].undo()}
			</button>
			<button
				type="button"
				class="link close"
				aria-label={m.feed_notice_close()}
				onclick={keepText}
			>
				<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M3 3l6 6M9 3l-6 6" /></svg>
			</button>
		</div>
	{/if}

	<label>
		<span class="body-label" tabindex="-1" bind:this={bodyLabel}>{m.message_body_label()}</span>
		<textarea
			bind:this={textarea}
			bind:value={body}
			rows="12"
			lang={chosen.language}
			readonly={drafting}
			aria-busy={drafting}
			aria-describedby={tooLong ? 'message-hint message-length' : 'message-hint'}
			aria-invalid={tooLong ? true : undefined}
			aria-keyshortcuts="Control+Enter Meta+Enter"
			onkeydown={shortcut}
			oninput={() => (copied = null)}></textarea>
	</label>
	<p class="muted small" id="message-hint">
		{m.message_body_hint()}
		<span class="shortcut">{m.message_shortcut_hint()}</span>
	</p>
	{#if leftOut.length > 0}
		<p class="muted small">{m.message_left_out({ fields: leftOut.join(', ') })}</p>
	{/if}
	{#if body.length >= COUNT_FROM}
		<p class="small count" class:error={tooLong} id="message-length">
			{m.message_length({
				count: numberFormat.format(body.length),
				max: numberFormat.format(MESSAGE_MAX)
			})}
			{#if tooLong}{m.message_length_over({ count: numberFormat.format(over) })}{/if}
		</p>
	{/if}

	<!-- What can be done to the letter comes before it is sent. -->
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
					<AiButtonLabel
						working={drafting}
						idle={m.message_ai_write()}
						busy={m.message_ai_writing()}
					/>
				</button>
				<AiSlow working={drafting} />
				{#if tooLong}
					<p class="muted small" id="draft-too-long">{m.message_ai_too_long()}</p>
				{/if}
				{#if draftProblem}<p class="error">{draftErrorText(draftProblem)}</p>{/if}
			</form>
		</details>
	{/if}
	{#if short !== 'followUp'}{@render pdf()}{/if}

	<!-- Then the sending, last, when the text is as they want it. -->
	{#if !offered && !done}<p class="muted small">{m.message_intro()}</p>{/if}
	<div class="send">
		{#if mainSource}
			{@const url = mainSource.url}
			<a
				class={done ? 'button secondary' : 'button'}
				href={url}
				target="_blank"
				rel="noopener noreferrer external"
				onclick={(event) => copyAndOpen(event, url)}
			>
				{m.message_copy_open_at({ source: sourceText(mainSource.source) })}
			</a>
			<button type="button" class="secondary" onclick={() => copy()}>{m.message_copy()}</button>
		{:else}
			<button type="button" class:secondary={done} onclick={() => copy()}>
				{m.message_copy()}
			</button>
			<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- a mailto: link -->
			<a class="button secondary" href={mailtoLink(subject, mailBody)} onclick={openEmail}>
				{m.message_open_email()}
			</a>
		{/if}
	</div>
	{#if copied === 'ok'}
		<p class={tooLong ? 'copy-note' : 'success'}>
			{tooLong
				? m.message_copied_too_long({ count: numberFormat.format(over) })
				: m.message_copied()}
		</p>
	{/if}
	{#if copied === 'email'}<p class="copy-note">{m.message_email_copied()}</p>{/if}
	{#if copied === 'failed'}<p class="copy-note">{m.message_copy_failed()}</p>{/if}

	{#if mainSource}
		<details class="more-ways">
			<summary>{m.message_more_ways()}</summary>
			<ul>
				<li>
					<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- a mailto: link -->
					<a href={mailtoLink(subject, mailBody)} onclick={openEmail}>
						{m.message_open_email()}
					</a>
				</li>
				{#each contactSources.slice(1) as s (s.source)}
					<li>
						<a href={s.url} target="_blank" rel="noopener noreferrer external" onclick={opened}>
							{m.listing_open_at({ source: sourceText(s.source) })}
						</a>
					</li>
				{/each}
			</ul>
		</details>
	{/if}

	{#if offered}
		<form method="POST" action="?/sent" class="sent" bind:this={sentForm} use:enhance={submitSent}>
			<h3>{m.message_sent_title()}</h3>
			<p class="small">
				{status === 'applied' && asksAfterwards
					? m.message_sent_hint_again()
					: m.message_sent_hint()}
			</p>
			<input type="hidden" name="body" value={body} />
			{#if shouldMarkApplied(status)}
				<label class="checkbox">
					<input type="checkbox" name="applied" checked />
					{m.message_mark_applied()}
				</label>
			{/if}
			{#if tooLong}
				<p class="small error" id="sent-too-long">
					{m.message_sent_too_long({ max: numberFormat.format(MESSAGE_MAX) })}
				</p>
			{/if}
			<div class="sent-actions">
				<button
					type="submit"
					class="secondary"
					aria-disabled={tooLong || undefined}
					aria-describedby={tooLong ? 'sent-too-long' : undefined}
				>
					{m.message_save_sent()}
				</button>
				<button type="button" class="link" onclick={() => (offered = false)}>
					{m.message_not_yet()}
				</button>
			</div>
		</form>
	{/if}
	{#if sentProblem}<p class="error" role="alert">{m.error_generic()}</p>{/if}
	<!-- The landlord has it from the application: here it is an extra, not a step on the way. -->
	{#if short === 'followUp'}{@render pdf()}{/if}
</div>

<style>
	.composer > p,
	.composer h3 {
		margin: 0 0 0.75rem;
	}

	.choices-line {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0 0.75rem;
		margin: 0 0 0.5rem;
	}

	.choices[hidden] {
		display: none;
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

	/* Link names are long: the select gets its own row, the radios stay inline. */
	.link-choice {
		grid-column: 1 / -1;
	}

	select {
		min-height: 2.75rem;
	}

	.body-label:focus {
		outline: none;
	}

	/* The keyboard shortcut is only worth saying where there is a keyboard. */
	@media not (hover: hover) {
		.shortcut {
			display: none;
		}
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
		margin: 0;
	}

	.renew {
		margin: -0.5rem 0 0.5rem;
	}

	.own-text {
		margin-bottom: 0.5rem;
	}

	.own-text .fallback {
		margin-bottom: 0;
	}

	/* Thumb-sized hit areas that keep the words aligned with the text around them. */
	.attach-offer button,
	.own-text button,
	.renew button,
	.text-undo button,
	.choices-line button,
	.sent-actions .link,
	.ai-draft .uses button {
		min-height: 2.75rem;
		padding-inline: 0.5rem;
		margin-inline: -0.5rem;
	}

	/* A next step, not an alarm. */
	.copy-note {
		color: var(--color-text);
	}

	.sent-actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem 1.5rem;
	}

	/* The end of applying: stamped, as states are on the coupon. */
	.saved {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem 1rem;
	}

	.saved:focus {
		outline: none;
	}

	form.sent label.checkbox {
		min-height: 2.75rem;
		align-items: center;
	}

	/* Text links still get a thumb-sized hit area. */
	.more-ways a,
	.manage a,
	.no-links a {
		display: inline-flex;
		align-items: center;
		min-height: 2.75rem;
	}

	.no-links a {
		display: flex;
	}

	.more-ways {
		margin: 0 0 0.75rem;
	}

	.more-ways ul {
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.withheld button {
		display: block;
		min-height: 2.75rem;
	}

	.pdf {
		margin: 0 0 1rem;
	}

	.pdf .button {
		min-height: 2.75rem;
	}

	.pdf p {
		margin: 0.35rem 0 0;
	}

	/* A template without the chosen language: said plainly, not as a footnote. */
	.fallback {
		color: var(--color-text);
	}

	.fallback a {
		display: flex;
		align-items: center;
		min-height: 2.75rem;
	}

	.ai-draft {
		margin: 0.75rem 0;
	}

	.ai-draft summary,
	.more-ways summary {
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

	/* In the page, above the text it is about. Not the feed's .undo-slip, which
	   is fixed to the bottom of the screen. */
	.text-undo {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		align-items: center;
		gap: 0 0.75rem;
		margin: 0 0 0.5rem;
		padding: 0.25rem 0.35rem 0.25rem 0.75rem;
		background: var(--color-surface);
		border: 1px solid var(--color-keyline);
		border-radius: var(--radius);
	}

	/* The words take the first row; undo sits under them, close in the corner. */
	.text-undo button:not(.close) {
		grid-row: 2;
		justify-self: start;
		margin-inline-start: -0.5rem;
		font-weight: 700;
	}

	.text-undo button.close {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		grid-row: 1;
		grid-column: 2;
		align-self: start;
		min-width: 2.75rem;
		margin: 0;
		color: var(--color-muted);
	}

	.text-undo .close svg {
		width: 0.7rem;
		height: 0.7rem;
		fill: none;
		stroke: currentColor;
		stroke-width: 1.75;
		stroke-linecap: round;
	}

	.text-undo:focus-visible {
		outline: 2px solid var(--color-keyline);
		outline-offset: 2px;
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

	form.sent button[aria-disabled='true'] {
		border-style: dashed;
		cursor: default;
	}

	.manage {
		display: flex;
		flex-wrap: wrap;
		grid-column: 1 / -1;
		gap: 0 1.25rem;
		margin: 0;
	}
</style>
