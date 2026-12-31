import type { Tab } from './tabs.ts';

/**
 * The tab the open home belongs to: the one it was opened from, whatever
 * status it gets while it is open. Null before the app has started and when
 * no home is open; how far the household has come with it then decides
 * (`homeTabFor()`). Set by the (app) layout, in the browser only.
 */
export const homeTab = $state<{ now: Tab | null }>({ now: null });
