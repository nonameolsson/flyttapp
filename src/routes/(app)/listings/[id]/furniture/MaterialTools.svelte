<script lang="ts">
	import { onDestroy, onMount, tick, untrack } from 'svelte';
	import { enhance, type SubmitFunction } from '$app/forms';
	import { slipSize } from '#lib/autosave/slip-size.ts';
	import ListingPhoto from '#lib/listings/ListingPhoto.svelte';
	import PhotoViewer from '#lib/listings/PhotoViewer.svelte';
	import { kept } from '#lib/optimistic/optimistic.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import {
		COLOURS,
		FLOOR_KINDS,
		MAX_MATERIAL_PHOTOS,
		OFFERED,
		WALL_KINDS,
		type ColourName,
		type FloorKind,
		type WallKind
	} from '#lib/plan-materials.ts';
	import type { RoomLooks } from './room-looks.svelte.ts';

	/** What the home in 3D is made of, under the picture: where it comes from, and its correction. */
	let {
		looks,
		plan,
		photos,
		title: home,
		where,
		onvisit,
		onstart
	}: {
		looks: RoomLooks;
		plan: string;
		/** The ad's own, to compare the colours with. */
		photos: string[];
		/** The home's name, over a photo at full size. */
		title: string;
		/** The room the member stands in; null from above. */
		where: number | null;
		onvisit: (room: number) => void;
		/** The correction begins. */
		onstart: () => void;
	} = $props();

	const floorNames: Record<FloorKind, () => string> = {
		wood: m.fit_look_wood,
		tiles: m.fit_look_floor_tiles,
		plain: m.fit_look_plain
	};
	const wallNames: Record<WallKind, () => string> = {
		paint: m.fit_look_paint,
		tiles: m.fit_look_tiles
	};
	const colourNames: Record<ColourName, () => string> = {
		lightOak: m.fit_colour_lightOak,
		oak: m.fit_colour_oak,
		brown: m.fit_colour_brown,
		walnut: m.fit_colour_walnut,
		white: m.fit_colour_white,
		lightGrey: m.fit_colour_lightGrey,
		grey: m.fit_colour_grey,
		black: m.fit_colour_black,
		beige: m.fit_colour_beige,
		green: m.fit_colour_green,
		blue: m.fit_colour_blue
	};
	const listed = (rooms: (string | { name: string })[]) =>
		new Intl.ListFormat(getLocale() === 'sv' ? 'sv-SE' : 'en-GB').format(
			rooms.map((room) => (typeof room === 'string' ? room : room.name))
		);

	const { sources } = $derived(looks);
	const name = $derived.by(() => {
		if (sources.read.length === 0 && !looks.corrected) return m.fit_look_title_choose();
		return sources.kitchen === 'read' || sources.kitchen === 'corrected'
			? m.fit_look_title_kitchen()
			: m.fit_look_title();
	});
	const others = $derived(looks.choices.filter(({ i }) => i !== looks.room));
	let other = $state('');
	/** What a button did, for those who do not see the picture change. */
	let said = $state('');
	/** The last save did not go through. */
	let failed = $state(false);
	let saving = $state(false);

	/** In lines of text: the picture and the buttons stand still only where there is space between them. */
	let height = $state(0);
	const roomy = $derived(
		height / parseFloat(getComputedStyle(document.documentElement).fontSize) > 40
	);

	let opener = $state<HTMLButtonElement>();
	let title = $state<HTMLElement>();
	let status = $state<HTMLElement>();
	let roomField = $state<HTMLSelectElement>();

	/** The picture stands above the form on a phone, so the form begins right under it. */
	function begin() {
		void tick().then(() => {
			title?.focus({ preventScroll: true });
			title?.scrollIntoView({
				block: matchMedia('(max-width: 63.99rem)').matches ? 'start' : 'nearest'
			});
		});
	}
	function start() {
		said = other = '';
		failed = false;
		onstart();
		looks.correct(where);
		begin();
	}
	function stop() {
		looks.stop();
		void tick().then(() => {
			opener?.focus({ preventScroll: true });
			opener?.scrollIntoView({ block: 'nearest' });
		});
	}
	function cancel() {
		if (looks.unsaved && !confirm(m.fit_look_discard())) return;
		stop();
	}
	onMount(() => {
		looks.open();
		if (looks.draft && looks.resumed) begin();
		looks.resumed = false;
	});
	// To the drawing or a photo: what is not saved waits there, and the rest is let go of.
	onDestroy(() => {
		if (!looks.unsaved) looks.stop();
	});

	function choose(room: number) {
		looks.go(room);
		said = other = '';
		// Inside another room its colours would change out of sight.
		if (where !== null) onvisit(room);
	}
	// The form is about the room that the member goes into on the picture.
	$effect(() => {
		const to = where;
		if (to !== null) untrack(() => looks.draft && looks.go(to));
	});
	function swap() {
		const to = others.find(({ i }) => String(i) === other);
		if (!to) return;
		looks.swapWith(to.i);
		said = m.fit_look_swapped({ room: to.name });
		other = '';
		// The button is turned off until a room is chosen again.
		roomField?.focus();
	}
	function everywhere(surface: 'floor' | 'wall') {
		const rooms = listed([looks.choices.find(({ i }) => i === looks.room) ?? '', ...looks.alike]);
		looks.everywhere(surface);
		said =
			surface === 'floor' ? m.fit_look_floor_done({ rooms }) : m.fit_look_walls_done({ rooms });
	}
	function askAgain() {
		void looks.ask();
		// The button goes away while AI looks.
		status?.focus({ preventScroll: true });
	}
	function useReading() {
		looks.useReading();
		said = m.fit_look_reading_done();
		roomField?.focus({ preventScroll: true });
	}
	const save: SubmitFunction = async (input) => {
		// Already on its way.
		if (saving) return input.cancel();
		failed = false;
		if (!looks.unsaved) {
			input.cancel();
			stop();
			return;
		}
		saving = true;
		const { draft } = looks;
		const answered = await kept({
			reset: false,
			navigate: false,
			after: (type) => {
				if (type !== 'success') failed = true;
				// Something was changed meanwhile, and it is not in what was saved.
				else if (looks.draft !== draft && looks.unsaved) said = m.fit_look_saved_part();
				else stop();
			}
		})(input);
		return async (answer) => {
			await answered?.(answer);
			// Also when there was no answer.
			saving = false;
		};
	};

	const shown = $derived(photos.slice(0, MAX_MATERIAL_PHOTOS));
	let gone = $state<string[]>([]);
	let viewer = $state<{ open: (at: number) => void }>();
	let strip = $state<HTMLElement>();
	const inStrip = (index: number) =>
		strip?.querySelector<HTMLImageElement>(`[data-photo="${index}"] img`);
