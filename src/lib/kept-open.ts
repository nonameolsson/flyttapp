/**
 * For the `open` of a `<details>` that the page opens on a condition (an error,
 * a value that is filled in): true from the first time the condition holds, so
 * that when it stops holding the section does not fold under the member. One
 * instance per component; the key tells its sections apart.
 */
export function keptOpen(): (key: string, open: boolean) => true | undefined {
	const opened = new Set<string>();
	return (key, open) => {
		if (open) opened.add(key);
		return opened.has(key) || undefined;
	};
}
