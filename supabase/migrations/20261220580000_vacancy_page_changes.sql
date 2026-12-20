-- Changes on landlords' vacancy pages (spec 5, 7.4, 7.10).
--
-- A landlord whose vacancy page is read as text (landlord.vacancy_url,
-- src/lib/server/sources/vacancy-page.ts) only yields listings when a
-- paragraph names a rent and a size or rooms. A vacancy written another way
-- would be missed without a word. So each hourly read also keeps a hash of
-- the page's other text (everything that is not read as a home). When that
-- text changes and the same read brought no new listing, the change is
-- recorded, and the members of every household that follows the landlord in
-- a search area are told: "Landlord X updated its vacancy page", with a link
-- to the page. Admins see the changes on /admin/landlords, so the reader can
-- be improved. No extra requests: the hash comes from the hourly read.
--
-- Safe to apply while the current app runs: three new tables, new
-- functions, a wider check on public.notification.kind (every current row
-- passes it), and public.export_my_data() also returns the user's
-- vacancy_page_notice rows.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.vacancy_page (
	landlord_id text primary key references public.landlord (id) on delete cascade,
	-- A hash of the page's text outside the homes read from it, as the app
	-- computes it (pageFingerprint()).
	text_hash text not null check (char_length(text_hash) between 1 and 64),
	-- When the page was last read, and when its text last changed.
	checked_at timestamptz not null default now(),
	changed_at timestamptz not null default now()
);

comment on table public.vacancy_page is
	'The last read of each landlord''s vacancy page: a hash of its text outside the homes read from it.';

create table public.vacancy_page_change (
	id uuid primary key default gen_random_uuid(),
	landlord_id text not null references public.landlord (id) on delete cascade,
	detected_at timestamptz not null default now()
);

comment on table public.vacancy_page_change is
	'A change on a vacancy page that brought no new listing; the households that follow the landlord are told (spec 7.4).';

create index vacancy_page_change_landlord_idx
	on public.vacancy_page_change (landlord_id, detected_at desc);

create table public.vacancy_page_notice (
	id uuid primary key default gen_random_uuid(),
	change_id uuid not null references public.vacancy_page_change (id) on delete cascade,
	user_id uuid not null references public.profile (id) on delete cascade,
	created_at timestamptz not null default now(),
	-- Null while the notice is being sent.
	sent_at timestamptz,
	unique (change_id, user_id)
);

comment on table public.vacancy_page_notice is
	'Who was told about a vacancy page change; each member at most once per change.';

create index vacancy_page_notice_user_id_idx on public.vacancy_page_notice (user_id);

-- Vacancy page changes are also kept in the in-app list (the kinds of
-- 20261219560000_left_household_notice.sql, plus 'vacancy_page').
alter table public.notification
	drop constraint notification_kind_check,
	add constraint notification_kind_check check (
		kind in (
			'alert', 'alert_summary', 'deadline', 'viewing', 'saved', 'removed',
			'reminder_summary', 'queue', 'member_left', 'vacancy_page'
		)
	);

-- ---------------------------------------------------------------------------
-- Functions
-- ---------------------------------------------------------------------------

-- Keeps the hash of one hourly read of a landlord's vacancy page and returns
-- true when it records a change to tell households about: the text changed
-- since the last read, and the read brought no new listing (p_new is the
-- number of new listings it saved). The first read of a page only stores
-- the hash. At most one change per landlord is recorded in 20 hours, so a
-- page that changes every hour (a clock, a counter) tells households once a
-- day at most; its hash is still kept.
create function public.record_vacancy_page(p_landlord text, p_hash text, p_new integer)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
	v_old text;
begin
	select v.text_hash into v_old
	from public.vacancy_page v
	where v.landlord_id = p_landlord
	for update;

	insert into public.vacancy_page (landlord_id, text_hash)
	values (p_landlord, p_hash)
	on conflict (landlord_id) do update set
		text_hash = excluded.text_hash,
		checked_at = now(),
		changed_at = case
			when public.vacancy_page.text_hash = excluded.text_hash then public.vacancy_page.changed_at
			else now()
		end;

	if v_old is null or v_old = p_hash or coalesce(p_new, 0) > 0 then
		return false;
	end if;
	if exists (
		select 1 from public.vacancy_page_change c
		where c.landlord_id = p_landlord and c.detected_at > now() - interval '20 hours'
	) then
		return false;
	end if;

	insert into public.vacancy_page_change (landlord_id) values (p_landlord);
	return true;
end;
$$;

