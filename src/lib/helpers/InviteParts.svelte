<script lang="ts">
	// The parts of the move that friends help with, and who comes to each (spec 7.19).
	import { tick, type Snippet } from 'svelte';
	import { enhance } from '$app/forms';
	import { beforeNavigate } from '$app/navigation';
	import PartJobs from '#lib/helpers/PartJobs.svelte';
	import PartForm from '#lib/helpers/PartForm.svelte';
	import WeatherSource from '#lib/helpers/WeatherSource.svelte';
	import { weatherOf } from '#lib/forecast.ts';
	import WeatherLine from '#lib/helpers/WeatherLine.svelte';
	import {
		byTime,
		handsSay,
		INVITE_LIMITS,
		looksLeftBehind,
		notThen,
		PART_KINDS,
		partName,
		partStands,
		partStay,
		partWhen,
		partWhere,
		staySays,
		type InviteJob,
		type InvitePart,
		type InvitePerson
	} from '#lib/invite.ts';
	import { confirmed, kept, refocus } from '#lib/optimistic/optimistic.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { formatQueueDate } from '#lib/queues.ts';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import type { InviteForm } from '#lib/server/invite-actions.ts';
	import type {
		MovePartFields,
		MovePartKind,
		MovePartPlace
	} from '#lib/supabase/database.types.ts';

	type Part = MovePartFields &
		MovePartPlace &
		Pick<InvitePart, 'from' | 'to'> &
		Required<Pick<InvitePart, 'forecast'>> & { id: string };

	let {
		parts,
		jobs,
		people,
		moveOn,
		today,
		town,
		street,
		addressRule,
		form,
		onsaid,
		oncancelled,
		children
	}: {
		parts: readonly Part[];
		jobs: readonly InviteJob[];
		people: readonly InvitePerson[];
		moveOn: string;
		today: string;
		/** Where the new home is. */
		town: string | null;
		street: string | null;
		/** When friends see an address. */
		addressRule: (part: { id?: string; kind: MovePartKind; day: string }) => string;
		form: InviteForm | null;
		/** What was done, said aloud by the page. */
		onsaid: (text: string) => void;
		/** Taken away though friends had said yes: they have to be told. True when the page can help. */
		oncancelled: (part: Part) => boolean;
		/** What else friends are to know, below the parts. */
		children?: Snippet;
	} = $props();

	const locale = $derived(getLocale());
	const sorted = $derived([...parts].sort(byTime));
	const going = (id: string) => people.filter((one) => one.parts.includes(id));
	const list = $derived(new Intl.ListFormat(locale === 'sv' ? 'sv-SE' : 'en-GB'));

	/** "Robin (till 12:00)" */
	function named(part: (typeof parts)[number], one: InvitePerson) {
		const said = one.stays[part.id];
		const stay = notThen(part, said) ? said : partStay(part, said);
		return stay ? `${one.name} (${staySays(stay, locale)})` : one.name;
	}

	/** The part being changed, or the kind of a new one. One at a time. */
	let changing = $state<string | null>(null);
	let adding = $state<MovePartKind | null>(null);
	/** Something in the open form is not saved: asked about before it goes. */
	let dirty = $state(false);
	/** The same for the jobs in a part, which its form takes the place of. */
	const jobTyped = $state<Record<string, boolean>>({});
	const stay = () => dirty && !confirm(m.settings_leave_confirm());
	beforeNavigate((navigation) => {
		if (!dirty || navigation.willUnload) {
			// Closing the tab or a full page load: the browser asks on its own.
			if (dirty) navigation.cancel();
			return;
		}
		if (stay()) navigation.cancel();
	});
	/** The kinds to choose from, once there is something on the list. */
	let choosing = $state(false);
	/** The home they leave is the same one that is cleaned, so it is only written once. */
	const place = $derived.by(() => {
		if (adding === 'in') return { town, floor: null, lift: null, street, parking: null };
		const old = adding === 'out' ? 'clean' : adding === 'clean' ? 'out' : null;
		return parts.find(({ kind }) => kind === old) ?? null;
	});
	/** Each usually happens once; something else can always be added. */
	const offered = $derived(
		PART_KINDS.filter((kind) => kind === 'other' || !parts.some((part) => part.kind === kind))
	);

	async function show(change: () => void, id: string) {
		change();
		await tick();
		document.getElementById(id)?.focus();
	}
	const start = (kind: MovePartKind) =>
		show(
			() => {
				adding = kind;
				choosing = false;
				changing = null;
			},
			kind === 'other' ? 'part-new-name' : 'part-new-day'
		);
	const edit = (id: string) => {
		if (stay() || (jobTyped[id] && !confirm(m.invite_job_close_confirm()))) return;
		void show(() => {
			changing = id;
			adding = null;
			choosing = false;
		}, `part-${id}-day`);
	};
	const stop = (id: string) =>
		show(() => {
			changing = null;
			adding = null;
		}, id);
	function saved(name: string, id: string) {
		onsaid(m.invite_part_saved({ part: name }));
		void stop(id);
	}
