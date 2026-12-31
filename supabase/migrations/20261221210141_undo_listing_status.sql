-- Undo right after a status change (spec 7.3). The history stays append-only
-- for members; this function takes back only the caller's own latest change,
-- within ten minutes, so a stray tap does not stay in the shared history.
-- Adds one function; the running app does not use it.

create function public.undo_listing_status(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
	delete from public.listing_status as change
		where change.id = p_id
			and change.household_id = private.current_household_id()
			and change.changed_by = auth.uid()
			and change.changed_at > now() - interval '10 minutes'
			-- Not once someone has built on it.
			and not exists (
				select 1 from public.listing_status as later
				where later.listing_id = change.listing_id
					and later.id <> change.id
					and later.changed_at >= change.changed_at
			);
	if not found then
		raise exception 'status_not_undoable';
	end if;
end;
$$;

revoke execute on function public.undo_listing_status(uuid) from public, anon;
grant execute on function public.undo_listing_status(uuid) to authenticated;
