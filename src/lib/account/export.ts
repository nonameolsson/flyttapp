/** The name of the data export file: `flyttapp-<yyyy-mm-dd>.json`, by the UTC date. */
export function exportFileName(date: Date): string {
	return `flyttapp-${date.toISOString().slice(0, 10)}.json`;
}
