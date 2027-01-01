<script lang="ts">
	// The jobs in the parts a friend comes to, which they can take (spec 7.19).
	import { tick } from 'svelte';
	import { enhance, type SubmitFunction } from '$app/forms';
	import { jobStands, partName, type AnsweredPart } from '#lib/invite.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { Language, MoveJob } from '#lib/supabase/database.types.ts';

	type Problem = 'full' | 'gone' | 'closed' | 'busy' | 'failed' | 'lost';

	let {
		parts,
		locale,
		fixed = false,
		onsent,
		onrefused
	}: {
		parts: readonly AnsweredPart[];
		locale: Language;
		/** Only to see: the invite is closed. */
		fixed?: boolean;
		/** The page has the server's new answer. */
		onsent?: () => void;
		/** The plan is no longer what the page shows. */
		onrefused?: () => Promise<void>;
	} = $props();

	const options = $derived({ locale });
	const list = $derived(new Intl.ListFormat(locale === 'sv' ? 'sv-SE' : 'en-GB'));
	const some = $derived(parts.filter(({ jobs }) => jobs?.length));
	let sending = $state<string | null>(null);
	let said = $state('');
	let refused = $state<{ job: string; why: Problem } | null>(null);
	const messages: Record<Problem, (args: object, options: { locale: Language }) => string> = {
		full: m.invite_page_job_error_full,
		gone: m.invite_page_job_error_gone,
		closed: m.invite_page_job_error_closed,
		busy: m.invite_error_busy,
		failed: m.invite_page_job_error_failed,
		lost: m.invite_page_job_error_lost
	};

	/** Who does it, and how many more it takes. */
	function stands(job: MoveJob): string {
		const full = job.taken >= job.needed;
		const who = job.who.length > 0 ? list.format(job.who) : '';
		if (job.mine) {
			const mine = who
				? m.invite_page_job_mine_with({ names: who }, options)
				: m.invite_page_job_mine({}, options);
			return mine;
		}
		if (full)
			return who
				? m.invite_page_job_by({ names: who }, options)
				: m.invite_page_job_full({}, options);
		return [who, jobStands(job, locale)].filter(Boolean).join(', ');
	}

	/** By its id: a form keeps the job it was first drawn with. */
	const take =
		(id: string): SubmitFunction =>
		({ cancel }) => {
			const job = some.flatMap(({ jobs }) => jobs ?? []).find((one) => one.id === id);
			if (!job) return cancel();
			sending = job.id;
			refused = null;
			said = '';
			return async ({ result, update }) => {
				if (result.type === 'success') {
					await update({ reset: false });
					onsent?.();
					said = job.mine
						? m.invite_page_job_left_said({ job: job.name }, options)
						: m.invite_page_job_taken_said({ job: job.name }, options);
				} else {
					const why =
						result.type === 'failure' ? ((result.data?.jobProblem as Problem) ?? 'failed') : 'lost';
					refused = { job: job.id, why };
					if (why !== 'lost') await onrefused?.();
				}
				sending = null;
				await tick();
				(
					document.getElementById(`job-${job.id}`) ?? document.getElementById('jobs-title')
				)?.focus();
			};
		};
</script>

<!-- A job that could not be taken may have been the last one that showed. -->
{#if some.length > 0 || refused}
	<section class="jobs" aria-labelledby="jobs-title">
		<h2 id="jobs-title" tabindex="-1">{m.invite_jobs_title({}, options)}</h2>
		{#if !fixed && some.length > 0}<p>{m.invite_page_jobs_lead({}, options)}</p>{/if}
		<p class="visually-hidden" role="status">{said}</p>
		{#each some as part (part.id)}
			{#if parts.length > 1}<h3>{partName(part, locale)}</h3>{/if}
			<ul>
				{#each part.jobs ?? [] as job (job.id)}
					<li class:mine={job.mine}>
						<p>
							<span class="name">{job.name}</span><br />
							{#if job.note}{job.note}<br />{/if}
							<span class={job.mine ? 'yours' : 'muted'}>
								{#if job.mine}<span aria-hidden="true">✓&nbsp;</span>{/if}{stands(job)}
							</span>
							{#if job.mine && !fixed && job.taken < job.needed}
								<br /><span class="muted">{jobStands(job, locale)}</span>
							{/if}
						</p>
						{#if !fixed && (job.mine || job.taken < job.needed)}
							<form method="POST" action="?/job" use:enhance={take(job.id)}>
								<input type="hidden" name="job" value={job.id} />
								<button
									type="submit"
									class="secondary"
									id="job-{job.id}"
									name="take"
									value={job.mine ? 'no' : 'yes'}
									disabled={sending !== null}
									aria-label="{job.mine
										? m.invite_page_job_leave({}, options)
										: m.invite_page_job_take({}, options)}: {job.name}"
								>
									{job.mine
										? m.invite_page_job_leave({}, options)
										: m.invite_page_job_take({}, options)}
								</button>
							</form>
						{/if}
						{#if refused?.job === job.id}
							<p class="error" role="alert">{messages[refused.why]({}, options)}</p>
						{/if}
					</li>
				{/each}
			</ul>
		{/each}
		{#if refused && !some.some(({ jobs }) => jobs?.some(({ id }) => id === refused?.job))}
			<p class="error" role="alert">{messages[refused.why]({}, options)}</p>
		{/if}
	</section>
{/if}

<style>
	.jobs {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 0.5rem;
		width: 100%;
	}

	.jobs > *,
	p {
		margin: 0;
	}

	h2 {
		font-size: 1.15rem;
	}

	h3 {
		font-size: 1rem;
	}

	h2:focus {
		outline: none;
	}

	ul {
		padding: 0;
		list-style: none;
	}

	/* The part's name belongs to what is under it. */
	ul + h3 {
		margin-top: 0.75rem;
	}

	li {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem 1rem;
		margin: 0;
		padding-block: 0.75rem;
		border-top: 1px solid var(--color-border);
	}

	li p {
		flex: 1 1 9rem;
		min-width: 0;
	}

	li .error {
		flex-basis: 100%;
	}

	form {
		max-width: 100%;
		margin: 0;
	}

	.name {
		font-weight: 600;
	}

	.yours {
		font-weight: 700;
		color: var(--color-success, inherit);
	}

	button {
		min-height: 2.75rem;
		padding-inline: min(1rem, 4vw);
	}
</style>
