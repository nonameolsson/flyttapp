// Whether a listing's text says that consent to sublet the home is given (spec
// 7.6). A claim to be quoted, never a proof: the member is still asked to get it
// in writing. When in doubt, nothing is found.

/** Who gives it: the landlord, the housing association or the rent tribunal. */
const GIVER =
	'(?:hyresvärd|värd|fastighetsägar|förening|bostadsrättsförening|brf|styrelse|hyresnämnd)\\p{L}*';
const GIVER_EN = '(?:landlord|housing (?:association|co-?operative)|board|rent tribunal)';
const GIVEN = '(?:godkän(?:d|t|da)|beviljat?|beviljad|gett (?:sitt )?(?:samtycke|tillstånd))';

const STATES: RegExp[] = [
	// "Godkänd av föreningen", "godkänt av hyresvärden"
	new RegExp(`(?<!\\p{L})${GIVEN} (?:av|från) (?:\\p{L}+ )?${GIVER}`, 'u'),
	// "Hyresvärden har godkänt", "styrelsen har gett sitt samtycke"
	new RegExp(`(?<!\\p{L})${GIVER} (?:\\p{L}+ )?har (?:redan )?${GIVEN}`, 'u'),
	// "Föreningen är informerad och har godkänt"
	new RegExp(`(?<!\\p{L})${GIVER} .*\\boch har ${GIVEN}`, 'u'),
	// "Med styrelsens godkännande", "samtycke från hyresvärden finns"
	new RegExp(`(?<!\\p{L})med ${GIVER} (?:godkännande|samtycke|tillstånd)`, 'u'),
	new RegExp(
		`(?<!\\p{L})(?:godkännande|samtycke|tillstånd) (?:av|från) ${GIVER} (?:finns|är klart)`,
		'u'
	),
	// "Andrahandsuthyrningen är godkänd"
	/andrahandsuthyrning(?:en)? är (?:redan )?(?:godkänd|beviljad)/u,
	new RegExp(`\\bapproved by (?:the )?${GIVER_EN}`, 'u'),
	new RegExp(`\\b${GIVER_EN} has (?:already )?(?:approved|consented)`, 'u'),
	/\bsublet(?:ting)? (?:is )?(?:already )?approved\b/u
];

/** Words that make a sentence about consent still to come, refused or about something else. */
const NOT_GIVEN =
	/(?<!\p{L})(?:inte|ej|kräv\p{L}*|krav|måste|ska|skall|behöv\p{L}*|bli|blir|blivit|innan|förutsatt|förutsättning|om|väntar|inväntar|ansök\p{L}*|söker|söks|kommer|efter|djur\p{L}*|husdjur\p{L}*|katt\p{L}*|hund\p{L}*|rök\p{L}*|hyresgäst\p{L}* (?:är )?godkän\p{L}*|not|no|need\p{L}*|require\p{L}*|must|pending|subject|once|if|when|pets?|tenant)(?!\p{L})|\?/u;

/** Words that say the sentence is about letting the home. */
const ABOUT_LETTING =
	/uthyr|andrahand|andra hand|(?<!\p{L})hyr(?:a|s)? ut(?!\p{L})|sublet|subleas|(?<!\p{L})letting(?!\p{L})/u;

/** Words that may stand beside an approval without giving it something else to be about. */
const ONLY_APPROVAL = new Set(
	'tillstånd samtycke godkännande är det detta finns och redan även sedan tidigare the this it has have been already consent'.split(
		' '
	)
);

/**
 * Whether the sentence's approval is of the letting: it says so, or it says
 * nothing else. "Föreningen har godkänt inglasningen" approves a balcony.
 */
function ofTheLetting(said: string): boolean {
	if (ABOUT_LETTING.test(said)) return true;
	return STATES.some((pattern) => {
		const match = pattern.exec(said);
		if (!match) return false;
		const rest = said.replace(match[0], ' ').match(/[\p{L}\d]+/gu) ?? [];
		return rest.every((word) => ONLY_APPROVAL.has(word));
	});
}

/** The sentence of the listing text that says consent is given, or null. */
export function statedConsent(text: string | null | undefined): string | null {
	const sentences = (text ?? '').split(/\n+|(?<=[.!?])\s+/u);
	const found = sentences.find((sentence) => {
		const said = sentence.toLowerCase().replace(/\s+/g, ' ');
		return (
			!NOT_GIVEN.test(said) && STATES.some((pattern) => pattern.test(said)) && ofTheLetting(said)
		);
	});
	return found?.trim().replace(/^[-–•*]\s*/, '') ?? null;
}
