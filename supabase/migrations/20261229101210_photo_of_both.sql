-- One photo for both members in the landlord summary (spec 7.5).
--
-- A photo can be marked as showing both members. The summary then returns it
-- once, as the household's `photo`, and no member's own photo; a photo the
-- other member has added is kept and comes back when the mark is removed.
--
-- Safe to apply while the current app runs: a new column with a default, an
-- index, and replaced functions with the same signatures. Nothing is different
-- until a photo is marked, which only the new app can do.

alter table public.member_photo add column of_both boolean not null default false;

comment on column public.member_photo.of_both is
	'The photo shows both members: the summary has it once, in place of each member''s own.';

create unique index member_photo_of_both_idx on public.member_photo (household_id) where of_both;

grant update (of_both) on public.member_photo to authenticated;

-- As before, and a photo of both goes when either of them does: it shows the
-- person who left. Also when an account is deleted without leaving first.
create or replace function private.remove_leaving_member_photo()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
	delete from public.member_photo
	where user_id = old.id or (of_both and household_id = old.household_id);
	return null;
end;
$$;

create trigger profile_remove_photo_on_deletion
	after delete on public.profile
	for each row
	when (old.household_id is not null)
	execute function private.remove_leaving_member_photo();

-- Same as before (20261229095931_member_photo.sql), plus the photo of both.
create or replace function private.summary_payload(p_household_id uuid, p_fields text[], p_rent integer)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
	with members as (
		select p.id as member_id, p.display_name, p.created_at, p.phone, p.email, p.share_email, f.*
		from public.profile p
		left join public.finance_profile f on f.user_id = p.id
		where p.household_id = p_household_id
	),
	-- The one photo that shows everyone, or null.
	both_photo as (
		select (
			select mp.photo from public.member_photo mp
			where mp.household_id = p_household_id and mp.of_both
		) as photo
	),
	totals as (
		select sum(monthly_income) as income, sum(savings) as savings from members
	)
	select jsonb_strip_nulls(jsonb_build_object(
		'fields', to_jsonb(p_fields),
		'household', case when 'names' = any(p_fields) then h.name end,
		'introduction', case when 'intro' = any(p_fields) then nullif(btrim(h.summary_intro), '') end,
		'photo', case when 'photo' = any(p_fields) then b.photo end,
		'combined_income', case when 'income' = any(p_fields) then t.income end,
		'rent_sek', case when 'ratio' = any(p_fields) then p_rent end,
		'rent_to_income', case
			when 'ratio' = any(p_fields) and p_rent is not null and t.income > 0
			then round(p_rent::numeric / t.income, 4)
		end,
		'combined_savings', case when 'savings' = any(p_fields) then t.savings end,
		'combined_savings_band', case
			when 'savings_range' = any(p_fields) then private.savings_band(t.savings)
		end,
		'adults', case
			when 'household_size' = any(p_fields)
			then coalesce(h.adults::integer, (select count(*)::integer from members))
		end,
		'children', case when 'household_size' = any(p_fields) then h.children end,
		'move_in', case when 'move_in' = any(p_fields) then (
			select max(u.target_move_in)
			from members m
			join public.user_preferences u on u.user_id = m.member_id
		) end,
		'members', coalesce((
			select jsonb_agg(jsonb_build_object(
				'name', case when 'names' = any(p_fields) then nullif(btrim(m.display_name), '') end,
				'photo', case when 'photo' = any(p_fields) and b.photo is null then (
					select mp.photo from public.member_photo mp
					where mp.user_id = m.member_id and mp.household_id = p_household_id
				) end,
				'phone', case when 'contact' = any(p_fields) then m.phone end,
				'email', case when 'contact' = any(p_fields) and m.share_email then m.email end,
				'employer', case when 'employment' = any(p_fields) then m.employer end,
				'position', case when 'employment' = any(p_fields) then m.position end,
				'employment_type', case when 'employment' = any(p_fields) then m.employment_type end,
				'employment_start', case when 'employment' = any(p_fields) then m.employment_start end,
				'monthly_income', case when 'income' = any(p_fields) then m.monthly_income end,
				'savings', case when 'savings' = any(p_fields) then m.savings end,
				'savings_band', case
					when 'savings_range' = any(p_fields) then private.savings_band(m.savings)
				end,
				'current_housing', case when 'housing' = any(p_fields) then m.current_housing end,
				'reference_info', case when 'references' = any(p_fields) then m.reference_info end,
				'pets', case when 'pets_smoking' = any(p_fields) then m.pets end,
				'smoking', case when 'pets_smoking' = any(p_fields) then m.smoking end,
				'documents', case when 'documents' = any(p_fields) then (
					select jsonb_agg(
						jsonb_build_object('item', c.item, 'ready_on', c.ready_on)
						order by array_position(
							array['id', 'employment_certificate', 'income_proof', 'references',
								'credit_check', 'previous_landlord'],
							c.item
						)
					)
					from public.application_check c
					where c.user_id = m.member_id and c.household_id = p_household_id and c.ready
				) end
			) order by m.created_at, m.member_id)
			from members m
		), '[]'::jsonb)
	))
	from public.household h, totals t, both_photo b
	where h.id = p_household_id;
$$;
