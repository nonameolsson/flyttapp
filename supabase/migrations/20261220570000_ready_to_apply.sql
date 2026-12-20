-- Ready to apply and the one-tap application PDF (spec 7.5, issue 98).
--
-- Landlords usually ask for ID, an employment certificate, proof of income
-- and references. The app never stores those documents (spec 7.5, 10: no ID
-- copies or payslips, no uploads in v1). public.application_check only
-- records whether each member has a document ready, since when, and a short
-- note, so the household knows what is missing before a good listing comes.
-- Either member can tick for either member, as with finance profiles.
--
-- The household also saves its default summary options (field groups,
-- savings mode, language) on public.household, so a listing's "Ansökan som
-- PDF" button needs no form. A new field group, `documents`, lists the
-- documents marked ready (item and date only) as "Sent separately"; share
-- links can show it too.
--
-- Safe to apply while the current app runs: a new table, two nullable
-- household columns, a wider check on share_link.fields (every current row
-- passes it), a trigger on public.profile, and replaced
-- private.summary_payload() and public.export_my_data() with the same
-- signatures.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.application_check (
	household_id uuid not null default private.current_household_id()
		references public.household (id) on delete cascade,
	user_id uuid not null references public.profile (id) on delete cascade,
	item text not null check (item in (
		'id', 'employment_certificate', 'income_proof', 'references', 'credit_check',
		'previous_landlord'
	)),
	ready boolean not null default false,
	-- When the member got the document: an employment certificate or a
	-- payslip goes stale.
	ready_on date,
	-- For example "intyg från HR, beställt". Never the document's contents.
	note text check (char_length(note) <= 300 and not private.has_personnummer(note)),
	updated_by uuid default auth.uid() references auth.users (id) on delete set null,
	updated_at timestamptz not null default now(),
	primary key (user_id, item)
);

comment on table public.application_check is
	'Which documents a member has ready for an application (spec 7.5). The documents themselves are never stored.';

create index application_check_household_id_idx on public.application_check (household_id);

-- The member must belong to the row's household; who changed it and when
-- follow every change. Security definer to see the profile whatever RLS allows.
create function private.check_application_check()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
	if not exists (
		select 1 from public.profile p
		where p.id = new.user_id and p.household_id = new.household_id
	) then
		raise exception 'check_member_not_in_household' using errcode = 'P0001';
	end if;
	new.updated_at := now();
	new.updated_by := (select auth.uid());
	return new;
end;
$$;

revoke all on function private.check_application_check() from public;

create trigger application_check_check
	before insert or update on public.application_check
	for each row execute function private.check_application_check();

-- The household's default summary options (spec 7.5). Null until the
-- household saves them; the app then uses its built-in defaults.
alter table public.household
	add column summary_fields text[] check (
		cardinality(summary_fields) between 1 and 11
		and summary_fields <@ array[
			'names', 'employment', 'income', 'ratio', 'savings', 'savings_range',
			'housing', 'references', 'pets_smoking', 'intro', 'documents'
		]
		and not summary_fields @> array['savings', 'savings_range']
	),
	add column summary_language text check (summary_language in ('sv', 'en'));

comment on column public.household.summary_fields is
	'The default field groups of the landlord summary, used by the one-tap PDF (spec 7.5).';
comment on column public.household.summary_language is
	'The default language of the landlord summary (spec 7.5).';

grant update (summary_fields, summary_language) on public.household to authenticated;

-- Share links can show the documents section too.
alter table public.share_link
	drop constraint share_link_fields_check,
	add constraint share_link_fields_check check (
		cardinality(fields) between 1 and 11
		and fields <@ array[
			'names', 'employment', 'income', 'ratio', 'savings', 'savings_range',
			'housing', 'references', 'pets_smoking', 'intro', 'documents'
		]
		and not fields @> array['savings', 'savings_range']
	);

-- ---------------------------------------------------------------------------
-- The summary
-- ---------------------------------------------------------------------------

