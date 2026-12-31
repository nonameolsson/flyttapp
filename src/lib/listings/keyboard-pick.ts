// Radio buttons that save as soon as one is picked. A tap is a choice; an arrow
// key only moves past one, and a status saved on the way stays in the history.
// So what the arrows reach waits for Enter, Space or the step out of the group.

/** Attach to the group. `commit` saves; `waiting` says that a pick is not saved yet. */
export function keyboardPick(commit: () => void, waiting: (is: boolean) => void = () => {}) {
	return (group: HTMLElement) => {
		let arrow = false;
		let held = false;
		const hold = (is: boolean) => {
			if (held !== is) waiting(is);
			held = is;
		};
		const save = () => {
			hold(false);
			commit();
		};
		const listeners = {
			keydown(event: KeyboardEvent) {
				arrow = event.key.startsWith('Arrow');
				if (!held || (event.key !== 'Enter' && event.key !== ' ')) return;
				event.preventDefault();
				save();
			},
			pointerdown() {
				arrow = false;
			},
			change(event: Event) {
				hold(arrow);
				// Whoever saves on a change listens further out.
				if (arrow) event.stopPropagation();
			},
			focusout(event: FocusEvent) {
				if (!held || !group.isConnected) return;
				// Another window or app came in front: the pick still waits.
				if (event.relatedTarget === null && !document.hasFocus()) return;
				if (!group.contains(event.relatedTarget as Node | null)) save();
			}
		};
		const all = Object.entries(listeners) as [string, EventListener][];
		for (const [name, listener] of all) group.addEventListener(name, listener);
		return () => {
			for (const [name, listener] of all) group.removeEventListener(name, listener);
		};
	};
}
