import { m } from '#lib/paraglide/messages.js';
import type { Theme } from './theme.ts';

/** What the colour schemes are called. */
export const themeLabel: Record<Theme, () => string> = {
	lamp: () => m.theme_lamp(),
	door: () => m.theme_door(),
	dusk: () => m.theme_dusk(),
	navy: () => m.theme_navy()
};