-- Same as before (20261219200000_finances.sql), plus `documents` per member
-- when that group is chosen: the items marked ready, in checklist order, with
-- their date. Only names and dates, never contents. Members who joined at
-- the same moment now come in a fixed order.
create or replace function private.summary_payload(p_household_id uuid, p_fields text[], p_rent integer)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
	with members as (
		select p.id as member_id, p.display_name, p.created_at, f.*
		from public.profile p
		left join public.finance_profile f on f.user_id = p.id
		where p.household_id = p_household_id
	),
	totals as (
		select sum(monthly_income) as income, sum(savings) as savings from members
	)
	select jsonb_strip_nulls(jsonb_build_object(
		'fields', to_jsonb(p_fields),
		'household', case when 'names' = any(p_fields) then h.name end,
		'introduction', case when 'intro' = any(p_fields) then nullif(btrim(h.summary_intro), '') end,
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
		'members', coalesce((
			select jsonb_agg(jsonb_build_object(
				'name', case when 'names' = any(p_fields) then nullif(btrim(m.display_name), '') end,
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
	from public.household h, totals t
	where h.id = p_household_id;
$$;

-- ---------------------------------------------------------------------------
-- Leaving the household
-- ---------------------------------------------------------------------------

-- A member who leaves or is removed takes their checklist with them, so the
-- other member no longer sees it. A trigger on the profile rather than a new
-- private.detach_member(), so this holds however a member is detached.
create function private.clear_application_checks()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
	delete from public.application_check
		where user_id = new.id and household_id = old.household_id;
	return null;
end;
$$;

revoke all on function private.clear_application_checks() from public;

create trigger profile_clear_application_checks
	after update of household_id on public.profile
	for each row
	when (old.household_id is not null and old.household_id is distinct from new.household_id)
	execute function private.clear_application_checks();

-- ---------------------------------------------------------------------------
-- Row-level security and grants
-- ---------------------------------------------------------------------------

alter table public.application_check enable row level security;

revoke all on public.application_check from anon, authenticated;

grant select, delete on public.application_check to authenticated;
grant insert (user_id, item, ready, ready_on, note) on public.application_check to authenticated;
grant update (ready, ready_on, note) on public.application_check to authenticated;

create policy "Members can read their household's checklist"
	on public.application_check for select to authenticated
	using (household_id = (select private.current_household_id()));

create policy "Members can add to their household's checklist"
	on public.application_check for insert to authenticated
	with check (household_id = (select private.current_household_id()));

create policy "Members can change their household's checklist"
	on public.application_check for update to authenticated
	using (household_id = (select private.current_household_id()))
	with check (household_id = (select private.current_household_id()));

create policy "Members can clear their household's checklist"
	on public.application_check for delete to authenticated
	using (household_id = (select private.current_household_id()));

-- ---------------------------------------------------------------------------
-- Download my data
-- ---------------------------------------------------------------------------

-- Same as before (20261220560000_listing_rating.sql), plus
-- "application_check" (the household's, the other member's as "other member").
create or replace function public.export_my_data()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
	v_user_id uuid := (select auth.uid());
	v_household_id uuid;
	v_profile public.profile;
	v_household jsonb := null;
	v_search_areas jsonb := '[]';
	v_places jsonb := '[]';
	v_queues jsonb := '[]';
	v_checks jsonb := '[]';
	v_listings jsonb := '[]';
	v_templates jsonb := '[]';
	v_share_links jsonb := '[]';
begin
	if v_user_id is null then
		raise exception 'not_authenticated' using errcode = '28000';
	end if;

	select * into v_profile from public.profile where id = v_user_id;
	if not found then
		raise exception 'not_found' using errcode = 'P0002';
	end if;
	v_household_id := v_profile.household_id;

	-- The household's shared data. Everything here is filtered by the user's
	-- own household, because a security definer function bypasses RLS.
	if v_household_id is not null then
		select private.export_row(
				to_jsonb(h), v_user_id,
				array['areas_changed_at', 'areas_fetched_at'], array['created_by']
			)
		into v_household
		from public.household h
		where h.id = v_household_id;

		select coalesce(jsonb_agg(
				private.export_row(to_jsonb(a), v_user_id, array['household_id']) order by a.created_at, a.id
			), '[]')
		into v_search_areas
		from public.search_area a
		where a.household_id = v_household_id;

		-- The household's own places (work, school, family). Default places
		-- come from OpenStreetMap and are left out.
		select coalesce(jsonb_agg(
				private.export_row(
					to_jsonb(p), v_user_id,
					array['household_id', 'search_area_id', 'osm_id', 'is_default'], array['created_by']
				) order by p.created_at, p.id
			), '[]')
		into v_places
		from public.place p
		where p.household_id = v_household_id and not p.is_default;

		-- The household's housing queues, the other member's as "other member".
		select coalesce(jsonb_agg(
				private.export_row(to_jsonb(q), v_user_id, array['household_id'], array['user_id'])
				order by q.created_at, q.id
			), '[]')
		into v_queues
		from public.housing_queue q
		where q.household_id = v_household_id;

		-- The household's checklist (spec 7.5), the other member's as "other member".
		select coalesce(jsonb_agg(
				private.export_row(
					to_jsonb(c), v_user_id, array['household_id'], array['user_id', 'updated_by']
				) order by c.user_id = v_user_id desc, c.item
			), '[]')
		into v_checks
		from public.application_check c
		where c.household_id = v_household_id;

		select coalesce(jsonb_agg(
				private.export_row(to_jsonb(l), v_user_id, array['household_id'], array['created_by'])
				|| jsonb_build_object(
					'listing_source', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(s), v_user_id,
									array['household_id', 'listing_id', 'raw_payload']
								) order by s.created_at, s.id
							), '[]')
						from public.listing_source s
						where s.listing_id = l.id and s.household_id = v_household_id
					),
					'listing_image', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(i), v_user_id, array['household_id', 'listing_id']
								) order by i.position, i.id
							), '[]')
						from public.listing_image i
						where i.listing_id = l.id and i.household_id = v_household_id
					),
					'listing_status', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(st), v_user_id,
									array['household_id', 'listing_id'], array['changed_by']
								) order by st.changed_at, st.id
							), '[]')
						from public.listing_status st
						where st.listing_id = l.id and st.household_id = v_household_id
					),
					'listing_note', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(n), v_user_id,
									array['household_id', 'listing_id'], array['author_id']
								) order by n.created_at, n.id
							), '[]')
						from public.listing_note n
						where n.listing_id = l.id and n.household_id = v_household_id
					),
					'listing_hidden', (
						select private.export_row(
								to_jsonb(hd), v_user_id,
								array['household_id', 'listing_id'], array['hidden_by']
							)
						from public.listing_hidden hd
						where hd.listing_id = l.id and hd.household_id = v_household_id
					),
					'listing_rating', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(r), v_user_id,
									array['household_id', 'listing_id'], array['user_id']
								) order by r.user_id = v_user_id desc, r.updated_at
							), '[]')
						from public.listing_rating r
						where r.listing_id = l.id and r.household_id = v_household_id
							and (
								r.user_id = v_user_id
								or exists (
									select 1 from public.listing_rating mine
									where mine.listing_id = l.id and mine.user_id = v_user_id
								)
							)
					)
				)
				order by l.first_seen_at, l.id
			), '[]')
		into v_listings
		from public.listing l
		where l.household_id = v_household_id;

		select coalesce(jsonb_agg(
				private.export_row(
					to_jsonb(t), v_user_id, array['household_id'], array['created_by']
				) order by t.created_at, t.id
			), '[]')
		into v_templates
		from public.message_template t
		where t.household_id = v_household_id;

		-- Share links without their token, and views as timestamps only.
		select coalesce(jsonb_agg(
				jsonb_build_object(
					'id', k.id,
					'label', k.label,
					'fields', k.fields,
					'rent_sek', k.rent_sek,
					'language', k.language,
					'created_by', private.export_author(k.created_by, v_user_id),
					'created_at', k.created_at,
					'expires_at', k.expires_at,
					'revoked_at', k.revoked_at,
					'view_count', (
						select count(*) from public.share_link_view v
						where v.share_link_id = k.id and v.household_id = v_household_id
					),
					'views', (
						select coalesce(jsonb_agg(v.viewed_at order by v.viewed_at), '[]')
						from public.share_link_view v
						where v.share_link_id = k.id and v.household_id = v_household_id
					)
				) order by k.created_at, k.id
			), '[]')
		into v_share_links
		from public.share_link k
		where k.household_id = v_household_id;
	end if;

	return jsonb_build_object(
		'exported_at', now(),
		'format_version', 1,

		-- About the user.
		'profile', jsonb_build_object(
			'id', v_profile.id,
			'email', v_profile.email,
			'display_name', v_profile.display_name,
			'language', v_profile.language,
			'created_at', v_profile.created_at,
			'household_id', v_profile.household_id,
			'household_name', (select h.name from public.household h where h.id = v_household_id)
		),
		'user_preferences', (
			select private.export_row(to_jsonb(p), v_user_id, array['user_id'])
			from public.user_preferences p
			where p.user_id = v_user_id
		),
		'finance_profile', (
			select private.export_row(
					to_jsonb(f), v_user_id, array['user_id', 'household_id'], array['updated_by']
				)
			from public.finance_profile f
			where f.user_id = v_user_id
		),
		-- One entry per device. The endpoint and keys are credentials for
		-- sending to the device and are left out.
		'push_subscription', (
			select coalesce(jsonb_agg(
					jsonb_build_object('id', ps.id, 'created_at', ps.created_at)
					order by ps.created_at, ps.id
				), '[]')
			from public.push_subscription ps
			where ps.user_id = v_user_id
		),
		'alert', (
			select coalesce(jsonb_agg(
					private.export_row(to_jsonb(a), v_user_id, array['user_id']) order by a.created_at, a.id
				), '[]')
			from public.alert a
			where a.user_id = v_user_id
		),
		'reminder', (
			select coalesce(jsonb_agg(
					private.export_row(to_jsonb(r), v_user_id, array['user_id']) order by r.created_at, r.id
				), '[]')
			from public.reminder r
			where r.user_id = v_user_id
		),
		'queue_reminder', (
			select coalesce(jsonb_agg(
					private.export_row(to_jsonb(r), v_user_id, array['user_id']) order by r.created_at, r.id
				), '[]')
			from public.queue_reminder r
			where r.user_id = v_user_id
		),
		'notification', (
			select coalesce(jsonb_agg(
					private.export_row(to_jsonb(n), v_user_id, array['user_id']) order by n.created_at, n.id
				), '[]')
			from public.notification n
			where n.user_id = v_user_id
		),
		'app_admin', exists (select 1 from public.app_admin a where a.user_id = v_user_id),
		'landlord_suggestion', (
			select coalesce(jsonb_agg(
					private.export_row(
						to_jsonb(s), v_user_id, array['household_id', 'suggested_by']
					) order by s.created_at, s.id
				), '[]')
			from public.landlord_suggestion s
			where s.suggested_by = v_user_id
		),
		-- Only invitations the user sent, with the address they typed.
		'household_invitation', (
			select coalesce(jsonb_agg(
					private.export_row(
						to_jsonb(i), v_user_id, array['household_id', 'invited_by']
					) order by i.created_at, i.id
				), '[]')
			from public.household_invitation i
			where i.invited_by = v_user_id
		),

		-- The household's shared data (empty without a household).
		'household', v_household,
		'search_area', v_search_areas,
		'place', v_places,
		'housing_queue', v_queues,
		'application_check', v_checks,
		'listing', v_listings,
		'message_template', v_templates,
		'share_link', v_share_links
	);
end;
$$;
