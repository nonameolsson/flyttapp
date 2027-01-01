-- A third shared list for a move (issue #395, spec 7.19): who needs the new
-- address. Whose employer it is, is who tells them (assignee_id).
--
-- Safe to apply while the current app runs: one more value is allowed, and an app
-- that does not know it leaves those rows out.

alter table public.move_item drop constraint move_item_list_check;
alter table public.move_item
	add constraint move_item_list_check check (list in ('buy', 'part', 'tell'));

comment on table public.move_item is
	'What a household buys, gets rid of, and who it tells its new address, for a move (spec 7.19).';
