-- Two more things a household can say about a queue home (spec 7.3, 7.14):
-- that both members registered, and whose place it was when the home went
-- straight to a viewing or an offer without ever being marked "applied". The
-- place therefore goes on any status after applying, not only "applied".
--
-- Safe to apply while the current app runs: one new column with a default, and
-- two rules that only allow more than before.

alter table public.listing_status
	add column queue_place_both boolean not null default false,
	drop constraint listing_status_queue_place_applied,
	add constraint listing_status_queue_place_after_applying
		check (
			(queue_place_of is null and not queue_place_both)
			or status not in ('new', 'saved')
		),
	add constraint listing_status_queue_place_one_answer
		check (queue_place_of is null or not queue_place_both);

comment on column public.listing_status.queue_place_both is
	'Both members registered, each with their own queue place (spec 7.14).';

grant insert (queue_place_both), update (queue_place_both)
	on public.listing_status to authenticated;

drop policy "Members can correct whose queue place was used" on public.listing_status;

-- The one thing in the history that can be changed, and only after applying.
create policy "Members can correct whose queue place was used"
	on public.listing_status for update to authenticated
	using (
		household_id = (select private.current_household_id())
		and status not in ('new', 'saved')
	)
	with check (
		household_id = (select private.current_household_id())
		and status not in ('new', 'saved')
		and (
			queue_place_of is null
			or exists (
				select 1 from public.profile p
				where p.id = queue_place_of
					and p.household_id = (select private.current_household_id())
			)
		)
	);
