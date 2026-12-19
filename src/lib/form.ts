/** A text field from a submitted form, trimmed. Missing fields and files give ''. */
export function formText(form: FormData, name: string): string {
	const value = form.get(name);
	return typeof value === 'string' ? value.trim() : '';
}
