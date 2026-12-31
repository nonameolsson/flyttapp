import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SCB_RENTS, SCB_WITHOUT_RENT } from './rent-scb.ts';

/** Every municipality a town in the migrations' seeds lies in. */
function seededMunicipalities(): Set<string> {
	const directory = 'supabase/migrations';
	const quoted = "'(?:[^']|'')*'";
	const town = new RegExp(`^\\t\\(\\d+, ${quoted}, '((?:[^']|'')*)', ${quoted}, `, 'gm');
	const names = new Set<string>();
	for (const file of readdirSync(directory)) {
		const sql = readFileSync(`${directory}/${file}`, 'utf8');
		if (!sql.includes('-- BEGIN TOWNS')) continue;
		for (const [, name] of sql.matchAll(town)) names.add(name.replaceAll("''", "'"));
	}
	return names;
}

describe('SCB_RENTS', () => {
	it('has a figure, or says it has none, for every municipality of the town list', () => {
		const listed = [...Object.keys(SCB_RENTS), ...SCB_WITHOUT_RENT];
		expect(listed.sort()).toEqual([...seededMunicipalities()].sort());
		expect(listed).toHaveLength(290);
	});
});
