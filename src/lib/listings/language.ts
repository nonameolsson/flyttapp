// Which language a listing is written in, for the page's lang attributes: a
// screen reader then reads Swedish text as Swedish in the English app, and
// the other way round.

const WORDS = {
	sv: /(?<!\p{L})(och|att|är|en|ett|som|med|på|av|till|för|finns|har|hyra|lägenhet|rum|kök|från|inte|ej)(?!\p{L})/giu,
	en: /(?<!\p{L})(and|the|is|are|a|an|of|with|to|for|has|have|rent|apartment|room|kitchen|from|not|this)(?!\p{L})/giu
};

/** The language most of the text's common words are in, or `otherwise` when they do not tell. */
export function textLanguage(text: string, otherwise: 'sv' | 'en' = 'sv'): 'sv' | 'en' {
	const count = (language: 'sv' | 'en') => text.match(WORDS[language])?.length ?? 0;
	const [sv, en] = [count('sv'), count('en')];
	if (sv === en) return otherwise;
	return sv > en ? 'sv' : 'en';
}
