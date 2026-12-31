// A dash or a slash between the area code and the number, spaces anywhere, on one line.
const PHONE = /(?<![\d\-–/.,])(?:\+\d|0)[\d \-–/()]{5,18}\d(?![\d\-–/])/g;
const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;
const DATE = /^\d{2}[-/ ]\d{2}[-/ ]\d{4}$/;

/**
 * The phone numbers and email addresses in a listing's text, as written, each
 * once. A note is only useful with the right number, so the page shows it to be
 * checked while the note is still in front of the member.
 */
export function findContacts(text: string): string[] {
	const phones = [...text.matchAll(PHONE)]
		.map(([match]) => match.trim())
		.filter((match) => {
			const digits = match.replace(/\D/g, '').length;
			return digits >= 7 && digits <= 13 && !DATE.test(match);
		});
	const emails = [...text.matchAll(EMAIL)].map(([match]) => match);
	return [...new Set([...phones, ...emails])];
}
