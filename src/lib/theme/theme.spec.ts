import { describe, expect, it } from 'vitest';
import { DEFAULT_THEME, SHELL_COLORS, THEMES, isTheme, themeOrDefault } from './theme.ts';

describe('theme', () => {
	it('defaults to the lamp scheme', () => {
		expect(DEFAULT_THEME).toBe('lamp');
		expect(themeOrDefault(undefined)).toBe('lamp');
		expect(themeOrDefault('neon')).toBe('lamp');
	});

	it('accepts every scheme it lists', () => {
		for (const theme of THEMES) {
			expect(isTheme(theme)).toBe(true);
			expect(themeOrDefault(theme)).toBe(theme);
			expect(SHELL_COLORS[theme].light).toMatch(/^#[0-9a-f]{6}$/);
		}
	});
});
