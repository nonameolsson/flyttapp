-- The household has a guarantor (spec 7.5, issue #255).
--
-- A yes or no on the household, and a field group of its own in the landlord
-- summary. Who the guarantor is, is another person's data and has no place in
-- the app (spec 10).
--
-- Safe to apply while the current app runs: a new column with a default, wider
-- checks that every current row passes, and replaced functions with the same
-- signatures. Stored field lists are not changed by it, so a saved default and
-- an existing share link show exactly what they did before. export_my_data()
-- exports the household's whole row, so the answer is in it already.

alter table public.household
	add column has_guarantor boolean not null default false;

comment on column public.household.has_guarantor is
	'Whether someone guarantees the rent (spec 7.5). Never who it is.';

grant update (has_guarantor) on public.household to authenticated;

-- A guarantor is often one member's parent. When a member leaves, the answer
-- starts over, and so does the choice to show it, in the saved default and in the
-- links: a guarantor they get later is shown only when they choose so again. A
-- link about nothing else is revoked, as a link must show something.
create or replace function private.reset_household_adults()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
	update public.household
	set adults = null,
		has_guarantor = false,
		summary_fields = nullif(array_remove(summary_fields, 'guarantor'), '{}')
	where id = old.household_id;
	update public.share_link
	set revoked_at = coalesce(revoked_at, now())
	where household_id = old.household_id and fields = array['guarantor'];
	update public.share_link
	set fields = array_remove(fields, 'guarantor')
	where household_id = old.household_id
		and 'guarantor' = any(fields) and fields <> array['guarantor'];
	return null;
end;
$$;

alter table public.household
	drop constraint household_summary_fields_check,
	add constraint household_summary_fields_check check (
		cardinality(summary_fields) between 1 and 16
		and summary_fields <@ array[
			'names', 'employment', 'income', 'ratio', 'savings', 'savings_range',
			'housing', 'references', 'pets_smoking', 'intro', 'documents',
			'contact', 'household_size', 'move_in', 'photo', 'guarantor'
		]
		and not summary_fields @> array['savings', 'savings_range']
	);

alter table public.share_link
	drop constraint share_link_fields_check,
	add constraint share_link_fields_check check (
		cardinality(fields) between 1 and 16
		and fields <@ array[
			'names', 'employment', 'income', 'ratio', 'savings', 'savings_range',
			'housing', 'references', 'pets_smoking', 'intro', 'documents',
			'contact', 'household_size', 'move_in', 'photo', 'guarantor'
		]
		and not fields @> array['savings', 'savings_range']
	);

-- Same as before (20261229144403_photo_of_both_beside_own.sql), plus the
-- guarantor: only when its group is chosen and the household has one.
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
			where mp.household_id = p_household_id and mp.of_both and mp.in_use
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
		'guarantor', case when 'guarantor' = any(p_fields) and h.has_guarantor then true end,
		'members', coalesce((
			select jsonb_agg(jsonb_build_object(
				'name', case when 'names' = any(p_fields) then nullif(btrim(m.display_name), '') end,
				'photo', case when 'photo' = any(p_fields) and b.photo is null then (
					select mp.photo from public.member_photo mp
					where mp.user_id = m.member_id and mp.household_id = p_household_id
						and not mp.of_both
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
