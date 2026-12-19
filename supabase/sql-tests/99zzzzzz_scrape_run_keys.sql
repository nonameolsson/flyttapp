-- Tests for the keys a fetch run records (#59): the fetch job writes them,
-- members can read them for their feed's source health note, but not write
-- them. All places here are made up.

\set ON_ERROR_STOP on
\set QUIET on

set role service_role;
insert into public.scrape_run (source, finished_at, errors, keys, failed_keys)
values ('qasa', now(), 'se/nyby: HTTP 500', array['se/exempelby', 'se/nyby'], array['se/nyby']);
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a"}', false);
set role authenticated;
select test.assert(
	exists (
		select 1 from public.scrape_run
		where keys && array['se/exempelby'] and failed_keys = array['se/nyby']
	),
	'members can read which keys a run fetched and which failed'
);
select test.assert_raises(
	'update public.scrape_run set failed_keys = null',
	'permission denied',
	'members cannot change a run''s keys'
);
reset role;
