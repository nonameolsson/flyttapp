import { getContext, hasContext, setContext } from 'svelte';
import type { Language } from '#lib/supabase/database.types.ts';

const KEY = Symbol('the language of photos');

/** On a page that a link opens, the photos' own texts are in the link's language. */
export const setPhotoLanguage = (language: () => Language | undefined) => setContext(KEY, language);

/** What to give a message as its options; in the app the reader's own language. */
export function photoLanguage(): () => { locale: Language } | undefined {
	const language = hasContext(KEY) ? getContext<() => Language | undefined>(KEY) : undefined;
	return () => {
		const locale = language?.();
		return locale && { locale };
	};
}
