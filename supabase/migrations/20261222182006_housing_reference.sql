-- One housing reference (spec 7.5, issue 252).
--
-- Current housing, references and "a letter from your current landlord" were
-- three places for one thing. They are one now: the member's text lives in
-- finance_profile.reference_info, and the checklist item is 'references'.
-- The app stops using finance_profile.current_housing and the checklist item
-- 'previous_landlord'; both are dropped in a later release.
--
-- Safe to apply while the current app runs: two wider checks and a copy of
-- text and ticks into the columns and rows that stay. Nothing is deleted.
-- current_housing keeps its text, which older share links of that group show
-- until the member next saves.

-- Room for both texts, and for both notes.
alter table public.finance_profile
	drop constraint finance_profile_reference_info_check,
	add constraint finance_profile_reference_info_check
		check (char_length(reference_info) <= 1600);

alter table public.application_check
	drop constraint application_check_note_check,
	add constraint application_check_note_check
		check (char_length(note) <= 700 and not private.has_personnummer(note));

-- Current housing goes first in the reference.
update public.finance_profile
set reference_info = concat_ws(E'\n', current_housing, nullif(reference_info, ''))
where current_housing ~ '\S'
	and (reference_info is null or strpos(reference_info, current_housing) = 0);

-- What was ticked, dated or noted for the landlord's letter now stands on
-- the housing reference.
insert into public.application_check as c (household_id, user_id, item, ready, ready_on, note)
select household_id, user_id, 'references', ready, ready_on, note
from public.application_check
where item = 'previous_landlord' and (ready or ready_on is not null or note is not null)
on conflict (user_id, item) do update set
	ready = c.ready or excluded.ready,
	ready_on = coalesce(c.ready_on, excluded.ready_on),
	note = nullif(concat_ws(' · ', c.note, excluded.note), '');

-- Its tick moved, so it is not listed twice under "Sent separately".
update public.application_check set ready = false
where item = 'previous_landlord' and ready;
