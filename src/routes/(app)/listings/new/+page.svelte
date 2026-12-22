<script lang="ts">
	import { onMount, tick, untrack } from 'svelte';
	import { PUBLIC_IOS_SHORTCUT_URL } from '$app/env/public';
	import { resolve } from '$app/paths';
	import { enhance } from '$app/forms';
	import { afterNavigate } from '$app/navigation';
	import { page } from '$app/state';
	import { m } from '#lib/paraglide/messages.js';
	import type { Os } from '#lib/device.ts';
	import { install } from '#lib/install/state.svelte.ts';
	import { findContacts } from '#lib/listings/contact.ts';
	import {
		contractLabel,
		formatDateInWords,
		formatNumber,
		typeLabel
	} from '#lib/listings/labels.ts';
	import {
		endsBeforeStart,
		LISTING_FORM_ORDER,
		type ListingFormErrors,
		type ListingFormField
	} from '#lib/listings/form.ts';
	import { listingErrorText, listingFieldLabel } from '#lib/listings/form-errors.ts';
	import {
		bookmarkletHref,
		CLEARED_FIELD,
		CURRENT_PREFIX,
		foundKeyFacts,
		isUnset,
		missingKeyFields,
		PASTE_MAX_LENGTH,
		samePost
	} from '#lib/listings/paste.ts';
	import {
		draftHasContent,
		draftKey,
		editedSince,
		parseDraft,
		withoutReading,
		type ListingDraft
	} from '#lib/listings/new-draft.ts';
	import { StandingPosition } from '#lib/listings/position.svelte.ts';
	import PhotoViewer from '#lib/listings/PhotoViewer.svelte';
	import { shrinkPhoto } from '#lib/listings/shrink-photo.ts';
	import type { SignProblem } from '#lib/listings/sign.ts';
	import type { ContractType, ListingType } from '#lib/supabase/database.types.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	// What was being added when the page was left, brought back from this device,
	// or the page as it was before a reading that was undone.
	let restored = $state.raw<ListingDraft | null>(null);
	// Emptied with "Start over", so that it can be undone.
	let discarded = $state.raw<ListingDraft | null>(null);
	// Starting over also leaves the last form result behind.
	let dismissed = $state.raw<PageProps['form']>(null);
	let timesEmptied = $state(0);
	let result = $derived(form === dismissed ? null : form);

	// A form result wins; before one, what was shared to the app fills the form.
	let values = $derived<Record<string, string>>(
		(result && 'values' in result && result.values) ||
			(!result && restored?.fields) ||
			(!result && data.shared?.values) ||
			{}
	);
	let shared = $derived(!result && data.shared !== null);
	/** What the page last read from a text: pasted here, or shared to the app. */
	type Reading = {
		values: Record<string, string>;
		pasted: string;
		by: 'ai' | 'rules' | 'failed' | 'photo' | null;
		linkOnly: boolean;
		contractAssumed: boolean;
	};
	// Kept while a save is refused, so the summary and the text stay on the page.
	let kept = $state.raw<Reading | null>(null);
	let read = $derived.by((): Reading | null => {
		if (result?.parsed) return result;
		if (!result && restored) return restored.reading;
		if (!result && data.shared) return { ...data.shared, by: null };
		return kept ?? restored?.reading ?? null;
	});
	// A link on its own is not a text to show again: the box waits for the post's.
	let pastedText = $derived(read && !read.linkOnly ? read.pasted : '');
	// A listing the household already has with this link, shown before saving.
	let duplicate = $derived(
		(result && 'duplicate' in result && result.duplicate) ||
			(!result && data.shared?.duplicate) ||
			null
	);
	let bookmarklet = $derived(bookmarkletHref(page.url.origin));
	let bookmarkletClicked = $state(false);
	// The values the page itself filled in from a paste or a share, as opposed
	// to what the member typed.
	let filledIn = $derived<Record<string, string>>(read?.values ?? {});

	// The entry form as it stands now, once the member has changed something.
	let live = $state.raw<Record<string, string> | null>(null);
	let current = $derived(live ?? values);
	let found = $derived(
		read !== null && !read.linkOnly && foundKeyFacts(read.values, read.contractAssumed)
	);
	let missing = $derived(found ? missingKeyFields(current) : []);
	let contractAssumed = $derived(
		Boolean(read?.contractAssumed) && current.contract_type === 'second_hand'
	);
	let place = $derived([current.address, current.area].filter((part) => part?.trim()).join(', '));
	/** A year typed one figure at a time is a valid date on the way: 0002, 0020. */
	const fullDate = (value: string | undefined) => (value ?? '') >= '1000';

	// Told as soon as both dates are there, not only when a save is refused.
	let periodWrong = $derived(
		fullDate(current.available_from) &&
			fullDate(current.available_to) &&
			endsBeforeStart(current.available_from, current.available_to)
	);
	let facts = $derived.by(() => {
		const contract = contractLabel[current.contract_type as ContractType]?.() ?? '';
		const from = shownDate(current.available_from);
		const to = shownDate(current.available_to);
		const closes = shownDate(current.closes_at);
		return [
			typeLabel[current.type as ListingType]?.() ?? '',
			current.contract_type === 'unknown'
				? ''
				: contractAssumed
					? m.new_listing_assumed({ value: contract })
					: contract,
			periodWrong
				? ''
				: from && to
					? m.new_listing_period({ from, to })
					: from
						? m.new_listing_period_from({ from })
						: to
							? m.new_listing_period_to({ to })
							: '',
			closes ? m.new_listing_closes({ date: closes }) : ''
		].filter((fact) => fact !== '');
	});

	const shownDate = (value: string | undefined) =>
		value && !Number.isNaN(Date.parse(value)) ? formatDateInWords(value) : '';

	/** A figure as the listing will show it, or as typed while it is not one yet. */
	function shownFigure(value: string): string {
		const number = Number(value.replace(/\s/g, '').replace(',', '.'));
		return Number.isFinite(number) ? formatNumber(number) : value;
	}

	/** Puts the page back as it opens, before anything was read or written. */
	function clearPage() {
		reading?.abort();
		reading = null;
		busy = null;
		live = null;
		kept = null;
		restored = null;
		photographed = false;
		photoProblem = null;
		notePhoto = null;
		trouble = null;
		typed = [];
		cleared = [];
		carried = null;
		undoable = null;
		readingUndone = false;
		boxAtUndo = null;
		ownKept = [];
		startedFresh = false;
		beforePaste = null;
		pasteRefused = null;
		position.clear();
	}

	// Another share opened on the same page starts over; without one, what was
	// left unsaved on this device comes back.
	afterNavigate(() => {
		clearPage();
		discarded = null;
		boxText = pastedText;
		entryOpen = !found || wide() || invalidFields.length > 0;
		moreOpen = found;
		if (!data.shared && !form) {
			const draft = readDraft();
			if (draft) void restore(draft);
		}
		drafting = true;
		void startShared();
	});

	/**
	 * What was shared is already filled in by simple rules; have the AI read it
	 * too. Only once the page is cleared above, which stops any reading.
	 */
	async function startShared() {
		await tick();
		if (shared && data.shared?.readWithAi) pasteForm?.requestSubmit();
		if (shared && data.shared?.linkOnly) askForText();
	}

	// The draft of a listing that is not saved yet (new-draft.ts).
	let drafting = false;

	function readDraft(): ListingDraft | null {
		try {
			return parseDraft(localStorage.getItem(draftKey(data.userId)), Date.now());
		} catch {
			// Storage off: nothing was kept.
			return null;
		}
	}

	function currentDraft(): ListingDraft {
		return {
			at: Date.now(),
			token: restored?.token ?? data.token,
			fields: formSnapshot(),
			typed,
			cleared,
			box: pasteBox?.value ?? '',
			reading: read && {
				values: read.values,
				pasted: read.pasted,
				by: read.by,
				linkOnly: read.linkOnly,
				contractAssumed: read.contractAssumed
			},
			photographed,
			position: position.here
		};
	}

	function keepDraft() {
		// What was only shared is still in the page's address.
		if (!drafting || (shared && live === null)) return;
		const draft = currentDraft();
		try {
			if (draftHasContent(draft)) {
				localStorage.setItem(draftKey(data.userId), JSON.stringify(draft));
			} else localStorage.removeItem(draftKey(data.userId));
		} catch {
			// Storage off or full: the page itself still holds everything.
		}
	}

	$effect(() => {
		void [live, read, photographed, position.here];
		untrack(keepDraft);
	});

	async function restore(draft: ListingDraft) {
		restored = draft;
		discarded = null;
		photographed = draft.photographed;
		typed = draft.typed;
		cleared = draft.cleared;
		carried = typed.includes('description') ? null : (draft.fields.description ?? null);
		position.restore(draft.position);
		boxText = draft.box;
		entryOpen = !found || wide();
		moreOpen = found;
		await tick();
		if (pasteBox) pasteBox.value = draft.box;
		live = formSnapshot();
	}

	/** Empties the page for another home; the slip can bring this one back. */
	async function startOver() {
		const draft = currentDraft();
		clearPage();
		dismissed = form;
		timesEmptied += 1;
		discarded = draft;
		boxText = '';
		entryOpen = true;
		moreOpen = false;
		await tick();
		if (pasteBox) pasteBox.value = '';
		live = formSnapshot();
		// The button that was pressed is gone; the one that undoes it took its place.
		undoButton?.focus();
	}
	let undoButton = $state<HTMLButtonElement>();

	// What the last reading replaced, to go back to, and what it put there: the
	// difference from that is what the member has written since.
	type Undo = {
		before: ListingDraft;
		photo: Blob | null;
		discarded: ListingDraft | null;
		after: { fields: Record<string, string>; box: string };
	};
	let undoable = $state.raw<Undo | null>(null);
	let readingUndone = $state(false);
	// The text in the box when a reading was undone: no news to be read again.
	let boxAtUndo = $state<string | null>(null);
	// The member's own fields that the last reading, or undoing it, left alone.
	let ownKept = $state.raw<string[]>([]);
	// The last reading was of another post, so the changes to the one before went with it.
	let startedFresh = $state(false);

	/** Takes back the last reading; what the member had before it, and wrote after it, is there. */
	async function undoReading() {
		if (!undoable || busy) return;
		const { before, photo, discarded: emptied, after } = undoable;
		const now = currentDraft();
		const draft = withoutReading(before, after.fields, now);
		undoable = null;
		dismissed = form;
		kept = null;
		trouble = null;
		photoProblem = null;
		pasteRefused = null;
		notePhoto = photo;
		ownKept = editedSince(after.fields, now);
		startedFresh = false;
		readingUndone = true;
		await restore({
			...draft,
			box: sameText(now.box, after.box) ? draft.box : now.box,
			// A position taken since then is not part of the reading.
			position: position.here ?? draft.position
		});
		discarded = emptied;
		boxAtUndo = boxText;
		await tick();
		// The button that was pressed is gone.
		(readButton ?? pasteButton ?? pasteBox)?.focus({ preventScroll: true });
		reveal(status);
	}

	/** Scrolls no further than it takes to see it, clear of the bars. */
	function reveal(element: HTMLElement | undefined) {
		element?.scrollIntoView({ block: 'nearest' });
	}

	// A photo of a note: the button opens the camera or the pictures, and the
	// chosen photo is shrunk here before it is sent (spec 5, 10).
	let photoForm = $state<HTMLFormElement>();
	let cameraInput = $state<HTMLInputElement>();
	let libraryInput = $state<HTMLInputElement>();
	let positionButton = $state<HTMLButtonElement>();
	const SLOW_MS = 5_000;
	let chosen: File | null = null;
	let photoProblem = $state<SignProblem | null>(null);
	// Whoever photographs a note stands at the home, so the position is offered in the summary.
	let photographed = $state(false);
	const position = new StandingPosition();
	// The photo itself stays in this page's memory, to compare the reading with.
	let notePhoto = $state.raw<Blob | null>(null);
	let photoUrl = $state<string | null>(null);
	let noteButton: HTMLButtonElement | undefined = $state();
	let photoViewer: { open: (at: number) => void } | undefined = $state();
	$effect(() => {
		const address = notePhoto && URL.createObjectURL(notePhoto);
		photoUrl = address;
		return () => {
			if (address) URL.revokeObjectURL(address);
		};
	});
	// With poor reception a reading takes a while: say so rather than look stuck.
	let slow = $state(false);
	$effect(() => {
		if (busy !== 'photo') return;
		const timer = setTimeout(() => (slow = true), SLOW_MS);
		return () => {
			clearTimeout(timer);
			slow = false;
		};
	});

	// The warning under the position can push the save button off the screen.
	let summarySave = $state<HTMLButtonElement>();
	let positionAsked = false;
	$effect(() => {
		if (position.locating || !(position.here || position.problem) || !positionAsked) return;
		positionAsked = false;
		void tick().then(() => summarySave?.scrollIntoView({ block: 'nearest' }));
	});

	function askPosition() {
		positionAsked = true;
		position.locate();
	}

	function photoChosen(input: HTMLInputElement) {
		chosen = input.files?.[0] ?? null;
		// The same photo can be chosen again after a problem.
		input.value = '';
		if (chosen) photoForm?.requestSubmit();
	}

	/** Stops reading a photo, for example the wrong one; the form stays as it was. */
	function cancelPhoto() {
		if (busy !== 'photo') return;
		reading?.abort();
		reading = null;
		busy = null;
	}

	/** The text box as it stands. */
	let boxText = $state(untrack(() => pastedText));
	const sameText = (a: string, b: string) =>
		a.replace(/\r\n?/g, '\n').trim() === b.replace(/\r\n?/g, '\n').trim();
	// The text in the box is no longer the one that was read.
	let boxChanged = $derived(
		found && boxText.trim() !== '' && boxText !== boxAtUndo && !sameText(boxText, pastedText)
	);
	// On a note, the number to call is worth a look while it hangs there.
	let contacts = $derived(found ? findContacts(boxText) : []);
	// The fields the member filled in themselves: no reading replaces them.
	let typed: string[] = [];
	// The fields the member emptied after they had a value: no reading fills them again.
	let cleared: string[] = [];
	// The description as last carried over from the box, until the next reading.
	let carried: string | null = null;

	/**
	 * A corrected word on a note, such as a phone number, is meant for the
	 * listing: the description follows the box until the member edits it there.
	 */
	function boxEdited() {
		if (!pasteBox) return;
		boxText = pasteBox.value;
		pasteRefused = null;
		const text = boxText.trim();
		const field = document.getElementById('f-description');
		if (
			photographed &&
			read &&
			text !== '' &&
			!typed.includes('description') &&
			field instanceof HTMLTextAreaElement
		) {
			field.value = text;
			carried = field.value;
			live = formSnapshot();
		}
		keepDraft();
	}

	const photoProblemText: Record<SignProblem, () => string> = {
		none: m.new_listing_photo_none,
		several: m.new_listing_photo_several,
		unreadable: m.new_listing_photo_unreadable,
		invalid: m.new_listing_photo_invalid,
		failed: m.new_listing_photo_failed
	};

	let pasteBox = $state<HTMLTextAreaElement>();
	let pasteButton = $state<HTMLButtonElement>();
	let status = $state<HTMLElement>();
	let problemSlip = $state<HTMLElement>();
	let readButton = $state<HTMLButtonElement>();

	// One tap for what was just copied. Not every browser lets a page read it;
	// most do, so the button is there from the start and nothing moves for them.
	let canPaste = $state(true);
	onMount(() => (canPaste = typeof navigator.clipboard?.readText === 'function'));
	let pasteRefused = $state<'empty' | 'denied' | null>(null);
	// The page before the text in the box was pasted by the button, which undoing goes back to.
	let beforePaste: { text: string; draft: ListingDraft } | null = null;
	// Why there is no text to read; told above the box, clear of the keyboard.
	let boxProblem = $derived.by(() => {
		if (pasteRefused === 'denied') return m.new_listing_clipboard_denied();
		if (pasteRefused === 'empty') return m.new_listing_clipboard_empty();
		if (result && 'pasteEmpty' in result) return m.new_listing_paste_empty();
		if (read?.linkOnly && busy === null && !readingUndone) return m.new_listing_link_only();
		return '';
	});
	// On a small phone it would otherwise be above the screen.
	$effect(() => {
		if (boxProblem !== '') reveal(problemSlip);
	});

	async function pasteAndRead() {
		if (busy || !pasteBox) return;
		pasteRefused = null;
		const boxBefore = pasteBox.value;
		let copied: string;
		try {
			copied = await navigator.clipboard.readText();
		} catch {
			pasteRefused = 'denied';
			pasteBox?.focus();
			await tick();
			reveal(problemSlip);
			return;
		}
		// Something else started, or was written, while the browser asked.
		if (busy || !pasteBox || pasteBox.value !== boxBefore) return;
		if (copied.trim() === '') {
			pasteRefused = 'empty';
			return;
		}
		const draft = currentDraft();
		pasteBox.value = copied.slice(0, PASTE_MAX_LENGTH);
		boxText = pasteBox.value;
		beforePaste = { text: boxText, draft };
		pasteForm?.requestSubmit();
	}
	let summary = $state<HTMLElement>();
	let pasteForm = $state<HTMLFormElement>();
	let saveForm = $state<HTMLFormElement>();
	let saveButton = $state<HTMLButtonElement>();
	// Which form is on its way to the server. The buttons stay focusable while
	// busy (aria-disabled), so a keyboard or screen reader keeps its place.
	let busy = $state<'parse' | 'photo' | 'save' | null>(null);
	let errors = $derived<ListingFormErrors>((result && 'errors' in result && result.errors) || {});
	let invalidFields = $derived(LISTING_FORM_ORDER.filter((field) => errors[field]));
	// The same, but the dates are checked against each other as they stand now.
	let shownErrors = $derived.by((): ListingFormErrors => {
		const shown = { ...errors };
		if (shown.available_to?.reason === 'before_start') delete shown.available_to;
		if (periodWrong) shown.available_to ??= { reason: 'before_start' };
		return shown;
	});
	let stillInvalid = $derived(invalidFields.filter((field) => shownErrors[field]));
	// An address or a heading is enough, so together they are one thing to fix.
	let needsEither = $derived(
		errors.address?.reason === 'required' && errors.title?.reason === 'required'
	);
	let toFix = $derived(
		needsEither
			? stillInvalid
					.filter((field) => field !== 'title')
					.map((field) => ({
						field,
						label:
							field === 'address' ? m.new_listing_address_or_heading() : listingFieldLabel(field)
					}))
			: stillInvalid.map((field) => ({ field, label: listingFieldLabel(field) }))
	);
	// What went wrong with the last request, told beside the button that sent it.
	let trouble = $state<{ at: 'read' | 'summary' | 'form'; text: string } | null>(null);

	// Once something was read, the long form folds away behind the summary. On a
	// computer there is room for both, so it stays open beside it.
	const wide = () => matchMedia('(min-width: 64rem)').matches;
	let entryOpen = $state(untrack(() => !found || invalidFields.length > 0));
	let moreOpen = $state(untrack(() => found || invalidFields.length > 0));

	/** Unfolds the form as far as a field and goes there. */
	async function goToField(field: ListingFormField) {
		entryOpen = true;
		if (document.getElementById(`f-${field}`)?.closest('.more')) moreOpen = true;
		await tick();
		document.getElementById(`f-${field}`)?.focus();
	}

	// After a save that was not accepted, start at the first field to fix.
	$effect(() => {
		const first = invalidFields[0];
		if (first) void untrack(() => goToField(first));
	});

	// Each device gets its own help; the server cannot tell which, so after loading.
	let os = $state<Os | null>(null);
	onMount(() => (os = install.platform?.os ?? null));
	let shortcutAddress = $derived(`${page.url.origin}/listings/new?text=`);
	let addressCopied = $state(false);

	async function copyShortcutAddress() {
		try {
			await navigator.clipboard.writeText(shortcutAddress);
			addressCopied = true;
		} catch {
			// Not allowed to copy: the address is on the page to select by hand.
		}
	}

	/** The entry form's fields as they stand. */
	function formSnapshot(): Record<string, string> {
		const fields: Record<string, string> = {};
		if (!saveForm) return fields;
		for (const [name, value] of new FormData(saveForm)) {
			if (typeof value === 'string') fields[name] = value;
		}
		return fields;
	}

	/** Puts back what the member typed while the text was being read. */
	function restoreTyped(before: Record<string, string>, now: Record<string, string>) {
		const focused = document.activeElement;
		return async () => {
			await tick();
			for (const [name, value] of Object.entries(now)) {
				if (before[name] === value) continue;
				const field = saveForm?.elements.namedItem(name);
				if (
					field instanceof HTMLInputElement ||
					field instanceof HTMLTextAreaElement ||
					field instanceof HTMLSelectElement
				) {
					field.value = value;
				}
			}
			// The entry form is drawn again, so a field in it is found by its id;
			// anything else, such as the paste button, is still the same element.
			const target = focused?.id.startsWith('f-') ? document.getElementById(focused.id) : focused;
			if (target instanceof HTMLElement && target !== document.body) {
				target.focus({ preventScroll: true });
			}
		};
	}

	/**
	 * Sends what the member typed or changed along, so a reading fills only the
	 * other fields, however many readings there are. Values the page filled in
	 * itself (from an earlier reading) are left out, so reading another listing replaces them.
	 */
	function addTyped(formData: FormData) {
		for (const [name, value] of Object.entries(formSnapshot())) {
			if (cleared.includes(name)) {
				formData.append(CLEARED_FIELD, name);
				continue;
			}
			if (!typed.includes(name)) {
				if (value === (filledIn[name] ?? '')) continue;
				// The box's own text, not something typed in the form.
				if (name === 'description' && value === carried) continue;
			}
			formData.set(`${CURRENT_PREFIX}${name}`, value);
		}
	}

	/** Notes that the member changed a field, and whether they emptied it. */
	function fieldEdited(name: string) {
		live = formSnapshot();
		if (!name) return;
		if (!typed.includes(name)) typed = [...typed, name];
		if (!isUnset(name, live[name])) cleared = cleared.filter((other) => other !== name);
		// Emptied before anything was read into it: still open for a reading.
		else if (!cleared.includes(name) && !isUnset(name, filledIn[name])) {
			cleared = [...cleared, name];
		}
	}

	/** What a reading starts from. */
	type Start = {
		/** The page to go back to when it is undone. */
		before: ListingDraft;
		/** The form as it was sent. */
		sent: Record<string, string>;
		photo: Blob | null;
		/** It is a post about another home: nothing of the last one follows along. */
		another: boolean;
	};

	/** Puts a finished reading in the form, unless the member saved in the meantime. */
	async function showReading(
		kind: 'parse' | 'photo',
		{ before, sent, photo, another }: Start,
		update: (options: { reset: boolean; navigate: boolean }) => Promise<void>
	) {
		// With what was written while it was read, so that undoing keeps that too.
		const now = currentDraft();
		const start: ListingDraft = {
			...now,
			reading: before.reading,
			box: kind === 'parse' ? before.box : now.box,
			photographed: before.photographed
		};
		const putBack = restoreTyped(sent, now.fields);
		readingUndone = false;
		boxAtUndo = null;
		startedFresh = false;
		if (another) {
			const written = (name: string) => sent[name] !== now.fields[name];
			startedFresh = typed.some((name) => !written(name));
			typed = typed.filter(written);
			cleared = cleared.filter(written);
			position.clear();
			photographed = false;
			notePhoto = null;
		}
		// Stay on a shared post's own address: moving on from it would clear the page.
		await update({ reset: false, navigate: false });
		await putBack();
		live = formSnapshot();
		boxText = pasteBox?.value ?? '';
		carried = null;
		beforePaste = null;
		if (busy !== kind) return;
		busy = null;
		ownKept = typed.filter((name) => cleared.includes(name) || !isUnset(name, live?.[name]));
		const replaced = LISTING_FORM_ORDER.some(
			(name) => !isUnset(name, now.fields[name]) && live?.[name] !== now.fields[name]
		);
		// Nothing found and nothing replaced: there is nothing to take back.
		undoable =
			found || replaced
				? { before: start, photo, discarded, after: { fields: live, box: boxText } }
				: null;
		// The form is no longer empty, as the slip says; undoing brings it back.
		if (found) discarded = null;
		// Never fold away a field the member is in.
		const writing = document.activeElement?.id.startsWith('f-') ?? false;
		entryOpen = !found || wide() || writing;
		moreOpen ||= found;
		await tick();
		// Show what was found, unless the member is busy in the form.
		if (document.activeElement?.id.startsWith('f-')) return;
		if (read?.linkOnly) {
			askForText();
			return;
		}
		reveal(summary);
		// Where both do not fit, how it went comes first.
		reveal(status);
	}

	/** Only a link came: empty the box and put the member in it, ready to paste. */
	function askForText() {
		if (!pasteBox) return;
		pasteBox.value = '';
		boxText = '';
		pasteBox.focus();
	}

	// Stops a reading that is under way when the member saves without waiting.
	let reading: AbortController | null = null;

	// One status line, on the page from the start, so a change in it is read out.
	let readStatus = $derived.by(() => {
		if (busy === 'parse') {
			return shared && data.shared?.readWithAi
				? m.new_listing_shared_reading()
				: m.new_listing_paste_busy();
		}
		// The latest photo gave nothing: do not praise an earlier reading beside it.
		if (photoProblem || busy === 'photo') return '';
		if (readingUndone) {
			const own = ownKept.length > 0 ? ` ${m.new_listing_own_kept()}` : '';
			return m.new_listing_reading_undone() + own;
		}
		if (!read) return '';
		// Told above the box, where the text is to go.
		if (read.linkOnly) return '';
		const failed = read.by === 'failed' ? `${m.new_listing_paste_ai_failed()} ` : '';
		if (!found) return failed + m.new_listing_nothing_found();
		const own = startedFresh
			? ` ${m.new_listing_started_fresh()}`
			: ownKept.length > 0
				? ` ${m.new_listing_own_kept()}`
				: '';
		if (failed) return failed + m.new_listing_check_closely() + own;
		if (read.by === 'photo') return m.new_listing_photo_done() + own;
		if (read.by === 'ai') return m.new_listing_paste_done_ai() + own;
		if (read.by === null) return m.new_listing_shared_done();
		return m.new_listing_paste_done() + own;
	});

	// The member's own fields, named beside what was read, unless named as missing there.
	let keptFields = $derived(
		readingUndone
			? []
			: LISTING_FORM_ORDER.filter((field) => ownKept.includes(field) && !missing.includes(field))
	);

	const value = (name: string, fallback = '') => values[name] ?? fallback;
