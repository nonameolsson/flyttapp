import type { ClientInit } from '@sveltejs/kit/hooks';
import { keepPages } from '#lib/instant/instant.ts';

export const init: ClientInit = () => keepPages();
