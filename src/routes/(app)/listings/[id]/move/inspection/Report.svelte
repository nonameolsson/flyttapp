<script lang="ts">
	// The report to send to the landlord (issue #224, spec 7.19): the PDF in the
	// language picked, and a short text for the email. The members send both
	// themselves.
	import { resolve } from '$app/paths';
	import { reportEmail, reportMailto } from '#lib/inspection-report.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { Language } from '#lib/supabase/database.types.ts';

	let {
		listingId,
		home,
		inspectedOn,
		tenants,
		unsaved,
		ondownload
	}: {
		listingId: string;
		home: string;
		inspectedOn: string;
		tenants: string[];
		/** How much is not on the server yet, and so not in the report. */
		unsaved: number;
		ondownload: () => void;
	} = $props();

	// Swedish to begin with: the landlord is in Sweden.
	let language = $state<Language>('sv');
	/** The member's own words, per language, once they change them. */
	let written = $state<Partial<Record<Language, string>>>({});
	let email = $derived(reportEmail({ home, inspectedOn, tenants, locale: language }));
	let text = $derived(written[language] ?? email.body);

	let offline = $state(false);
	let copied = $state<'copied' | 'failed' | null>(null);

	function download(event: MouseEvent) {
		offline = !navigator.onLine;
		// Without a connection the link would only give a failed download.
		if (offline) return event.preventDefault();
		ondownload();
	}

	async function copy() {
		try {
			await navigator.clipboard.writeText(text);
			copied = 'copied';
		} catch {
			copied = 'failed';
		}
	}
</script>

<svelte:window ononline={() => (offline = false)} />

<section aria-labelledby="inspection-report">
	<h2 id="inspection-report">{m.inspection_report()}</h2>
	<div class="sheet">
		<p class="small muted">{m.inspection_report_intro()}</p>
		<fieldset>
			<legend>{m.inspection_report_language()}</legend>
			<label>
				<input type="radio" bind:group={language} value="sv" onchange={() => (copied = null)} />
				<span lang="sv">{m.language_sv()}</span>
			</label>
			<label>
				<input type="radio" bind:group={language} value="en" onchange={() => (copied = null)} />
				<span lang="en">{m.language_en()}</span>
			</label>
		</fieldset>
		{#if unsaved > 0}<p class="small">{m.inspection_report_unsent()}</p>{/if}
		<a
			class="button"
			href="{resolve('/(app)/listings/[id]/move/inspection/report.pdf', {
				id: listingId
			})}?lang={language}"
			download
			onclick={download}
		>
			{m.inspection_report_download()}
		</a>
		{#if offline}<p class="error small" role="alert">{m.inspection_report_offline()}</p>{/if}

		<details>
			<summary>{m.inspection_report_email()}</summary>
			<div class="email">
				<p class="small muted" id="report-email-hint">{m.inspection_report_email_hint()}</p>
				<textarea
					rows="9"
					lang={language}
					aria-label={m.inspection_report_email()}
					aria-describedby="report-email-hint"
					value={text}
					oninput={(event) => {
						written[language] = event.currentTarget.value;
						copied = null;
					}}></textarea>
				<div class="actions">
					<button type="button" class="secondary" onclick={copy}>
						{m.inspection_report_copy()}
					</button>
					<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- a letter -->
					<a class="button secondary" href={reportMailto({ subject: email.subject, body: text })}>
						{m.inspection_report_open_email()}
					</a>
				</div>
				<p class="small" class:error={copied === 'failed'} role="status">
					{copied === 'copied'
						? m.inspection_report_copied()
						: copied === 'failed'
							? m.message_copy_failed()
							: ''}
				</p>
			</div>
		</details>
	</div>
</section>

<style>
	h2 {
		margin: 0 0 0.4rem;
	}

	.sheet {
		display: grid;
		gap: 0.75rem;
		padding: 0.75rem;
		background: var(--color-surface);
		border: 1px solid var(--color-keyline);
		border-radius: var(--radius);
	}

	p {
		margin: 0;
	}

	fieldset {
		display: flex;
		flex-wrap: wrap;
		gap: 0 1.5rem;
		margin: 0;
		padding: 0;
		border: 0;
	}

	legend {
		padding: 0;
		margin-bottom: 0.25rem;
	}

	fieldset label {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		min-height: 2.75rem;
	}

	.sheet > a {
		justify-self: start;
	}

	summary {
		min-height: 2.75rem;
		display: flex;
		align-items: center;
		cursor: pointer;
	}

	.email {
		display: grid;
		gap: 0.5rem;
	}

	textarea {
		width: 100%;
		max-width: 40rem;
		field-sizing: content;
	}

	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
	}
</style>
