/**
 * Colour schemes for the home theme (DESIGN.md). The choice is kept per
 * device in a cookie, so the server renders the right colours on the first
 * paint; light and dark still follow the device.
 */
export const THEMES = ['lamp', 'door', 'dusk', 'navy'] as const;
export type Theme = (typeof THEMES)[number];

export const DEFAULT_THEME: Theme = 'lamp';
export const THEME_COOKIE = 'theme';

/** The header's shell colour per scheme, light and dark: the browser bar takes it. */
export const SHELL_COLORS: Record<Theme, { light: string; dark: string }> = {
	lamp: { light: '#3a2a22', dark: '#1f1612' },
	door: { light: '#1f4a3d', dark: '#12302a' },
	dusk: { light: '#2d3557', dark: '#1b2140' },
	navy: { light: '#14295a', dark: '#0d1a3d' }
};

export function isTheme(value: unknown): value is Theme {
	return typeof value === 'string' && (THEMES as readonly string[]).includes(value);
}

export function themeOrDefault(value: unknown): Theme {
	return isTheme(value) ? value : DEFAULT_THEME;
}
