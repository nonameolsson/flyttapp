import { SvelteSet } from 'svelte/reactivity';

/**
 * The homes that were new when the member came to Hitta. One they save or
 * apply for stays in the list until they leave it for another tab, so that it
 * does not vanish under the thumb, nor on the way back from its own page.
 * Filled in the browser only.
 */
export const newOnArrival = new SvelteSet<string>();
