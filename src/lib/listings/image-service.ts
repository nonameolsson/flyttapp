// What Vercel's image service may resize, read both by the app and by
// vite.config.ts (which puts it in the deployment), so nothing else is
// imported here.

/**
 * Hosts that serve only the landlord's original photo, often several MB.
 * The other sources resize their photos themselves.
 */
export const RESIZED_HOSTS = ['qasa-static-prod.s3-eu-west-1.amazonaws.com', 'hkm.nu'];

/**
 * The one width asked for. It suits the listing page's strip on a sharp phone
 * and is more than the feed and compare need; every further width would count
 * against the 5,000 new images a month that Vercel's free plan resizes.
 */
export const THUMBNAIL_WIDTH = 640;