</script>

{#snippet fieldError(field: ListingFormField)}
	{@const error = shownErrors[field]}
	<!-- Read once, as the field's description, not again as part of its label. -->
	{#if error}<span class="field-error" id="e-{field}" aria-hidden="true">
			{listingErrorText(error)}
		</span>{/if}
{/snippet}

<!-- A key fact the text did not give is marked where it is filled in. -->
{#snippet fieldName(field: ListingFormField, label: string)}
	<span>
		{label}
		{#if missing.includes(field)}<span class="badge muted missing-mark">
				{m.listing_missing()}
			</span>{/if}
	</span>
{/snippet}

<!-- Optional: the member's own position as the home's, for the map and travel times. -->
{#snippet standingHere()}
	<div class="standing-here">
		<div class="photo-buttons">
			<button
				type="button"
				class="secondary"
				bind:this={positionButton}
				aria-describedby="standing-here-status"
				aria-disabled={position.locating || undefined}
				onclick={() => {
					if (position.locating) return;
					if (position.here) position.clear();
					else askPosition();
				}}
			>
				{position.here ? m.new_listing_position_remove() : m.new_listing_position_button()}
			</button>
			{#if position.rough}
				<button
					type="button"
					class="secondary"
					onclick={() => {
						// This button goes away while the place is looked up again.
						positionButton?.focus();
						askPosition();
					}}
				>
					{m.new_listing_position_retry()}
				</button>
			{/if}
		</div>
		<p
			role="status"
			id="standing-here-status"
			class="small"
			class:muted={!position.problem && !position.rough}
			class:warning={position.problem || position.rough}
		>
			{#if position.locating}{m.new_listing_position_busy()}{:else if position.problem}{position.problem ===
				'denied'
					? m.new_listing_position_denied()
					: m.new_listing_position_unavailable()}
				{#if position.here}{m.new_listing_position_kept()}{/if}{:else if position.here}{(position.rough
					? m.new_listing_position_rough
					: m.new_listing_position_done)({
					meters: formatNumber(Math.max(1, Math.round(position.here.accuracy)))
				})}{:else}{m.new_listing_position_hint()}{/if}
		</p>
	</div>
{/snippet}

{#snippet troubleAt(place: 'read' | 'summary' | 'form')}
	{#if trouble?.at === place}<p class="warning trouble" role="alert">{trouble.text}</p>{/if}
{/snippet}

{#snippet fieldLink(field: ListingFormField, label: string)}
	<a
		href="#f-{field}"
		onclick={(event) => {
			event.preventDefault();
			void goToField(field);
		}}
	>
		{label}
	</a>
{/snippet}

{#snippet pasteAction()}
	<!-- Stays in its place while the text is read, so a second tap does nothing. -->
	{#if canPaste}
		<button
			type="button"
			class="paste"
			class:secondary={boxText.trim() !== '' || found}
			bind:this={pasteButton}
			aria-disabled={busy !== null || undefined}
			onclick={pasteAndRead}
		>
			{!found && (boxText.trim() === '' || busy !== null)
				? m.new_listing_paste_clipboard()
				: m.new_listing_paste_another()}
		</button>
	{/if}
{/snippet}

{#snippet saveLabel()}
	{#if busy === 'save'}{m.new_listing_saving()}{:else if duplicate}{m.new_listing_save_anyway()}{:else}{m.new_listing_save()}{/if}
{/snippet}

{#snippet duplicateWarning(listing: NonNullable<typeof duplicate>)}
	<p class="warning" role="alert">
		{listing.name
			? m.new_listing_duplicate_named({ name: listing.name })
			: m.new_listing_duplicate()}
		<a href={resolve('/(app)/listings/[id]', { id: listing.id })}>
			{m.new_listing_duplicate_open()}
		</a>
	</p>
{/snippet}

<svelte:head>
	<title>{m.new_listing_title()} · {m.app_name()}</title>
</svelte:head>

<p class="back"><a href={resolve('/(app)')}>← {m.listing_back()}</a></p>
<h1>{m.new_listing_title()}</h1>
{#if restored && !result && !readingUndone}
	<div class="fetching draft-slip">
		<p role="status">{m.new_listing_draft_restored()}</p>
		<button type="button" class="secondary" onclick={startOver}>
			{m.new_listing_draft_discard()}
		</button>
	</div>
{:else if discarded}
	<div class="fetching draft-slip">
		<p role="status">{m.new_listing_draft_discarded()}</p>
		<button
			type="button"
			class="secondary"
			bind:this={undoButton}
			onclick={() => discarded && restore(discarded)}
		>
			{m.new_listing_draft_undo()}
		</button>
	</div>
{/if}

<div class="workbench">
	<section class="card source">
		<h2>{data.ai ? m.new_listing_paste_or_photo_title() : m.new_listing_paste_title()}</h2>
		{#if data.ai}
			<!-- The inputs have no name: only the shrunk photo is ever sent. -->
			<form
				method="POST"
				action="?/photo"
				enctype="multipart/form-data"
				class="photo-form"
				bind:this={photoForm}
				use:enhance={async ({ formData, cancel, controller }) => {
					const file = chosen;
					chosen = null;
					if (busy || !file) return cancel();
					busy = 'photo';
					reading = controller;
					photoProblem = null;
					trouble = null;
					pasteRefused = null;
					const photo = await shrinkPhoto(file);
					if (!photo) {
						cancel();
						// Saved or cancelled while the photo was being opened: that stands.
						if (busy !== 'photo' || reading !== controller) return;
						busy = null;
						photoProblem = 'invalid';
						return;
					}
					formData.set('photo', photo, 'photo.jpg');
					addTyped(formData);
					const before = currentDraft();
					const start = { before, sent: before.fields, photo: notePhoto, another: false };
					return async ({ result, update }) => {
						if (reading !== controller) return;
						if (result.type === 'failure' || result.type === 'error') {
							// The form stays as it was, with what it held before the photo.
							if (busy === 'photo') busy = null;
							photoProblem =
								(result.type === 'failure' &&
									(result.data?.photoProblem as SignProblem | undefined)) ||
								'failed';
							return;
						}
						if (result.type === 'success') {
							photographed = true;
							notePhoto = photo;
						}
						await showReading('photo', start, update);
					};
				}}
			>
				<input
					type="file"
					accept="image/*"
					capture="environment"
					hidden
					bind:this={cameraInput}
					onchange={(event) => photoChosen(event.currentTarget)}
				/>
				<input
					type="file"
					accept="image/*"
					hidden
					bind:this={libraryInput}
					onchange={(event) => photoChosen(event.currentTarget)}
				/>
				<div class="photo-buttons ways">
					{@render pasteAction()}
					<button
						type="button"
						class="camera"
						class:secondary={canPaste || found}
						aria-describedby="photo-note"
						aria-disabled={busy !== null || undefined}
						onclick={() => busy === null && cameraInput?.click()}
					>
						{m.new_listing_photo_button()}
					</button>
					<!-- One button for both, so its place and the keyboard's stay the same. -->
					<button
						type="button"
						class="secondary"
						aria-describedby="photo-note"
						aria-disabled={busy === 'parse' || busy === 'save' || undefined}
						onclick={() => {
							if (busy === 'photo') cancelPhoto();
							else if (busy === null) libraryInput?.click();
						}}
					>
						{busy === 'photo' ? m.new_listing_photo_cancel() : m.new_listing_photo_choose()}
					</button>
				</div>
				<!-- The status takes the note's place, so nothing below moves. -->
				<div class="photo-lines">
					{#if !read}
						<p class="muted small" class:away={busy === 'photo'} id="photo-note">
							{m.new_listing_photo_note()}
						</p>
					{/if}
					<p role="status" class="photo-status">
						{#if busy === 'photo'}{slow
								? m.new_listing_photo_slow()
								: m.new_listing_photo_busy()}{/if}
					</p>
				</div>
				{#if photoProblem}<p class="warning" role="alert">
						{photoProblemText[photoProblem]()}
					</p>{/if}
			</form>
		{/if}
		{#if !read && !data.ai}<p class="muted">{m.new_listing_paste_intro()}</p>{/if}
		<form
			method="POST"
			action="?/parse"
			bind:this={pasteForm}
			use:enhance={({ formData, cancel, controller }) => {
				if (busy) return cancel();
				const text = pasteBox?.value ?? '';
				if (text.trim() === '') return cancel();
				pasteRefused = null;
				const pasted = beforePaste?.text === text ? beforePaste.draft : null;
				// "Paste another" says so itself; a text put in the box by hand has to tell.
				const another =
					read !== null &&
					!read.linkOnly &&
					(pasted ? !sameText(text, read.pasted) : !samePost(text, read.pasted));
				busy = 'parse';
				reading = controller;
				photoProblem = null;
				trouble = null;
				if (!another) addTyped(formData);
				const start = {
					before: pasted ?? currentDraft(),
					sent: formSnapshot(),
					photo: notePhoto,
					another
				};
				void tick().then(() => reveal(status));
				return async ({ result, update }) => {
					if (result.type === 'error') {
						// No reception: update() would replace the page, and with it everything here.
						if (busy !== 'parse') return;
						busy = null;
						trouble = { at: 'read', text: m.new_listing_not_read() };
						return;
					}
					await showReading('parse', start, update);
				};
			}}
		>
			{#if shared && data.shared?.url}
				<input type="hidden" name="shared_url" value={data.shared.url} />
			{/if}
			{#if read?.linkOnly}
				<input type="hidden" name="pending_url" value={read.values.url} />
			{/if}
			{#if !data.ai && canPaste}<div class="photo-buttons ways">{@render pasteAction()}</div>{/if}
			<!-- Above the box, so a phone's keyboard does not cover it. -->
			{#if boxProblem}<p class="warning" role="alert" id="box-problem" bind:this={problemSlip}>
					{boxProblem}
				</p>{/if}
			{#if photoUrl}
				<button
					type="button"
					class="note-photo"
					bind:this={noteButton}
					aria-haspopup="dialog"
					aria-label={m.new_listing_photo_show()}
					onclick={() => photoViewer?.open(0)}
				>
					<img src={photoUrl} alt="" />
				</button>
			{/if}
			<label>
				{data.ai && !read ? m.new_listing_paste_or_label() : m.new_listing_paste_label()}
				<textarea
					name="pasted"
					bind:this={pasteBox}
					rows={found ? (read?.by === 'photo' ? 6 : 2) : 3}
					maxlength="20000"
					value={pastedText}
					oninput={boxEdited}
					aria-describedby={boxProblem
						? 'box-problem'
						: data.ai && !read
							? 'photo-note'
							: undefined}></textarea>
			</label>
			<p role="status" class="muted small box-changed">
				{#if boxChanged}{m.new_listing_box_changed()}{/if}
			</p>
			<div class="photo-buttons read-buttons">
				<!-- The status below says that it is reading; the button keeps its name. -->
				{#if boxText.trim() !== ''}
					<button
						type="submit"
						bind:this={readButton}
						class:secondary={found}
						aria-disabled={busy !== null || undefined}
					>
						{found ? m.new_listing_paste_again() : m.new_listing_paste_button()}
					</button>
				{/if}
				{#if undoable && busy === null}
					<button type="button" class="secondary" onclick={undoReading}>
						{m.new_listing_reading_undo()}
					</button>
				{/if}
			</div>
			<!-- Under the box, which therefore stays where it is, and next to what was found. -->
			<p
				role="status"
				id="read-status"
				class="read-status"
				bind:this={status}
				class:success={busy !== 'parse' &&
					found &&
					!readingUndone &&
					read?.by !== 'failed' &&
					readStatus !== ''}
				class:warning={busy !== 'parse' &&
					read !== null &&
					!found &&
					!readingUndone &&
					readStatus !== ''}
			>
				{readStatus}
			</p>
			{@render troubleAt('read')}
		</form>
		{#if found}
			<section class="read-summary" aria-labelledby="read-summary-title" bind:this={summary}>
				<h3 id="read-summary-title">{m.new_listing_found_title()}</h3>
				<dl class="fact-boxes">
					{#each [{ label: m.listing_box_rent(), value: current.rent_sek }, { label: m.listing_field_rooms(), value: current.rooms }, { label: m.listing_box_size(), value: current.size_m2 }] as box (box.label)}
						<div class:missing={!box.value?.trim()}>
							<dt class="box-label">{box.label}</dt>
							<dd>{box.value?.trim() ? shownFigure(box.value) : m.listing_missing()}</dd>
						</div>
					{/each}
				</dl>
				{#if place}<p class="summary-place">{place}</p>{/if}
				{#if facts.length > 0}<p>{facts.join(' · ')}</p>{/if}
				{#if periodWrong}
					<p class="warning">
						{m.listing_error_before_start()}
						{@render fieldLink('available_to', m.new_listing_available_to())}
					</p>
				{/if}
				{#if keptFields.length > 0}
					<p id="kept-title" class="muted missing-title">{m.new_listing_kept_title()}</p>
					<ul class="missing-fields" aria-labelledby="kept-title">
						{#each keptFields as field (field)}
							<li>{@render fieldLink(field, listingFieldLabel(field))}</li>
						{/each}
					</ul>
				{/if}
				{#each contacts as contact (contact)}
					<p class="summary-contact">
						{m.new_listing_contact({ contact })}
						{#if photographed}<span class="muted small">{m.new_listing_contact_check()}</span>{/if}
					</p>
				{/each}
				{#if missing.length > 0}
					<p id="missing-title" class="muted missing-title">{m.new_listing_missing_title()}</p>
					<ul class="missing-fields" aria-labelledby="missing-title">
						{#each missing as field (field)}
							<li>{@render fieldLink(field, listingFieldLabel(field))}</li>
						{/each}
					</ul>
				{/if}
				{#if photographed}{@render standingHere()}{/if}
				{#if duplicate}{@render duplicateWarning(duplicate)}{/if}
				{@render troubleAt('summary')}
				<button
					type="submit"
					form="listing-form"
					bind:this={summarySave}
					class:secondary={entryOpen}
					aria-disabled={busy === 'save' || undefined}
				>
					{@render saveLabel()}
				</button>
			</section>
		{/if}
		<details>
			<summary>{m.new_listing_quick_title()}</summary>
			{#if os === 'ios'}
				<p>{m.new_listing_ios_first()}</p>
				<p>{m.new_listing_ios_intro()}</p>
				{#if PUBLIC_IOS_SHORTCUT_URL}
					<!-- An iCloud link, outside the app. -->
					<!-- eslint-disable svelte/no-navigation-without-resolve -->
					<p>
						<a class="button secondary" href={PUBLIC_IOS_SHORTCUT_URL} rel="external noreferrer">
							{m.new_listing_ios_get()}
						</a>
					</p>
					<!-- eslint-enable svelte/no-navigation-without-resolve -->
				{:else}
					<ol>
						<li>{m.new_listing_ios_step_new()}</li>
						<li>{m.new_listing_ios_step_input()}</li>
						<li>{m.new_listing_ios_step_encode()}</li>
						<li>
							{m.new_listing_ios_step_open()}
							<code class="shortcut-address">{shortcutAddress}</code>
							<button type="button" class="secondary" onclick={copyShortcutAddress}>
								{addressCopied ? m.new_listing_ios_copied() : m.new_listing_ios_copy()}
							</button>
						</li>
					</ol>
				{/if}
				<p>{m.new_listing_ios_use()}</p>
			{:else if os === 'android'}
				<p>{m.new_listing_quick_android()}</p>
			{/if}
			<!-- Only on a device with a mouse: a phone has no bookmarks bar to drag to. -->
			<div class="bookmarklet" class:hidden={os === 'ios' || os === 'android'}>
				<p id="bookmarklet-how">{m.new_listing_quick_computer()}</p>
				<!-- A bookmarklet is a javascript: link by design; it runs only from the bookmarks bar. -->
				<!-- eslint-disable svelte/no-navigation-without-resolve -->
				<p>
					<a
						class="button secondary"
						draggable="true"
						href={bookmarklet}
						aria-describedby="bookmarklet-how"
						onclick={(event) => {
							// Clicked here it would only open this page again; say how it is used.
							event.preventDefault();
							bookmarkletClicked = true;
						}}
					>
						{m.new_listing_bookmarklet()}
					</a>
				</p>
				<!-- eslint-enable svelte/no-navigation-without-resolve -->
				<p role="status" class="muted small">
					{#if bookmarkletClicked}{m.new_listing_bookmarklet_drag()}{/if}
				</p>
				<p class="muted small">{m.new_listing_quick_phone()}</p>
			</div>
		</details>
	</section>

	<div class="entry-side">
		{#if result && 'saveFailed' in result && !trouble}<p class="warning" role="alert">
				{m.error_generic()}
			</p>{/if}
		{#if toFix.length > 0}
			<div class="warning to-fix" role="alert">
				<p>{m.new_listing_errors()}</p>
				<ul class="missing-fields">
					{#each toFix as { field, label } (field)}
						<li>{@render fieldLink(field, label)}</li>
					{/each}
				</ul>
			</div>
		{/if}
		{#if duplicate && !found}{@render duplicateWarning(duplicate)}{/if}

		<!-- Keyed on the form result (or, before one, on what was shared) so the fields
     pick up the values that were read. They are set as defaults: drawing the
     page again then never overwrites what the member has typed. -->
		{#key result ?? restored ?? `${page.url.href} ${timesEmptied}`}
			<form
				method="POST"
				action="?/save"
				class="settings"
				id="listing-form"
				bind:this={saveForm}
				novalidate
				oninput={(event) => {
					fieldEdited((event.target as HTMLInputElement).name);
				}}
				use:enhance={({ cancel, submitter }) => {
					// A second tap while the first is on its way would save the home twice.
					if (busy === 'save') return cancel();
					// Saved while the text is still being read: what the form shows now counts.
					reading?.abort();
					busy = 'save';
					kept = read;
					trouble = null;
					const at = submitter === summarySave ? 'summary' : 'form';
					return async ({ result, update }) => {
						if (result.type === 'error') {
							// No reception: update() would replace the page, and with it everything here.
							busy = null;
							trouble = { at, text: m.new_listing_not_sent() };
							await tick();
							// The slip pushes the button down: keep both in sight.
							if (at === 'summary') summarySave?.scrollIntoView({ block: 'nearest' });
							return;
						}
						// Saved. A trip to the sign-in page is not: the draft waits here.
						if (result.type === 'redirect' && result.location.startsWith('/listings/')) {
							drafting = false;
							try {
								localStorage.removeItem(draftKey(data.userId));
							} catch {
								// Storage off: nothing was kept.
							}
						}
						// On success the page moves to the new listing; on a refusal the
						// form shows why. Either way the fields keep what was typed.
						await update({ reset: false, navigate: false });
						live = null;
						busy = null;
						if (result.type === 'failure' && result.data && 'saveFailed' in result.data) {
							trouble = { at, text: m.error_generic() };
						}
						// Refused without a field to fix: stay at the button, drawn again.
						await tick();
						if (invalidFields.length > 0) return;
						(submitter?.isConnected ? submitter : saveButton)?.focus({ preventScroll: true });
					};
				}}
			>
				<details
					class="entry"
					class:foldable={found}
					open={!found || entryOpen}
					ontoggle={(event) => {
						if (found) entryOpen = event.currentTarget.open;
					}}
				>
					<summary>{m.new_listing_edit()}</summary>
					<fieldset>
						<legend>{m.new_listing_basics()}</legend>
						<label>
							{m.new_listing_url()}
							<input
								type="url"
								name="url"
								defaultValue={value('url')}
								maxlength="2000"
								placeholder="https://"
								id="f-url"
								aria-invalid={errors.url ? 'true' : undefined}
								aria-describedby={errors.url ? 'e-url' : undefined}
							/>
							<span class="muted small">{m.new_listing_url_hint()}</span>
							{@render fieldError('url')}
						</label>
						<label>
							{@render fieldName('address', m.new_listing_address())}
							<input
								name="address"
								defaultValue={value('address')}
								maxlength="300"
								id="f-address"
								aria-invalid={errors.address ? 'true' : undefined}
								aria-describedby={errors.address ? 'e-address' : undefined}
							/>
							<!-- The error says the same thing. -->
							{#if !needsEither}<span class="muted small">{m.new_listing_address_hint()}</span>{/if}
							{@render fieldError('address')}
						</label>
						{#if position.here}
							<input type="hidden" name="lat" value={position.here.lat} />
							<input type="hidden" name="lng" value={position.here.lng} />
						{/if}
						{#if !(found && photographed)}{@render standingHere()}{/if}
						<label>
							{@render fieldName('area', m.new_listing_area())}
							<input
								name="area"
								defaultValue={value('area')}
								maxlength="200"
								placeholder={data.exampleArea ?? undefined}
								id="f-area"
								aria-invalid={errors.area ? 'true' : undefined}
								aria-describedby={errors.area ? 'e-area' : undefined}
							/>
							{@render fieldError('area')}
						</label>
						<label>
							{m.new_listing_heading()}
							<input
								name="title"
								defaultValue={value('title')}
								maxlength="300"
								id="f-title"
								aria-invalid={errors.title ? 'true' : undefined}
								aria-describedby={errors.title
									? needsEither
										? 'e-address'
										: 'e-title'
									: undefined}
							/>
							<span class="muted small">{m.new_listing_heading_hint()}</span>
							<!-- Either one is enough: said once, at the address. -->
							{#if !needsEither}{@render fieldError('title')}{/if}
						</label>
						<div class="row">
							<label>
								{@render fieldName('type', m.listing_field_type())}
								<select
									name="type"
									value={value('type')}
									id="f-type"
									aria-invalid={errors.type ? 'true' : undefined}
									aria-describedby={errors.type ? 'e-type' : undefined}
								>
									<option value="">{m.listing_unknown()}</option>
									{#each Object.entries(typeLabel) as [key, label] (key)}
										<option value={key}>{label()}</option>
									{/each}
								</select>
								{@render fieldError('type')}
							</label>
							<label>
								{@render fieldName('contract_type', m.listing_field_contract())}
								<select
									name="contract_type"
									value={value('contract_type', 'unknown')}
									id="f-contract_type"
									aria-invalid={errors.contract_type ? 'true' : undefined}
									aria-describedby={errors.contract_type
										? 'e-contract_type'
										: contractAssumed
											? 'contract-assumed'
											: undefined}
								>
									{#each Object.entries(contractLabel) as [key, label] (key)}
										<option value={key}>{label()}</option>
									{/each}
								</select>
								{#if contractAssumed}<span
										class="muted small"
										id="contract-assumed"
										aria-hidden="true"
									>
										{m.new_listing_contract_assumed()}
									</span>{/if}
								{@render fieldError('contract_type')}
							</label>
						</div>
					</fieldset>

					<fieldset>
						<legend>{m.new_listing_size_and_rent()}</legend>
						<div class="row">
							<label>
								{@render fieldName('rent_sek', m.new_listing_rent())}
								<input
									inputmode="numeric"
									name="rent_sek"
									class="figure"
									defaultValue={value('rent_sek')}
									id="f-rent_sek"
									aria-invalid={errors.rent_sek ? 'true' : undefined}
									aria-describedby={errors.rent_sek ? 'e-rent_sek' : undefined}
								/>
								{@render fieldError('rent_sek')}
							</label>
							<label>
								{m.new_listing_utilities()}
								<input
									inputmode="numeric"
									name="utilities_sek"
									class="figure"
									defaultValue={value('utilities_sek')}
									id="f-utilities_sek"
									aria-invalid={errors.utilities_sek ? 'true' : undefined}
									aria-describedby={errors.utilities_sek ? 'e-utilities_sek' : undefined}
								/>
								{@render fieldError('utilities_sek')}
							</label>
						</div>
						<div class="row">
							<label>
								{@render fieldName('rooms', m.listing_field_rooms())}
								<input
									inputmode="decimal"
									name="rooms"
									class="figure"
									defaultValue={value('rooms')}
									id="f-rooms"
									aria-invalid={errors.rooms ? 'true' : undefined}
									aria-describedby={errors.rooms ? 'e-rooms' : undefined}
								/>
								{@render fieldError('rooms')}
							</label>
							<label>
								{@render fieldName('size_m2', m.new_listing_size())}
								<input
									inputmode="decimal"
									name="size_m2"
									class="figure"
									defaultValue={value('size_m2')}
									id="f-size_m2"
									aria-invalid={errors.size_m2 ? 'true' : undefined}
									aria-describedby={errors.size_m2 ? 'e-size_m2' : undefined}
								/>
								{@render fieldError('size_m2')}
							</label>
						</div>
					</fieldset>

					<details
						class="more"
						open={moreOpen}
						ontoggle={(event) => (moreOpen = event.currentTarget.open)}
					>
						<summary>{m.new_listing_details()}</summary>
						<fieldset aria-label={m.new_listing_details()}>
							<div class="row">
								{#each [['balcony', m.listing_field_balcony()], ['garden', m.listing_field_garden()], ['furnished', m.listing_field_furnished()]] as [name, label] (name)}
									<label>
										{label}
										<select {name} value={value(name)} id="f-{name}">
											<option value="">{m.listing_unknown()}</option>
											<option value="yes">{m.listing_yes()}</option>
											<option value="no">{m.listing_no()}</option>
										</select>
									</label>
								{/each}
							</div>
							<div class="row">
								<label>
									{m.listing_field_build_year()}
									<input
										inputmode="numeric"
										name="build_year"
										class="figure"
										defaultValue={value('build_year')}
										id="f-build_year"
										aria-invalid={errors.build_year ? 'true' : undefined}
										aria-describedby={errors.build_year ? 'e-build_year' : undefined}
									/>
									{@render fieldError('build_year')}
								</label>
								<label>
									{m.listing_field_renovation_year()}
									<input
										inputmode="numeric"
										name="renovation_year"
										class="figure"
										defaultValue={value('renovation_year')}
										id="f-renovation_year"
										aria-invalid={errors.renovation_year ? 'true' : undefined}
										aria-describedby={errors.renovation_year ? 'e-renovation_year' : undefined}
									/>
									{@render fieldError('renovation_year')}
								</label>
							</div>
							<div class="row">
								<label>
									{@render fieldName('available_from', m.listing_field_available_from())}
									<input
										type="date"
										name="available_from"
										defaultValue={value('available_from')}
										id="f-available_from"
										aria-invalid={errors.available_from ? 'true' : undefined}
										aria-describedby={errors.available_from ? 'e-available_from' : undefined}
									/>
									{@render fieldError('available_from')}
								</label>
								<label>
									{m.new_listing_available_to()}
									<input
										type="date"
										name="available_to"
										defaultValue={value('available_to')}
										id="f-available_to"
										aria-invalid={shownErrors.available_to ? 'true' : undefined}
										aria-describedby={shownErrors.available_to ? 'e-available_to' : undefined}
									/>
									{@render fieldError('available_to')}
								</label>
								<label>
									{m.listing_field_closes_at()}
									<input
										type="date"
										name="closes_at"
										defaultValue={value('closes_at')}
										id="f-closes_at"
										aria-invalid={errors.closes_at ? 'true' : undefined}
										aria-describedby={errors.closes_at ? 'e-closes_at' : undefined}
									/>
									{@render fieldError('closes_at')}
								</label>
							</div>
							<label>
								{m.listing_description_title()}
								<textarea
									name="description"
									rows="8"
									maxlength="20000"
									defaultValue={value('description')}
									id="f-description"
									aria-invalid={errors.description ? 'true' : undefined}
									aria-describedby={errors.description ? 'e-description' : undefined}></textarea>
								{@render fieldError('description')}
							</label>
						</fieldset>
					</details>
				</details>

				<input type="hidden" name="token" value={restored?.token ?? data.token} />
				{#if duplicate}<input type="hidden" name="confirm_duplicate" value={duplicate.url} />{/if}
				<!-- Folded away, the summary has the only save button; unfolded, this one
		     stays within reach, however far down the field is. -->
				<div class="entry-save" class:pinned={found && entryOpen} hidden={found && !entryOpen}>
					{@render troubleAt('form')}
					<button type="submit" bind:this={saveButton} aria-disabled={busy === 'save' || undefined}>
						{@render saveLabel()}
					</button>
				</div>
			</form>
		{/key}
	</div>
</div>

<!-- Full screen, so two fingers can enlarge small handwriting. -->
{#if photoUrl}
	<PhotoViewer
		bind:this={photoViewer}
		images={[photoUrl]}
		title={m.new_listing_photo_title()}
		small={() => noteButton?.querySelector('img')}
	/>
{/if}

<style>
	/* A full-height target for a thumb, without moving the page down. */
	.back {
		margin-block: -0.5rem 0;
	}

	.back a {
		display: inline-flex;
		align-items: center;
		min-height: 2.75rem;
	}

	summary {
		min-height: 2.75rem;
	}

	/* Fields shrink with the screen when the text is enlarged. */
	fieldset {
		grid-template-columns: minmax(0, 1fr);
		min-width: 0;
	}

	fieldset label {
		grid-template-columns: minmax(0, 1fr);
	}

	/* Jumped to from a list of fields: the label clears the pinned header. */
	fieldset :is(input, select, textarea) {
		scroll-margin-top: calc(var(--app-tabs-height) + 3.5rem);
		/* And the save bar below. */
		scroll-margin-bottom: 6rem;
	}

	.box-changed:empty {
		display: none;
	}

	.draft-slip {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0.4rem 1rem;
		margin-bottom: 1rem;
	}

	.draft-slip p {
		margin: 0;
	}

	/* The long form folds behind its summary once something was read. */
	.entry:not(.foldable) > summary {
		display: none;
	}

	.entry fieldset {
		margin-block: 0 1rem;
	}

	.entry.foldable:not([open]) {
		margin-bottom: 0;
	}

	.trouble,
	.read-summary .trouble {
		margin-block: 0.75rem;
	}

	.to-fix {
		margin-bottom: 1rem;
	}

	.to-fix p {
		margin: 0;
	}

	.to-fix .missing-fields {
		margin: 0;
	}

	.entry-save .trouble {
		margin-top: 0;
	}

	.entry-save.pinned {
		position: sticky;
		/* On a phone it rests on the tabs. */
		bottom: var(--tab-bar-height);
		z-index: 1;
		padding-block: 0.6rem calc(0.6rem + var(--bottom-inset));
		background: var(--color-bg);
		border-top: 1px solid var(--color-border);
	}

	.note-photo {
		display: block;
		max-width: 100%;
		min-height: 2.75rem;
		margin-bottom: 0.75rem;
		padding: 0;
		overflow: hidden;
		background: none;
		border: 1px solid var(--color-border);
		cursor: zoom-in;
	}

	.note-photo img {
		display: block;
		max-width: 100%;
		max-height: 7rem;
	}

	.photo-form {
		margin-bottom: 1rem;
	}

	.photo-buttons {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
	}

	.photo-form p,
	.standing-here .small {
		margin-block: 0.4rem 0;
	}

	/* The ways in: the first one the whole width, under the thumb, the rest share a row. */
	.ways > * {
		flex: 1 1 auto;
	}

	.ways > :first-child:nth-last-child(n + 3) {
		flex-basis: 100%;
	}

	.read-buttons:not(:has(button)) {
		display: none;
	}

	.photo-lines {
		display: grid;
	}

	.photo-lines:not(:has(> :not(:empty))) {
		display: none;
	}

	.photo-lines > * {
		grid-area: 1 / 1;
	}

	.photo-lines .away {
		visibility: hidden;
	}

	.photo-status:empty {
		display: none;
	}

	.standing-here {
		margin-bottom: 0.75rem;
	}

	.read-summary button[form] {
		scroll-margin-bottom: 0.75rem;
	}

	/* A computer has no camera to point at a note: only the pictures there. */
	@media (hover: hover) and (pointer: fine) {
		.photo-buttons .camera {
			display: none;
		}

		.ways > *,
		.ways > :first-child:nth-last-child(n + 3) {
			flex: 0 1 auto;
		}
	}

	.read-status {
		margin-block: 0;
	}

	/* What was read, on its own piece of the card above the full form. */
	.read-summary {
		margin-block: 1rem;
		padding-top: 0.75rem;
		border-top: 1px solid var(--color-keyline);
	}

	.read-summary h3,
	.read-summary p {
		margin-block: 0 0.4rem;
	}

	.read-summary .fact-boxes {
		margin-bottom: 0.6rem;
	}

	.summary-contact {
		overflow-wrap: anywhere;
	}

	.summary-place {
		font-weight: 700;
		overflow-wrap: anywhere;
	}

	.read-summary .missing-title {
		margin-bottom: 0;
	}

	.missing-fields {
		display: flex;
		flex-wrap: wrap;
		gap: 0 1.1rem;
		margin: 0 0 0.4rem;
		padding: 0;
		list-style: none;
	}

	.missing-fields a {
		display: inline-flex;
		align-items: center;
		min-width: 2.75rem;
		min-height: 2.75rem;
	}

	/* The mark comes and goes while typing, without moving the field. */
	.missing-mark {
		margin-block: -0.2rem;
		font-size: 0.75rem;
		line-height: 1.2;
	}

	button[aria-disabled='true'] {
		border-style: dashed;
		cursor: default;
	}

	.shortcut-address {
		display: block;
		margin: 0.4rem 0;
		overflow-wrap: anywhere;
		user-select: all;
	}

	.bookmarklet.hidden {
		display: none;
	}

	/* On a computer what was read stays beside the fields it filled in. */
	@media (min-width: 64rem) {
		.workbench {
			display: grid;
			grid-template-columns: minmax(0, 27rem) minmax(0, 1fr);
			gap: 1.5rem;
			align-items: start;
			max-width: none;
		}

		.source {
			position: sticky;
			top: calc(var(--app-tabs-height) + 0.75rem);
			max-height: calc(100dvh - var(--app-tabs-height) - 1.5rem);
			box-sizing: border-box;
			margin-top: 0;
			overflow-y: auto;
		}

		.entry-save.pinned {
			position: static;
			padding: 0;
			border: 0;
		}
	}

	@media (pointer: coarse) and (hover: none) {
		.bookmarklet {
			display: none;
		}
	}
</style>
