-- The in-app notification list (spec 7.4): seeing a notification in the list
-- (read_at, which clears the count) and opening it (opened_at, which takes its
-- "Ny" mark away) are two things.
--
-- Safe to apply while the current app runs: one new column it does not know.

alter table public.notification add column opened_at timestamptz;

comment on column public.notification.opened_at is
	'When the member opened it, or the page it leads to. Null until then.';

-- What was read before the list knew the difference is not new again.
update public.notification set opened_at = read_at where read_at is not null;

grant update (opened_at) on public.notification to authenticated;
