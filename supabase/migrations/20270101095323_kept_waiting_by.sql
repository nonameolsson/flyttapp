-- Who said that they keep waiting for the landlord's answer (spec 7.7), so that
-- the other member sees who answered the question.
--
-- Safe to apply while the current app runs: one new nullable column, and
-- keep_waiting() is called and answers as before.

alter table public.listing
	add column kept_waiting_by uuid references public.profile (id) on delete set null;

comment on column public.listing.kept_waiting_by is
	'The member who last said that they keep waiting; null after an undo (spec 7.7).';

create or replace function public.keep_waiting(p_listing uuid, p_at timestamptz default now())
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
	-- An undo sends what was there before: an earlier time, or none.
	update public.listing set
			kept_waiting_at = case when p_at > now() then now() else p_at end,
			kept_waiting_by = case when p_at >= now() then (select auth.uid()) end
		where id = p_listing and household_id = private.current_household_id();
	if not found then
		raise exception 'listing_not_found';
	end if;
end;
$$;
