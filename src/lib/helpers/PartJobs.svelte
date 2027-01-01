<script lang="ts">
	// What has to be done in a part of the move, and who does it (spec 7.19).
	import { tick } from 'svelte';
	import { enhance } from '$app/forms';
	import { beforeNavigate } from '$app/navigation';
	import {
		INVITE_LIMITS,
		jobIdeas,
		jobStands,
		looksLikeAddress,
		looksLikeCode,
		nameKey,
		partName,
		type InviteJob
	} from '#lib/invite.ts';
	import { confirmed, kept, refocus } from '#lib/optimistic/optimistic.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import type { InviteForm } from '#lib/server/invite-actions.ts';
	import type { MovePartFields } from '#lib/supabase/database.types.ts';

	let {
		part,
		jobs,
		coming,
		unsure,
		over,
		dirty = $bindable(false),
		form,
		onsaid
	}: {
		part: MovePartFields & { id: string };
		jobs: readonly InviteJob[];
		/** Who comes to the part, and who may not any more: its day or time has changed. */
		coming: readonly { id: string; name: string }[];
		unsure: readonly { id: string; name: string }[];
		/** The part has been. */
		over: boolean;
		/** What is typed here is not saved: asked about before the part is opened. */
		dirty?: boolean;
		form: InviteForm | null;
		onsaid: (text: string) => void;
	} = $props();

	const locale = $derived(getLocale());
	const list = $derived(new Intl.ListFormat(locale === 'sv' ? 'sv-SE' : 'en-GB'));
	const name = $derived(partName(part, locale));
	const ideas = $derived(jobIdeas(part.kind, jobs, locale));
	const people = $derived([...coming, ...unsure]);
	const doing = (job: InviteJob, of: readonly { id: string; name: string }[]) =>
		of.filter(({ id }) => job.helpers.includes(id)).map((one) => one.name);

	/** The job being changed, or 'new'. */
	let changing = $state<string | null>(null);
	let draft = $state({ name: '', note: '', needed: 1, who: [] as string[] });
	/** What the form started from: only what was changed on it is saved. */
	let was = $state.raw({ name: '', note: '', needed: 1, who: [] as string[] });
	const typed = $derived(
		changing !== null &&
			JSON.stringify({ ...draft, who: [...draft.who].sort() }) !==
				JSON.stringify({ ...was, who: [...was.who].sort() })
	);
	$effect(() => {
		dirty = typed;
		return () => (dirty = false);
	});
	let sending = $state(false);
	/** What was wrong is being corrected, or the form has been opened anew. */
	let fixed = $state(true);
	const key = $derived(changing === 'new' ? `new-job-${part.id}` : changing);
	const mine = $derived(form?.about === key && !fixed ? form : null);
	const problem = $derived(mine?.jobProblem ?? null);
	/** Two with the same name are for the same work, as a rule. */
	const twice = $derived(
		jobs.find(({ id, name }) => id !== changing && nameKey(name) === nameKey(draft.name))
	);
	const warning = $derived(
		[draft.name, draft.note].some(looksLikeCode)
			? m.invite_code_warning()
			: [draft.name, draft.note].some(looksLikeAddress)
				? m.invite_job_address_warning()
				: twice
					? m.invite_job_twice({ job: twice.name })
					: ''
	);
	beforeNavigate((navigation) => {
		if (!typed) return;
		// Closing the tab or a full page load: the browser asks on its own.
		if (navigation.willUnload || !confirm(m.settings_leave_confirm())) navigation.cancel();
	});
	const focus = (id: string) => document.getElementById(id)?.focus();

	function begin(job?: InviteJob) {
		was = {
			name: job?.name ?? '',
			note: job?.note ?? '',
			needed: job?.needed ?? 1,
			who: [...(job?.helpers ?? [])]
		};
		draft = { ...was, who: [...was.who] };
		fixed = true;
	}
	async function open(job?: InviteJob) {
		if (typed && !confirm(m.invite_job_close_confirm())) return;
		begin(job);
		changing = job?.id ?? 'new';
		await tick();
		focus(`job-name-${part.id}`);
	}
	async function close(id = changing) {
		// "Done" is not "Cancel": what stands in the field has not been added.
		if (id === 'new' && typed && !confirm(m.invite_job_close_confirm())) return;
		changing = null;
		await tick();
		focus(id === 'new' || !id ? `job-add-${part.id}` : `job-${id}`);
	}
	/** The field that was wrong, or the first one. */
	const refocusForm = () =>
		focus(
			problem === 'note' || problem === 'needed'
				? `job-${problem}-${part.id}`
				: `job-name-${part.id}`
		);
	/** More than one is usually written at a time, so the field is there for the next. */
	const added = (job: string, toField: boolean) =>
		kept({
			reset: false,
			navigate: false,
			settled: () => (sending = false),
			after: (type) => {
				if (type === 'success') {
					onsaid(m.invite_job_added({ job }));
					if (toField) begin();
				}
				void tick().then(() => {
					const next = document.querySelector<HTMLElement>(`#job-ideas-${part.id} button`);
					if (toField || !next) refocusForm();
					else next.focus();
				});
			}
		});
	const changed = (job: string) =>
		kept({
			reset: false,
			navigate: false,
			settled: () => (sending = false),
			after: (type) => {
				if (type === 'success') {
					onsaid(m.invite_job_saved({ job }));
					void close();
				} else void tick().then(refocusForm);
			}
		});