revoke all on function public.record_vacancy_page(text, text, integer) from public, anon, authenticated;
grant execute on function public.record_vacancy_page(text, text, integer) to service_role;

-- The vacancy page changes to tell members about now, as one JSON array with
-- an entry per member who has at least one:
--   { user_id, language, preferences: { quiet_hours_start, quiet_hours_end,
--     time_zone }, subscriptions: [...],
--     changes: [{ id, landlord_id, landlord, detected_at }] }
-- A member hears of a change when one of their household's search areas
-- follows the landlord, the landlord still has a vacancy page, the change is
-- at most two days old (quiet hours can hold it until the morning), and the
-- member was not told about it yet.
create function public.pending_vacancy_page_notices()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
	select coalesce(jsonb_agg(recipient), '[]'::jsonb)
	from (
		select jsonb_build_object(
			'user_id', p.id,
			'language', p.language,
			'preferences', jsonb_build_object(
				'quiet_hours_start', up.quiet_hours_start,
				'quiet_hours_end', up.quiet_hours_end,
				'time_zone', up.time_zone
			),
			'subscriptions', coalesce(subs.list, '[]'::jsonb),
			'changes', changes.list
		) as recipient
		from public.profile p
		join public.user_preferences up on up.user_id = p.id
		cross join lateral (
			select jsonb_agg(jsonb_build_object(
				'id', s.id, 'endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth
			)) as list
			from public.push_subscription s
			where s.user_id = p.id
		) subs
		cross join lateral (
			select jsonb_agg(jsonb_build_object(
				'id', c.id,
				'landlord_id', l.id,
				'landlord', l.name,
				'detected_at', c.detected_at
			) order by c.detected_at, c.id) as list
			from public.vacancy_page_change c
			join public.landlord l on l.id = c.landlord_id
			where l.vacancy_url is not null
				and c.detected_at > now() - interval '2 days'
				and exists (
					select 1 from public.search_area a
					where a.household_id = p.household_id and l.id = any (a.landlords)
				)
				and not exists (
					select 1 from public.vacancy_page_notice n
					where n.change_id = c.id and n.user_id = p.id
				)
		) changes
		where p.household_id is not null
			and changes.list is not null
	) recipients;
$$;

revoke all on function public.pending_vacancy_page_notices() from public, anon, authenticated;
grant execute on function public.pending_vacancy_page_notices() to service_role;

-- Each vacancy page as admins see it on /admin/landlords, by landlord id:
--   { checked_at, changed_at, changes, last_change_at }
-- where changes counts the changes without a new listing in 30 days.
create function public.admin_vacancy_pages()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
	perform private.require_admin();

	return coalesce((
		select jsonb_object_agg(v.landlord_id, jsonb_build_object(
			'checked_at', v.checked_at,
			'changed_at', v.changed_at,
			'changes', (
				select count(*) from public.vacancy_page_change c
				where c.landlord_id = v.landlord_id and c.detected_at > now() - interval '30 days'
			),
			'last_change_at', (
				select max(c.detected_at) from public.vacancy_page_change c
				where c.landlord_id = v.landlord_id
			)
		))
		from public.vacancy_page v
	), '{}'::jsonb);
end;
$$;

revoke all on function public.admin_vacancy_pages() from public, anon;
grant execute on function public.admin_vacancy_pages() to authenticated;

-- ---------------------------------------------------------------------------
-- Row-level security and grants
-- ---------------------------------------------------------------------------

alter table public.vacancy_page enable row level security;
alter table public.vacancy_page_change enable row level security;
alter table public.vacancy_page_notice enable row level security;

revoke all on public.vacancy_page, public.vacancy_page_change, public.vacancy_page_notice
	from anon, authenticated;

-- Members can see which notices they were sent.
grant select on public.vacancy_page_notice to authenticated;

create policy "Members can read their own vacancy page notices"
	on public.vacancy_page_notice for select to authenticated
	using (user_id = (select auth.uid()));

-- The fetch endpoint (secret key) records what it sends.
grant select on public.vacancy_page, public.vacancy_page_change to service_role;
grant select, insert, update, delete on public.vacancy_page_notice to service_role;

-- ---------------------------------------------------------------------------
-- Download my data
-- ---------------------------------------------------------------------------

-- Same as before (20261220570000_ready_to_apply.sql), plus
-- "vacancy_page_notice" (the user's own).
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
		'vacancy_page_notice', (
			select coalesce(jsonb_agg(
					private.export_row(to_jsonb(n), v_user_id, array['user_id']) order by n.created_at, n.id
				), '[]')
			from public.vacancy_page_notice n
			where n.user_id = v_user_id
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
