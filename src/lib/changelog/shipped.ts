// The app's own CHANGELOG.md, read once when the module loads.
import text from '../../../CHANGELOG.md?raw';
import { readChangelog } from './entries.ts';

export const CHANGELOG_TEXT: string = text;

/** Every entry, newest first. changelog.spec.ts fails on an entry out of form. */
export const SHIPPED = readChangelog(text).entries;

/** The entries' addresses, newest first, for the New mark. */
export const SHIPPED_ANCHORS: string[] = SHIPPED.map((entry) => entry.anchor);
