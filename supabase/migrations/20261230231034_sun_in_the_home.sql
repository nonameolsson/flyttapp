-- The sun in the 3D view (spec 7.21): where north is on a floor plan as a member set it,
-- and AI is asked once more about plans that it read before it looked for windows and north.
--
-- Safe to apply while the current app runs: a new column that it does not read, and
-- claim_plan_reading() keeps its arguments and answer.

alter table public.plan_scale
	add column north smallint check (north between 0 and 359);

comment on column public.plan_scale.north is
	'Where north is, in degrees clockwise from up on the drawing, as a member set it; null for what AI read (spec 7.21).';
comment on column public.plan_reading.reading is
	'{kind, scale, rooms, doors, furniture, wardrobes, windows, north}, see src/lib/plan-reading.ts; without a part when read before AI looked for it.';

-- The row is there once the scale is saved, which 3D needs, so it is only ever changed.
grant update (north) on public.plan_scale to authenticated;

-- A plan is read three times at most, and each new part that AI looks for has used up one.
update public.plan_reading set attempts = 1 where reading is not null and not reading ? 'windows';

-- Same as before (20261230230108_wardrobes_on_floor_plan.sql), with windows and north.
create or replace function public.claim_plan_reading(p_listing_id uuid, p_plan_url text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
	-- A plan without an arrow has north as null, and is read all the same.
	v_parts constant text[] := array['furniture', 'wardrobes', 'windows', 'north'];
	v_read public.plan_reading;
begin
	insert into public.plan_reading as r (listing_id, plan_url, household_id)
	select l.id, p_plan_url, l.household_id from public.listing l where l.id = p_listing_id
	on conflict (listing_id, plan_url) do update
		set attempts = r.attempts + 1, failed = false
		where (r.reading is null or not r.reading ?& v_parts) and r.attempts < 3
			and (r.failed or r.updated_at < now() - interval '2 minutes');
	if not found then
		return false;
	end if;

	select * into v_read from public.plan_reading r
	where r.plan_url = p_plan_url and r.reading ?& v_parts
	order by r.updated_at desc limit 1;
	if found then
		-- What the household has seen already wins over the other reading.
		update public.plan_reading r
		set reading = coalesce(v_read.reading || r.reading, v_read.reading),
			model = v_read.model
		where r.listing_id = p_listing_id and r.plan_url = p_plan_url;
		return false;
	end if;
	return true;
end;
$$;
