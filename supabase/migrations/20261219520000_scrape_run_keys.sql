-- Which area keys a fetch run covered and which of them failed (#59, spec 5
-- and 7.10). The feed's source health note reads only runs for the
-- household's own keys, so a failure in another household's area no longer
-- shows up as an error for everyone.
--
-- Both columns are nullable: runs logged before this migration have neither,
-- and failed_keys stays null when a run did not fail, or failed as a whole
-- (for example while saving) rather than at one key.

alter table public.scrape_run
	add column keys text[],
	add column failed_keys text[];

comment on column public.scrape_run.keys is
	'The keys the run fetched (Qasa area ids, Boio town slugs, landlord ids). Holds no personal data.';
comment on column public.scrape_run.failed_keys is
	'The keys whose fetch failed, when the failure was one key''s own; null when the whole run failed or none did.';
