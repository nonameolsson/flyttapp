-- Moving day on one screen (issue #360, spec 7.19): a task of the moving plan
-- can have a time on its day, and a plan can have the two tasks the day needs,
-- "Prepare moving day" and "Fetch the keys to the new home".
--
-- Safe to apply while the current app runs: an empty column and a wider check.
-- The current app makes no such tasks, and no existing plan gets one here, as
-- its page cannot name a kind it does not know.

alter table public.move_task
	add column at_time time(0),
	add constraint move_task_timed check (at_time is null or due_on is not null),
	drop constraint move_task_kind_check,
	add constraint move_task_kind_check check (kind in (
		'notice', 'contract', 'sorting', 'movers', 'electricity', 'broadband', 'packing',
		'insurance', 'mail', 'furnishing', 'cleaning', 'prepare', 'handover', 'photos',
		'registration', 'keys', 'boxes', 'custom'
	));

comment on column public.move_task.at_time is
	'When on due_on it happens, in the home''s own time; null for any time that day (spec 7.19).';

-- Both members may add it at once from the page for the day.
create unique index move_task_once_idx on public.move_task (plan_id, kind)
	where kind in ('prepare', 'handover');

-- Without a day there is no time of it: a member, or the running app, that
-- clears the day must not be stopped by a time they do not see.
create function private.clear_move_task_time()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
	if new.due_on is null then
		new.at_time := null;
	end if;
	return new;
end;
$$;

revoke all on function private.clear_move_task_time() from public;

create trigger move_task_time
	before insert or update of due_on, at_time on public.move_task
	for each row execute function private.clear_move_task_time();

-- export_my_data() gives whole rows of move_task, and so the time too.
grant insert (at_time), update (at_time) on public.move_task to authenticated;