</script>

<section class="card" aria-labelledby="parts-title">
	<h2 id="parts-title" tabindex="-1">{m.invite_parts_title()}</h2>
	{#if sorted.length > 0}
		<ul class="list">
			{#each sorted as part (part.id)}
				{@const name = partName(part, locale)}
				{@const said = going(part.id)}
				{@const all = said.filter((one) => !one.unconfirmed.includes(part.id))}
				{@const unsure = said.filter((one) => one.unconfirmed.includes(part.id))}
				{@const coming = all.filter((one) => !notThen(part, one.stays[part.id]))}
				{@const off = all.filter((one) => !coming.includes(one))}
				{@const stays = coming.flatMap((one) => partStay(part, one.stays[part.id]) ?? [])}
				{@const hands = handsSay({ ...part, coming: coming.length }, stays, locale)}
				<li class:over={part.day < today}>
					{#if changing === part.id}
						<h3>{name}</h3>
						<PartForm
							{part}
							kind={part.kind}
							day={part.day}
							{addressRule}
							answered={said.map((one) => one.name)}
							bind:dirty
							{form}
							onsaved={(to: string) => saved(to, `change-${part.id}`)}
							oncancel={() => stop(`change-${part.id}`)}
						/>
						<form
							method="POST"
							action="?/removePart"
							use:enhance={(input) => {
								const gone = part;
								const asked = said.length > 0 && part.day >= today;
								const remove = kept({
									navigate: false,
									after: (type) => {
										if (type !== 'success') return;
										changing = null;
										onsaid(m.invite_part_removed({ part: name }));
										if (!asked || !oncancelled(gone))
											void refocus(() => document.getElementById('parts-title'));
									}
								});
								return said.length > 0
									? confirmed(
											() => m.invite_part_remove_confirm({ part: name, count: said.length }),
											remove
										)(input)
									: remove(input);
							}}
						>
							<input type="hidden" name="id" value={part.id} />
							<button type="submit" class="link">{m.invite_part_remove()}</button>
						</form>
					{:else}
						<div class="head">
							<h3>{name}</h3>
							<button
								type="button"
								class="link"
								id="change-{part.id}"
								aria-label="{m.invite_part_change()}: {name}"
								onclick={() => edit(part.id)}
							>
								{m.invite_part_change()}
							</button>
						</div>
						<p>{partWhen(part, today, locale)}</p>
						{#if part.day >= today && looksLeftBehind(part, moveOn)}
							<p>
								<strong>
									{m.invite_part_left_behind({ date: formatQueueDate(moveOn, locale) })}
								</strong>
							</p>
						{/if}
						{#if partWhere(part, locale)}<p>{partWhere(part, locale)}</p>{/if}
						{#if part.street || part.parking}
							<p>{[part.street, part.parking].filter(Boolean).join(' · ')}</p>
						{/if}
						{#if weatherOf(part)}<p class="small">
								<WeatherLine {part} {locale} beside={part.kind === 'trip' ? null : part.town} />
							</p>{/if}
						<p class="stands">
							<strong>
								{partStands(
									// The times below say how many are missing, and when.
									{
										...part,
										coming: coming.length,
										needed: hands.length > 0 ? null : part.needed,
										stays
									},
									locale
								)}
							</strong>
							{#if coming.length > 0}<br />{list.format(coming.map((one) => named(part, one)))}{/if}
						</p>
						{#if unsure.length > 0}
							<p>
								<strong>
									{m.invite_part_unconfirmed({ names: list.format(unsure.map((one) => one.name)) })}
								</strong>
							</p>
						{/if}
						{#if off.length > 0}
							<p>
								<strong>
									{m.invite_stay_off({ names: list.format(off.map((one) => named(part, one))) })}
								</strong>
							</p>
						{/if}
						{#if hands.length > 0}
							<ul class="hands" aria-label={m.invite_hands_title({ part: name })}>
								{#each hands as { text, missing } (text)}
									<li>
										{text}{#if missing}, <strong>{missing}</strong>{/if}
									</li>
								{/each}
							</ul>
						{/if}
						<PartJobs
							{part}
							jobs={jobs.filter(({ part_id }) => part_id === part.id)}
							{coming}
							unsure={[...off, ...unsure]}
							bind:dirty={() => jobTyped[part.id] ?? false, (typed) => (jobTyped[part.id] = typed)}
							over={part.day < today}
							{form}
							{onsaid}
						/>
					{/if}
				</li>
			{/each}
		</ul>
		<WeatherSource parts={sorted} {locale} />
	{/if}

	{#if adding}
		<h3>{partName({ kind: adding, name: null }, locale)}</h3>
		{#key adding}
			<PartForm
				kind={adding}
				day={adding === 'clean' || moveOn < today ? '' : moveOn}
				{place}
				{addressRule}
				bind:dirty
				{form}
				onsaved={(name: string) => saved(name, 'add-part')}
				oncancel={() => stop('add-part')}
			/>
		{/key}
	{:else if sorted.length === 0 || choosing}
		{#if sorted.length === 0}<p>{m.invite_parts_none()}</p>{/if}
		<div class="kinds" id="kinds" tabindex="-1" role="group" aria-label={m.invite_part_add()}>
			{#each offered as kind (kind)}
				<button type="button" class="secondary" onclick={() => start(kind)}>
					{partName({ kind, name: null }, locale)}
				</button>
			{/each}
		</div>
	{:else if sorted.length < INVITE_LIMITS.parts && changing === null}
		<button
			type="button"
			class="secondary"
			id="add-part"
			onclick={() => show(() => (choosing = true), 'kinds')}
		>
			{m.invite_part_add_more()}
		</button>
	{/if}
	{@render children?.()}
</section>

<style>
	section {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		justify-items: start;
		gap: 0.75rem;
		overflow-wrap: anywhere;
	}

	section > :global(*) {
		margin: 0;
	}

	section > :global(.part-form),
	.list {
		width: 100%;
	}

	.list {
		padding: 0;
		list-style: none;
	}

	.list > li {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 0.15rem;
		margin: 0;
		padding-block: 0.75rem;
		border-top: 1px solid var(--color-border);
	}

	.list > li:first-child {
		padding-top: 0;
		border-top: none;
	}

	.hands {
		margin: 0;
		padding: 0;
		list-style: none;
		font-variant-numeric: tabular-nums;
	}

	.over {
		color: var(--color-muted);
	}

	h3,
	li p,
	li form {
		margin: 0;
	}

	.head {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 1rem;
	}

	.link {
		min-height: 2.75rem;
	}

	.head .link {
		flex: none;
		margin-block: -0.6rem;
	}

	.kinds {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
	}

	.kinds button,
	#add-part {
		min-height: 2.75rem;
	}

	:is(h2, .kinds):focus {
		outline: none;
	}
</style>
