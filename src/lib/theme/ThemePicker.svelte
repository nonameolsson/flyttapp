<script lang="ts">
	import { enhance } from '$app/forms';
	import { m } from '#lib/paraglide/messages.js';
	import { Autosave } from '#lib/autosave/autosave.svelte.ts';
	import SaveState from '#lib/autosave/SaveState.svelte';
	import { SHELL_COLORS, THEMES, type Theme } from './theme.ts';

	let { current }: { current: Theme } = $props();

	const save = new Autosave({ refresh: false });

	const names: Record<Theme, () => string> = {
		lamp: () => m.theme_lamp(),
		door: () => m.theme_door(),
		dusk: () => m.theme_dusk(),
		navy: () => m.theme_navy()
	};

	/** Repaints at once; the cookie the save sets keeps it for the next visit. */
	function show(theme: Theme) {
		document.documentElement.dataset.theme = theme;
		for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) {
			const dark = meta.media.includes('dark');
			meta.content = SHELL_COLORS[theme][dark ? 'dark' : 'light'];
		}
	}
</script>

<form method="POST" action="?/theme" use:enhance={save.submit} {@attach save.form}>
	<fieldset class="themes">
		<legend>{m.theme_title()}</legend>
		<p class="muted small">{m.theme_intro()}</p>
		<div class="theme-options">
			{#each THEMES as theme (theme)}
				<label class="theme-option" data-theme={theme}>
					<input
						type="radio"
						name="theme"
						value={theme}
						checked={current === theme}
						onchange={() => show(theme)}
					/>
					<!-- A small header and key tag in the scheme's own colours -->
					<span class="theme-swatch" aria-hidden="true">
						<span class="swatch-shell"></span>
						<span class="swatch-tag"></span>
						<span class="swatch-action"></span>
					</span>
					<span class="theme-name">{names[theme]()}</span>
				</label>
			{/each}
		</div>
	</fieldset>
	<SaveState {save} />
	<noscript><button type="submit">{m.theme_save()}</button></noscript>
</form>
