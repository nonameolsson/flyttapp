-- A third shared list for a move (issue #395, spec 7.19): who needs the new
-- address, and that address in full. Whose employer it is, is who tells them
-- (assignee_id).
--
-- Safe to apply while the current app runs: one more value is allowed, which an app
-- that does not know it leaves out, and the new column may be empty.

alter table public.move_item drop constraint move_item_list_check;
alter table public.move_item
	add constraint move_item_list_check check (list in ('buy', 'part', 'tell'));

comment on table public.move_item is
	'What a household buys, gets rid of, and who it tells its new address, for a move (spec 7.19).';

alter table public.move_plan
	-- As the household writes it: an ad often lacks the postal code and the town.
	add column new_address text
		check (char_length(btrim(new_address)) between 1 and 200);

comment on column public.move_plan.new_address is
	'The full address of the new home, for those who need it (spec 7.19). Null until a member has written it.';

grant update (new_address) on public.move_plan to authenticated;
