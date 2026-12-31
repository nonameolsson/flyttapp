import { m } from '#lib/paraglide/messages.js';
import { getLocale } from '#lib/paraglide/runtime.js';
import type { ViewingItem, ViewingMark } from '#lib/viewing.ts';

const markCount: Record<ViewingMark, (inputs: { count: number }) => string> = {
	good: m.viewing_count_good,
	fair: m.viewing_count_fair,
	poor: m.viewing_count_poor
};

/** What was marked, answered and photographed, counted in a line; empty for nothing. */
export function findingsText(items: ViewingItem[], photos: number): string {
	const parts = (['good', 'fair', 'poor'] as const).flatMap((mark) => {
		const count = items.filter((item) => item.mark === mark).length;
		return count > 0 ? [markCount[mark]({ count })] : [];
	});
	const absent = items.filter((item) => item.absent).length;
	if (absent > 0) parts.push(m.viewing_count_absent({ count: absent }));
	const answers = items.filter((item) => item.kind === 'question').length;
	if (answers === 1) parts.push(m.viewing_count_answers_one());
	else if (answers > 1) parts.push(m.viewing_count_answers({ count: answers }));
	if (photos === 1) parts.push(m.viewing_count_photos_one());
	else if (photos > 1) parts.push(m.viewing_count_photos({ count: photos }));
	return new Intl.ListFormat(getLocale(), { type: 'unit' }).format(parts);
}
