-- Whose queue place was used when a member applied for a home let by queue
-- time (issue #269, spec 7.3, 7.14). It sits on the "applied" row of the status
-- history, so taking that change back takes the answer with it, and either
-- member can correct it.
--
-- Safe to apply while the current app runs: one new column that may be null,
-- and nothing the old app sends or reads changes.

alter table public.listing_status
	add column queue_place_of uuid references public.profile (id) on delete set null,
	add constraint listing_status_queue_place_applied
		check (queue_place_of is null or status = 'applied');

create index listing_status_queue_place_idx
	on public.listing_status (queue_place_of)
	where queue_place_of is not null;

comment on column public.listing_status.queue_place_of is
	'The member whose queue place an application was made with (spec 7.14).';

grant insert (queue_place_of), update (queue_place_of)
	on public.listing_status to authenticated;

-- Only a member of the household can be named.
create policy "A queue place belongs to a member of the household"
	on public.listing_status as restrictive for insert to authenticated
	with check (
		queue_place_of is null
		or exists (
			select 1 from public.profile p
			where p.id = queue_place_of
				and p.household_id = (select private.current_household_id())
		)
	);

-- The one thing in the history that can be changed, and only on "applied".
create policy "Members can correct whose queue place was used"
	on public.listing_status for update to authenticated
	using (household_id = (select private.current_household_id()) and status = 'applied')
	with check (
		household_id = (select private.current_household_id())
		and (
			queue_place_of is null
			or exists (
				select 1 from public.profile p
				where p.id = queue_place_of
					and p.household_id = (select private.current_household_id())
			)
		)
	);

-- The data download says "you" or "other member" for it, as for who made a
-- change. export_my_data() hands the history over row by row, so the column is
-- named here rather than in a new copy of that whole function.
create or replace function private.export_row(
	p_row jsonb,
	p_user_id uuid,
	p_drop text[],
	p_authors text[] default '{}'
)
returns jsonb
language sql
immutable
parallel safe
set search_path = ''
as $$
	select coalesce(
		jsonb_object_agg(
			e.key,
			case
				when e.key = any (p_authors) or e.key = 'queue_place_of'
					then to_jsonb(private.export_author((e.value #>> '{}')::uuid, p_user_id))
				else e.value
			end
		),
		'{}'::jsonb
	)
	from jsonb_each(p_row) as e
	where e.key <> all (p_drop);
$$;