</script>

{#snippet colours(
	surface: string,
	id: string,
	offered: readonly ColourName[],
	value: string,
	pick: (colour: string) => void
)}
	{@const known = offered.find((one) => COLOURS[one] === value)}
	<div class="colours">
		<div role="radiogroup" aria-label={surface}>
			<p class="small">
				{known ? m.fit_look_now({ surface, colour: colourNames[known]() }) : surface}
			</p>
			<div class="swatches">
				{#each offered as one (one)}
					<label class="swatch" title={colourNames[one]()} style:--swatch={COLOURS[one]}>
						<input
							type="radio"
							name="look-{id}"
							checked={one === known}
							aria-label={colourNames[one]()}
							onchange={() => pick(COLOURS[one])}
						/>
					</label>
				{/each}
			</div>
		</div>
		<label class="own" class:picked={!known}>
			<span class="small">{m.fit_look_own()}</span>
			<input
				type="color"
				aria-label={m.fit_look_own_for({ surface })}
				{value}
				oninput={(event) => pick(event.currentTarget.value)}
			/>
		</label>
	</div>
{/snippet}

<svelte:window bind:innerHeight={height} />

<div class="materials">
	{#if looks.draft}
		<h3 tabindex="-1" bind:this={title}>{name}</h3>
		<form method="POST" action="?/materials" use:enhance={save}>
			<input type="hidden" name="plan" value={plan} />
			<input type="hidden" name="materials" value={looks.sent} />
			{#if looks.draft.fresh}<input type="hidden" name="fresh" value="1" />{/if}
			<label>
				{m.fit_look_room()}
				<select
					bind:this={roomField}
					value={String(looks.room)}
					onchange={(event) => choose(Number(event.currentTarget.value))}
				>
					{#each looks.choices as { i, name } (i)}
						<option value={String(i)}>{name}</option>
					{/each}
				</select>
			</label>
			{#if shown.length > gone.length}
				<div role="group" aria-label={m.fit_look_photos()}>
					<p class="small">{m.fit_look_photos()}</p>
					<div class="strip" bind:this={strip}>
						{#each shown as photo, i (photo)}
							{#if !gone.includes(photo)}
								<button
									type="button"
									data-photo={i}
									aria-label={m.listing_photo_open({ n: i + 1, total: shown.length })}
									onclick={() => viewer?.open(i)}
								>
									<ListingPhoto src={photo} onfailed={() => gone.push(photo)} />
								</button>
							{/if}
						{/each}
					</div>
				</div>
			{/if}
			<div class="surface">
				<label>
					{m.fit_look_floor()}
					<select
						value={looks.look.floor?.kind ?? ''}
						onchange={(event) =>
							looks.setFloor(FLOOR_KINDS.find((one) => one === event.currentTarget.value) ?? null)}
					>
						<option value="">{m.fit_look_unknown()}</option>
						{#each FLOOR_KINDS as kind (kind)}
							<option value={kind}>{floorNames[kind]()}</option>
						{/each}
					</select>
				</label>
				{#if looks.look.floor}
					{@const { kind, colour } = looks.look.floor}
					{@render colours(
						m.fit_look_floor_colour(),
						'floor',
						OFFERED.floor[kind],
						colour,
						(next) => looks.setFloor(kind, next)
					)}
					{#if looks.alike.length > 0}
						<button type="button" class="link tap" onclick={() => everywhere('floor')}>
							{looks.hasWet ? m.fit_look_floor_dry() : m.fit_look_floor_all()}
						</button>
					{/if}
				{/if}
			</div>
			<div class="surface">
				<label>
					{m.fit_look_walls()}
					<select
						value={looks.look.wall?.kind ?? ''}
						onchange={(event) =>
							looks.setWall(WALL_KINDS.find((one) => one === event.currentTarget.value) ?? null)}
					>
						<option value="">{m.fit_look_unknown()}</option>
						{#each WALL_KINDS as kind (kind)}
							<option value={kind}>{wallNames[kind]()}</option>
						{/each}
					</select>
				</label>
				{#if looks.look.wall}
					{@const { kind, colour } = looks.look.wall}
					{@render colours(m.fit_look_wall_colour(), 'wall', OFFERED.wall[kind], colour, (next) =>
						looks.setWall(kind, next)
					)}
					{#if looks.alike.length > 0}
						<button type="button" class="link tap" onclick={() => everywhere('wall')}>
							{looks.hasWet ? m.fit_look_walls_dry() : m.fit_look_walls_all()}
						</button>
					{/if}
				{/if}
			</div>
			{#if others.length > 0}
				<div class="surface">
					<div class="swap">
						<label>
							{m.fit_look_swap()}
							<select bind:value={other} aria-describedby="fit-look-swap">
								<option value="">{m.fit_look_swap_choose()}</option>
								{#each others as { i, name } (i)}
									<option value={String(i)}>{name}</option>
								{/each}
							</select>
						</label>
						<button type="button" class="secondary" disabled={other === ''} onclick={swap}>
							{m.fit_look_swap_do()}
						</button>
					</div>
					<p class="muted small" id="fit-look-swap">{m.fit_look_swap_why()}</p>
				</div>
			{/if}
			<!-- Last, as only the kitchen has it. -->
			{#if looks.hasKitchen && looks.kitchen}
				<div class="surface">
					<label class="switch">
						<input
							type="checkbox"
							checked={looks.showsKitchen}
							onchange={(event) => looks.showKitchen(event.currentTarget.checked)}
						/>
						{m.fit_look_kitchen()}
					</label>
					{#if looks.showsKitchen}
						{@render colours(
							m.fit_look_fronts(),
							'fronts',
							OFFERED.fronts,
							looks.kitchen.fronts,
							(fronts) => looks.setKitchen({ fronts })
						)}
						{@render colours(m.fit_look_worktop(), 'top', OFFERED.top, looks.kitchen.top, (top) =>
							looks.setKitchen({ top })
						)}
					{/if}
				</div>
			{/if}
			{#if looks.corrected && looks.read.status === 'done' && !looks.draft.fresh}
				<button type="button" class="link tap" onclick={useReading}>
					{m.fit_look_reading()}
				</button>
			{/if}
			<div class="save-bar" class:floating={roomy} {@attach slipSize}>
				<p class="muted small" role="status">{said}</p>
				{#if failed}<p class="error" role="alert">{m.fit_look_save_failed()}</p>{/if}
				<div class="buttons">
					<button type="submit" aria-disabled={saving || undefined}>
						{saving ? m.autosave_saving() : m.fit_look_save()}
					</button>
					<button type="button" class="secondary" onclick={cancel}>{m.fit_cancel()}</button>
				</div>
			</div>
		</form>
	{:else}
		<!-- Always here, so that a screen reader hears when AI is done. -->
		<div role="status" tabindex="-1" class:waits={looks.read.status === 'busy'} bind:this={status}>
			{#if looks.corrected}
				<p class="muted small">
					{m.fit_look_yours({
						rooms: listed([
							...sources.corrected,
							...(sources.kitchen === 'corrected' ? [m.fit_look_worktop_name()] : [])
						])
					})}
				</p>
			{/if}
			{#if looks.read.status === 'busy'}
				<p class="muted small">{m.fit_look_busy()}</p>
			{:else if looks.read.status === 'done' && sources.read.length > 0}
				<p class="muted small">
					{m.fit_look_ai({ rooms: listed(sources.read) })}
					{#if sources.kitchen === 'read'}{m.fit_look_ai_kitchen()}{/if}
					{#if sources.kitchen === 'not drawn'}{m.fit_look_not_drawn()}{/if}
					{#if sources.noFloor.length > 0}
						{m.fit_look_no_floor({ rooms: listed(sources.noFloor) })}
					{/if}
					{#if sources.noWalls.length > 0}
						{m.fit_look_no_walls({ rooms: listed(sources.noWalls) })}
					{/if}
					{#if sources.unseen.length > 0}
						{m.fit_look_unseen({ rooms: listed(sources.unseen) })}
					{/if}
				</p>
			{:else if looks.read.status === 'done' && !looks.corrected}
				<p class="muted small">{m.fit_look_none()}</p>
			{:else if looks.read.status === 'failed' && looks.ai && sources.unseen.length > 0}
				<p class="muted small">{m.fit_look_failed()}</p>
			{:else if !looks.hasPhotos && !looks.corrected}
				<p class="muted small">{m.fit_look_no_photos()}</p>
			{/if}
		</div>
		{#if looks.ai && looks.read.status === 'failed' && looks.read.again && sources.unseen.length > 0}
			<button type="button" class="link tap" onclick={askAgain}>
				{m.fit_look_again()}
			</button>
		{/if}
		{#if looks.choices.length > 0}
			<button type="button" class="link tap" bind:this={opener} onclick={start}>{name}</button>
		{/if}
	{/if}
</div>
{#if looks.draft && shown.length > 0}
	<PhotoViewer
		bind:this={viewer}
		images={shown}
		title={m.listing_photos_title({ title: home })}
		small={inStrip}
		onclose={(index: number) => inStrip(index)?.closest('button')?.focus({ preventScroll: true })}
	/>
{/if}

<style>
	.materials,
	form,
	.surface {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 0.75rem;
		margin: 0;
	}

	.surface {
		padding-top: 0.75rem;
		border-top: 1px dashed var(--color-keyline);
	}

	h3 {
		margin: 0;
	}

	form > label,
	.surface > label:not(.switch) {
		max-width: 22rem;
	}

	/* The colours, and the member's own beside them, or under where there is no space. */
	.colours {
		display: flex;
		flex-wrap: wrap;
		align-items: end;
		gap: 0.5rem 1rem;
	}

	.swatches {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
		margin-top: 0.25rem;
	}

	/* A thumb's size, also with large text: all of them are to be seen at once. */
	.swatch {
		position: relative;
		display: block;
		width: 44px;
		height: 44px;
		border: 1px solid var(--color-field);
		border-radius: var(--radius);
	}

	/* The colour is what it says, so it stays where the system sets its own. */
	.swatch::before {
		content: '';
		position: absolute;
		inset: 0;
		border-radius: calc(var(--radius) - 1px);
		background: var(--swatch);
		forced-color-adjust: none;
	}

	/* All of it is the button: the mark is the ring around the colour. */
	.swatch input {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		min-height: 0;
		margin: 0;
		opacity: 0;
		cursor: pointer;
	}

	.swatch:has(:checked) {
		border-color: var(--color-surface);
		outline: 3px solid var(--color-text);
		outline-offset: -1px;
	}

	.swatch:has(:focus-visible) {
		outline: 3px solid var(--color-accent);
		outline-offset: 3px;
	}

	.own {
		display: grid;
		gap: 0.25rem;
		font-weight: 400;
	}

	.own input {
		width: 100%;
		min-width: 44px;
		height: 44px;
		padding: 0.25rem;
		cursor: pointer;
	}

	.own.picked input {
		outline: 3px solid var(--color-text);
		outline-offset: -1px;
	}

	.own input:focus-visible {
		outline: 3px solid var(--color-accent);
		outline-offset: 3px;
	}

	.strip {
		display: flex;
		gap: 6px;
		overflow-x: auto;
		margin-top: 0.25rem;
		/* The ring of a photo in focus. */
		padding: 3px;
	}

	.strip button {
		flex: none;
		min-height: 0;
		padding: 0;
		border: 0;
		background: none;
	}

	.strip :global(img) {
		display: block;
		width: 6rem;
		height: 4.5rem;
		border-radius: var(--radius);
		object-fit: cover;
	}

	.swap {
		display: flex;
		flex-wrap: wrap;
		align-items: end;
		gap: 0.75rem;
	}

	.swap label {
		flex: 0 1 14rem;
		min-width: 0;
	}

	.switch {
		display: flex;
		align-items: center;
		gap: 0.6rem;
		min-height: 2.75rem;
	}

	.switch input {
		flex: none;
		width: 1.15em;
		height: 1.15em;
		margin: 0;
	}

	.buttons {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem 0.75rem;
	}

	.link.tap {
		justify-self: start;
		margin-block: 0;
	}

	/* About as high as what is said when AI is done, so that nothing below jumps then. */
	.waits {
		min-height: 6rem;
	}

	div[role='status']:focus {
		outline: none;
	}

	p:empty,
	div[role='status']:not(:has(*)) {
		position: absolute;
	}
</style>
