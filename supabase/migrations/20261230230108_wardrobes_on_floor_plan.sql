-- AI marks the built-in wardrobes on a floor plan (spec 7.21), and is asked once more
-- about plans that it read before it looked for them.
--
-- Safe to apply while the current app runs: claim_plan_reading() keeps its arguments and
-- answer, and the running app does not ask about a plan whose furniture is read.

comment on column public.plan_reading.reading is
	'{kind, scale, rooms, doors, furniture, wardrobes}, see src/lib/plan-reading.ts; without furniture or wardrobes when read before AI looked for them.';

-- Same as before (20261230185430_clear_drawn_furniture.sql), but a plan that was read before
-- AI looked for wardrobes is read once more too, for what is missing only.
create or replace function public.claim_plan_reading(p_listing_id uuid, p_plan_url text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
	v_parts constant text[] := array['furniture', 'wardrobes'];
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
		set reading = coalesce(
				jsonb_build_object(
					'furniture', v_read.reading -> 'furniture',
					'wardrobes', v_read.reading -> 'wardrobes'
				) || r.reading,
				v_read.reading
			),
			model = v_read.model
		where r.listing_id = p_listing_id and r.plan_url = p_plan_url;
		return false;
	end if;
	return true;
end;
$$;
