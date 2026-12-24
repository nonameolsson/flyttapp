// The shortcut's first script (spec 7.20), run on the page the member is on:
// reads the questions of its forms that are visible and not answered yet, and
// marks each field so that fill-form.js finds it again. It never reads what is
// typed in a field, only that something is. `completion` is Shortcuts' own.
(() => {
	const MARK = 'data-flyttapp';
	const SKIPPED = ['hidden', 'submit', 'button', 'reset', 'image', 'file', 'password', 'search'];
	const tidy = (text) => (text || '').replace(/\s+/g, ' ').trim();
	// A hidden field can be a trap for robots, or belong to an answer not given.
	// The later steps of a form in steps are hidden too, but those are to be filled in.
	const visible = (el) => {
		if (el.getClientRects().length > 0) return getComputedStyle(el).visibility !== 'hidden';
		for (let box = el; box; box = box.parentElement) {
			if (getComputedStyle(box).display === 'none' && !/\bstep/i.test(box.className)) return false;
		}
		return true;
	};
	const byIds = (ids) =>
		(ids || '')
			.split(/\s+/)
			.map((id) => id && document.getElementById(id)?.textContent)
			.filter(Boolean)
			.join(' ');
	// A label around its field also holds the field's own text, such as a list's options.
	const own = (label) => {
		const copy = label.cloneNode(true);
		copy.querySelectorAll('select, textarea, script, style').forEach((el) => el.remove());
		return copy.textContent;
	};
	const labelOf = (el) =>
		tidy(
			(el.labels && el.labels[0] && own(el.labels[0])) ||
				byIds(el.getAttribute('aria-labelledby')) ||
				el.getAttribute('aria-label') ||
				el.getAttribute('placeholder')
		);
	/** What a group of options asks: its legend, or the text around them that is not an option. */
	const groupLabel = (group, options) => {
		let box = group[0].parentElement;
		while (box && !group.every((el) => box.contains(el))) box = box.parentElement;
		const set = group[0].closest('fieldset');
		const legend = set && set.querySelector('legend');
		if (legend && box && set.contains(box) && tidy(legend.textContent)) {
			return tidy(legend.textContent);
		}
		for (let step = 0; box && box !== document.body && step < 3; step += 1) {
			const named = box.matches('[role=group], [role=radiogroup]')
				? tidy(byIds(box.getAttribute('aria-labelledby')) || box.getAttribute('aria-label'))
				: '';
			if (named) return named;
			let text = tidy(box.textContent);
			for (const option of options) text = tidy(text.replace(option, ' '));
			if (text) {
				// Another field in the same box: its words are not this question's.
				const others = [...box.querySelectorAll('input, select, textarea')].some(
					(el) => !group.includes(el) && el.type !== 'hidden'
				);
				return others ? '' : text;
			}
			box = box.parentElement;
		}
		return '';
	};

	document.querySelectorAll(`[${MARK}]`).forEach((el) => el.removeAttribute(MARK));
	const questions = [];
	const groups = new Map();
	for (const el of document.querySelectorAll('input, select, textarea')) {
		if (SKIPPED.includes(el.type) || el.disabled || el.readOnly) continue;
		if (el.type === 'radio' || el.type === 'checkbox') {
			if (!el.name) continue;
			// Keyed per form: two forms can use the same names.
			const forms = groups.get(el.form) || new Map();
			groups.set(el.form, forms);
			forms.set(el.name, [...(forms.get(el.name) || []), el]);
			continue;
		}
		if (!visible(el)) continue;
		const id = questions.length;
		if (el.tagName === 'SELECT') {
			// The first choice is usually "Choose": anything after it is an answer.
			if (el.multiple || el.selectedIndex > 0) continue;
			el.setAttribute(MARK, String(id));
			const options = [...el.options].map((option) => tidy(option.textContent));
			questions.push({ id, kind: 'choice', type: 'select', label: labelOf(el), options });
		} else {
			if (el.value) continue;
			el.setAttribute(MARK, String(id));
			questions.push({ id, kind: 'text', type: el.type, label: labelOf(el), options: [] });
		}
	}
	for (const forms of groups.values()) {
		for (const group of forms.values()) {
			// A lone checkbox is something to agree to, and that is the member's own to do.
			if (group.length < 2 || group.some((el) => el.checked)) continue;
			// Styled options often hide the input itself and show its label.
			if (!group.some((el) => visible(el) || (el.labels[0] && visible(el.labels[0])))) continue;
			const id = questions.length;
			const options = group.map(labelOf);
			group.forEach((el, index) => el.setAttribute(MARK, `${id}.${index}`));
			const label = groupLabel(group, options) || options.join(' / ');
			questions.push({ id, kind: 'choice', type: group[0].type, label, options });
		}
	}
	completion(JSON.stringify({ questions }));
})();