</script>

{#snippet fields()}
	<div class="field">
		<label for="job-name-{part.id}">{m.invite_job_name()}</label>
		<input
			id="job-name-{part.id}"
			name="name"
			maxlength={INVITE_LIMITS.jobName}
			autocomplete="off"
			bind:value={draft.name}
			oninput={() => (fixed = true)}
			aria-invalid={problem === 'name' ? true : undefined}
			aria-describedby={problem === 'name' ? `job-error-${part.id}` : undefined}
		/>
		{#if problem === 'name'}
			<p class="field-error" id="job-error-{part.id}">{m.invite_job_error_name()}</p>
		{/if}
	</div>
	<div class="field short">
		<label for="job-needed-{part.id}">{m.invite_job_needed()}</label>
		<input
			id="job-needed-{part.id}"
			name="needed"
			type="number"
			inputmode="numeric"
			min="1"
			max={INVITE_LIMITS.needed}
			bind:value={draft.needed}
			oninput={() => (fixed = true)}
			aria-invalid={problem === 'needed' ? true : undefined}
			aria-describedby={problem === 'needed' ? `job-needed-error-${part.id}` : undefined}
		/>
		{#if problem === 'needed'}
			<p class="field-error" id="job-needed-error-{part.id}">{m.invite_job_error_needed()}</p>
		{/if}
	</div>
	<div class="field">
		<label for="job-note-{part.id}">{m.invite_job_note()}</label>
		<input
			id="job-note-{part.id}"
			name="note"
			maxlength={INVITE_LIMITS.note}
			autocomplete="off"
			bind:value={draft.note}
			oninput={() => (fixed = true)}
			aria-invalid={problem === 'note' ? true : undefined}
			aria-describedby="job-note-hint-{part.id}{problem === 'note'
				? ` job-note-error-${part.id}`
				: ''}"
		/>
		<p class="muted small" id="job-note-hint-{part.id}">{m.invite_job_note_hint()}</p>
		{#if problem === 'note'}
			<p class="field-error" id="job-note-error-{part.id}">{m.invite_error_note()}</p>
		{/if}
	</div>
	<div class="said" role="status">
		{#if warning}<p class="small warning">{warning}</p>{/if}
	</div>
	{#if problem === 'many' || problem === 'left' || mine?.inviteFailed}
		<p class="error" role="alert">
			{problem === 'many'
				? m.invite_job_error_many()
				: problem === 'left'
					? m.invite_job_error_left()
					: m.error_generic()}
		</p>
	{/if}
{/snippet}

{#if jobs.length > 0 || !over}
	<div class="jobs">
		{#if jobs.length > 0 || changing === 'new'}
			<h4 id="jobs-{part.id}">{m.invite_jobs_title()}</h4>
		{/if}
		{#if jobs.length > 0}
			<ul aria-labelledby="jobs-{part.id}">
				{#each jobs as job (job.id)}
					{@const who = doing(job, coming)}
					<li>
						{#if changing === job.id}
							<form
								class="job-form"
								method="POST"
								action="?/job"
								novalidate
								aria-label={job.name}
								use:enhance={(input) => {
									sending = true;
									fixed = false;
									return changed(draft.name.trim())(input);
								}}
							>
								<input type="hidden" name="id" value={job.id} />
								<input type="hidden" name="part" value={part.id} />
								{#each was.who as id (id)}<input type="hidden" name="had" value={id} />{/each}
								{@render fields()}
								{#if people.length > 0}
									<fieldset>
										<legend>{m.invite_job_who()}</legend>
										<div class="choices">
											{#each people as one (one.id)}
												<label>
													<input type="checkbox" name="who" value={one.id} bind:group={draft.who} />
													{one.name}
												</label>
											{/each}
										</div>
										<p class="muted small">{m.invite_job_who_hint()}</p>
									</fieldset>
								{:else if !over}
									<p class="muted small">{m.invite_job_who_none()}</p>
								{/if}
								<div class="ways">
									<button type="submit" disabled={sending} aria-busy={sending}>
										{m.invite_job_save()}
									</button>
									<button type="button" class="secondary" onclick={() => close()}>
										{m.nav_cancel()}
									</button>
								</div>
							</form>
							<form
								method="POST"
								action="?/removeJob"
								use:enhance={(input) => {
									const names = doing(job, people);
									const remove = kept({
										navigate: false,
										after: (type) => {
											if (type !== 'success') return;
											changing = null;
											onsaid(m.invite_job_removed({ job: job.name }));
											// The list above it is shorter now, so it may have left the screen.
											void refocus(() => document.getElementById(`job-add-${part.id}`)).then(() =>
												document.activeElement?.scrollIntoView({ block: 'nearest' })
											);
										}
									});
									return names.length > 0 && !over
										? confirmed(
												() =>
													m.invite_job_remove_confirm({ job: job.name, names: list.format(names) }),
												remove
											)(input)
										: remove(input);
								}}
							>
								<input type="hidden" name="id" value={job.id} />
								<button type="submit" class="link">{m.invite_part_remove()}</button>
							</form>
						{:else}
							<div class="job">
								<p>
									<span class="name">{job.name}</span>{#if who.length > 0}: {list.format(
											who
										)}{/if}{#if who.length < job.needed && !over}<br /><span class="left">
											{jobStands({ taken: who.length, needed: job.needed }, locale)}
										</span>{/if}
									{#if job.note}<br /><span class="muted small">{job.note}</span>{/if}
								</p>
								<button
									type="button"
									class="link"
									id="job-{job.id}"
									aria-label="{m.invite_part_change()}: {job.name}"
									onclick={() => open(job)}
								>
									{m.invite_part_change()}
								</button>
							</div>
						{/if}
					</li>
				{/each}
			</ul>
		{/if}
		{#if changing === 'new'}
			{#if ideas.length > 0}
				<div class="ideas" id="job-ideas-{part.id}" role="group" aria-label={m.invite_job_ideas()}>
					{#each ideas as idea (idea.name)}
						<form
							method="POST"
							action="?/job"
							use:enhance={(input) => {
								sending = true;
								fixed = false;
								return added(idea.name, false)(input);
							}}
						>
							<input type="hidden" name="part" value={part.id} />
							<input type="hidden" name="name" value={idea.name} />
							<input type="hidden" name="needed" value={idea.needed} />
							<button type="submit" class="chip" disabled={sending}>+ {idea.name}</button>
						</form>
					{/each}
				</div>
			{/if}
			<form
				class="job-form"
				method="POST"
				action="?/job"
				novalidate
				aria-label="{m.invite_job_add_this()}: {name}"
				use:enhance={(input) => {
					sending = true;
					fixed = false;
					return added(draft.name.trim(), true)(input);
				}}
			>
				<input type="hidden" name="part" value={part.id} />
				{@render fields()}
				<div class="ways">
					<button type="submit" disabled={sending} aria-busy={sending}>
						{m.invite_job_add_this()}
					</button>
					<button type="button" class="secondary" onclick={() => close()}>
						{m.invite_job_done()}
					</button>
				</div>
			</form>
		{:else if !over}
			<button
				type="button"
				class="link"
				id="job-add-{part.id}"
				aria-label="{jobs.length > 0 ? m.invite_job_add() : m.invite_job_add_first()}: {name}"
				onclick={() => open()}
			>
				{jobs.length > 0 ? m.invite_job_add() : m.invite_job_add_first()}
			</button>
		{/if}
	</div>
{/if}

<style>
	.jobs,
	.job-form {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		justify-items: start;
		width: 100%;
	}

	.jobs {
		margin-top: 0.5rem;
	}

	ul + .link {
		margin-top: 0.5rem;
	}

	.job-form {
		gap: 0.75rem;
		padding-block: 0.5rem;
	}

	h4,
	p {
		margin: 0;
	}

	h4 {
		font-size: 1rem;
	}

	ul {
		width: 100%;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	li {
		margin: 0;
	}

	.job {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 0 1rem;
		flex-wrap: wrap;
		padding-block: 0.25rem;
	}

	.job p {
		flex: 1 1 9rem;
		min-width: 0;
	}

	.left {
		font-weight: 700;
	}

	.job .link {
		flex: none;
		margin-block: -0.6rem;
	}

	.field {
		width: 100%;
	}

	.short input {
		width: 6rem;
	}

	.warning {
		font-weight: 700;
	}

	.said {
		width: 100%;
	}

	/* Always there, so that it is read out, and without room of its own. */
	.said:not(:has(p)) {
		margin-top: -0.75rem;
	}

	.ideas,
	.ways,
	.choices {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
	}

	.ideas {
		padding-top: 0.5rem;
	}

	.jobs form {
		margin: 0;
	}

	.choices {
		gap: 0 1.25rem;
	}

	.choices label {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		min-height: 2.75rem;
		font-weight: 400;
	}

	.choices input {
		width: 1.35rem;
		height: 1.35rem;
		margin: 0;
	}

	fieldset {
		min-width: 0;
		margin: 0;
		padding: 0;
		border: none;
	}

	legend {
		padding: 0;
		font-weight: 700;
	}

	button,
	.field input {
		min-height: 2.75rem;
	}
</style>
