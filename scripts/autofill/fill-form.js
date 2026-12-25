// The shortcut's second script (spec 7.20): writes the answers into the fields
// that read-form.js marked, frames them, and says what it did. It never sends
// the form. __ANSWER__ becomes the server's answer, which is always JSON.
(() => {
	const answer = __ANSWER__;
	const MARK = 'data-flyttapp';
	const set = (el, name, value) => {
		// Through the element's own setter, so that pages built with React notice.
		Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), name).set.call(el, value);
		el.dispatchEvent(new Event('input', { bubbles: true }));
		el.dispatchEvent(new Event('change', { bubbles: true }));
	};
	const frame = (el) => {
		el.style.outline = '3px solid #2f7d55';
		el.style.outlineOffset = '2px';
	};
	let first = null;
	for (const fill of answer.fills || []) {
		const isOption = typeof fill.option === 'number';
		const el =
			document.querySelector(`[${MARK}="${fill.id}"]`) ||
			(isOption && document.querySelector(`[${MARK}="${fill.id}.${fill.option}"]`));
		if (!el) continue;
		if (el.tagName === 'SELECT') set(el, 'selectedIndex', fill.option);
		else if (isOption) {
			if (!el.checked) el.click();
		} else set(el, 'value', fill.value);
		const shown = isOption && el.tagName !== 'SELECT' && el.labels[0] ? el.labels[0] : el;
		frame(shown);
		first = first || shown;
	}
	if (first) first.scrollIntoView({ block: 'center' });
	document.querySelectorAll(`[${MARK}]`).forEach((el) => el.removeAttribute(MARK));
	completion(answer.message);
})();
