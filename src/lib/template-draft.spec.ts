import { describe, expect, it } from 'vitest';
import {
	dropTemplateDrafts,
	parseTemplateDraft,
	templateDraft,
	templateDraftKey
} from './template-draft.ts';

const day = 24 * 60 * 60 * 1000;
const now = 100 * day;
const blank = { name: '', body_sv: '', body_en: '' };
const written = { name: 'Kort', body_sv: 'Hej!\nVi söker.', body_en: '' };

describe('templateDraft', () => {
	it('keeps what was written and gives it back', () => {
		expect(parseTemplateDraft(templateDraft(written, blank, now), now + day)).toEqual(written);
	});

	it('keeps nothing when nothing was written', () => {
		expect(templateDraft({ ...blank, name: '  ' }, blank, now)).toBeNull();
		// The first template starts from the standard message.
		expect(templateDraft({ ...written, body_sv: 'Hej!\r\nVi söker.' }, written, now)).toBeNull();
	});

	it('lets go of an old or broken one', () => {
		expect(parseTemplateDraft(templateDraft(written, blank, now), now + 30 * day)).toBeNull();
		expect(parseTemplateDraft('{"name":1}', now)).toBeNull();
		expect(parseTemplateDraft('no json', now)).toBeNull();
		expect(parseTemplateDraft(null, now)).toBeNull();
	});
});

describe('dropTemplateDrafts', () => {
	it('drops the old ones, or all of them, and nothing else', () => {
		const items = new Map([
			['theme', 'marin'],
			[templateDraftKey('new'), templateDraft(written, blank, now)!],
			[templateDraftKey('old'), templateDraft(written, blank, now - 40 * day)!]
		]);
		const storage = {
			get length() {
				return items.size;
			},
			key: (i: number) => [...items.keys()][i] ?? null,
			getItem: (key: string) => items.get(key) ?? null,
			removeItem: (key: string) => void items.delete(key)
		};
		dropTemplateDrafts(storage, 'old', now);
		expect([...items.keys()]).toEqual(['theme', templateDraftKey('new')]);
		dropTemplateDrafts(storage, 'all', now);
		expect([...items.keys()]).toEqual(['theme']);
	});
});
