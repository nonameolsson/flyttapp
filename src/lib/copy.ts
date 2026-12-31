/**
 * Copies within the tap itself, so a link can still open after it. Works
 * where the async clipboard is refused, as long as the page has focus.
 */
export function copyNow(text: string): boolean {
	const active = document.activeElement as HTMLElement | null;
	const area = document.createElement('textarea');
	area.value = text;
	area.setAttribute('readonly', '');
	area.style.position = 'fixed';
	area.style.top = '0';
	area.style.opacity = '0';
	document.body.append(area);
	area.select();
	let ok: boolean;
	try {
		ok = document.execCommand('copy');
	} catch {
		ok = false;
	}
	area.remove();
	active?.focus({ preventScroll: true });
	return ok;
}

/** Copies a text, the older way where the clipboard is refused. False when neither worked. */
export async function copyText(text: string): Promise<boolean> {
	try {
		await navigator.clipboard.writeText(text);
		return true;
	} catch {
		return copyNow(text);
	}
}
