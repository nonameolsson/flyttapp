-- Housing queues (spec 7.14). Many first-hand rentals go by queue time, and
-- many queues must be renewed (often by logging in) once a year or the member
-- loses their place. Each member notes the queues they are in, since when and
-- how often they must be renewed, and the hourly run reminds them before the
-- next renewal date.
--
-- The app does not compute queue points or positions: those belong to each
-- landlord and their rules differ. It stores only what the member typed. No
-- queue login, password, customer number or personnummer is stored.
--
-- Safe to apply while the current app runs: two new tables, a new function,
-- a wider check on public.notification.kind (every current row passes it),
-- and private.detach_member() also removes the leaving member's queues.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.housing_queue (
	id uuid primary key default gen_random_uuid(),
	household_id uuid not null default private.current_household_id()
		references public.household (id) on delete cascade,
	-- Whose queue it is. Queues are personal, but either member can add one
	-- for either member, as with finance profiles.
	user_id uuid not null references public.profile (id) on delete cascade,
	-- The landlord in the catalog the queue belongs to, if it is there.
	landlord_id text references public.landlord (id) on delete set null,
	-- The queue's name when it is not in the catalog (a municipal housing
	-- agency, for example).
	name text check (char_length(btrim(name)) between 1 and 100),
	-- Where the member logs in; the app falls back to the landlord's website.
	url text check (url ~ '^https://[^\s]+$' and char_length(url) <= 300),
	joined_on date not null,
	-- How often the queue must be renewed; null when it never needs to be.
	renew_every_months smallint check (renew_every_months between 1 and 36),
	-- When the member last logged in or renewed; null means joined_on.
	last_renewed_on date,
	note text check (char_length(note) <= 500 and not private.has_personnummer(note)),
	created_at timestamptz not null default now(),
	updated_at timestamptz not null default now(),

	constraint housing_queue_named check (landlord_id is not null or name is not null),
	constraint housing_queue_renewed_after_joining
		check (last_renewed_on is null or last_renewed_on >= joined_on)
);

comment on table public.housing_queue is
	'Housing queues a member is in, for renewal reminders (spec 7.14). The app never computes queue points.';

create index housing_queue_household_id_idx on public.housing_queue (household_id);
create index housing_queue_user_id_idx on public.housing_queue (user_id);
create index housing_queue_landlord_id_idx on public.housing_queue (landlord_id);

-- The member must belong to the queue's household, and updated_at follows
-- every change. Security definer to see the profile whatever RLS allows.
create function private.check_housing_queue()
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
		raise exception 'queue_member_not_in_household' using errcode = 'P0001';
	end if;
	new.updated_at := now();
	return new;
end;
$$;

revoke all on function private.check_housing_queue() from public;

create trigger housing_queue_check
	before insert or update on public.housing_queue
	for each row execute function private.check_housing_queue();

create table public.queue_reminder (
	id uuid primary key default gen_random_uuid(),
	queue_id uuid not null references public.housing_queue (id) on delete cascade,
	user_id uuid not null references public.profile (id) on delete cascade,
	-- The renewal date the reminder is about. Renewing moves the date, so the
	-- new date's reminders are new rows.
	due_on date not null,
	-- Days before the date (30, 7, 0) or after it (-7, overdue).
	lead_days smallint not null check (lead_days between -30 and 60),
	created_at timestamptz not null default now(),
	-- Null while the reminder is being sent.
	sent_at timestamptz,
	unique (queue_id, due_on, lead_days)
);

comment on table public.queue_reminder is
	'Renewal reminders sent for a housing queue; each at most once (spec 7.14).';

create index queue_reminder_user_id_idx on public.queue_reminder (user_id);

-- Queue reminders are also kept in the in-app list.
alter table public.notification
	drop constraint notification_kind_check,
	add constraint notification_kind_check check (
		kind in (
			'alert', 'alert_summary', 'deadline', 'viewing', 'saved', 'removed',
			'reminder_summary', 'queue'
		)
	);

-- ---------------------------------------------------------------------------
-- Functions
-- ---------------------------------------------------------------------------

-- The next renewal date of a queue: the last renewal (or the join date) plus
-- the renewal interval. Like the app (src/lib/queues.ts), a month that is
-- too short ends on its last day: 31 January plus one month is 28 February.
create function private.queue_due_on(
	p_joined_on date,
	p_last_renewed_on date,
	p_months smallint
)
returns date
language sql
immutable
parallel safe
set search_path = ''
as $$
	select (coalesce(p_last_renewed_on, p_joined_on) + make_interval(months => p_months))::date;
$$;

revoke all on function private.queue_due_on(date, date, smallint) from public;

-- The queue reminders due now, as one JSON array with an entry per member
-- who has at least one:
--   { user_id, language, preferences: { quiet_hours_start, quiet_hours_end,
--     time_zone }, subscriptions: [...],
--     queues: [{ id, name, url, due_on, lead_days: [...] }] }
-- A reminder is due 30 days and 7 days before the renewal date, on the day,
-- and 7 days after it (the date in the member's time zone). `lead_days`
-- lists every one of those that has come and was not sent yet, so a queue
-- added a week before its date gets one notification, not two; the server
-- records them all. Nothing is sent more than 14 days after the date: an
-- old overdue queue shows on the page only.
create function public.pending_queue_reminders()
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
			'queues', queues.list
		) as recipient
		from public.profile p
		join public.user_preferences up on up.user_id = p.id
		cross join lateral (
			select (now() at time zone coalesce(
				(select z.name from pg_catalog.pg_timezone_names z where z.name = up.time_zone),
				'Europe/Stockholm'
			))::date as today
		) local
		cross join lateral (
			select jsonb_agg(jsonb_build_object(
				'id', s.id, 'endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth
			)) as list
			from public.push_subscription s
			where s.user_id = p.id
		) subs
		cross join lateral (
			select jsonb_agg(jsonb_build_object(
				'id', q.id,
				'name', coalesce(l.name, q.name),
				'url', coalesce(q.url, l.website),
				'due_on', d.due_on,
				'lead_days', leads.list
			) order by d.due_on, q.id) as list
			from public.housing_queue q
			left join public.landlord l on l.id = q.landlord_id
			cross join lateral (
				select private.queue_due_on(q.joined_on, q.last_renewed_on, q.renew_every_months) as due_on
			) d
			cross join lateral (
				select jsonb_agg(lead order by lead desc) as list
				from unnest(array[30, 7, 0, -7]) as lead
				where local.today >= d.due_on - lead
					and not exists (
						select 1 from public.queue_reminder r
						where r.queue_id = q.id and r.due_on = d.due_on and r.lead_days = lead
					)
			) leads
			where q.user_id = p.id
				and q.household_id = p.household_id
				and q.renew_every_months is not null
				and local.today <= d.due_on + 14
				and leads.list is not null
		) queues
		where p.household_id is not null
			and queues.list is not null
	) recipients;
$$;

revoke all on function public.pending_queue_reminders() from public, anon, authenticated;
grant execute on function public.pending_queue_reminders() to service_role;

-- A member who leaves or is removed takes their queues with them, so the
-- other member no longer sees them (see 20261219440000_leave_household.sql).
create or replace function private.detach_member(p_user_id uuid, p_household_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
	delete from public.finance_profile where user_id = p_user_id;
	delete from public.housing_queue where user_id = p_user_id and household_id = p_household_id;
	delete from public.alert a
		using public.listing l
		where a.listing_id = l.id and a.user_id = p_user_id and l.household_id = p_household_id;
	delete from public.reminder r
		using public.listing l
		where r.listing_id = l.id and r.user_id = p_user_id and l.household_id = p_household_id;
	update public.profile set household_id = null
		where id = p_user_id and household_id = p_household_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Row-level security and grants
-- ---------------------------------------------------------------------------

alter table public.housing_queue enable row level security;
alter table public.queue_reminder enable row level security;

revoke all on public.housing_queue from anon, authenticated;
revoke all on public.queue_reminder from anon, authenticated;

grant select, delete on public.housing_queue to authenticated;
grant insert (
	user_id, landlord_id, name, url, joined_on, renew_every_months, last_renewed_on, note
) on public.housing_queue to authenticated;
grant update (
	user_id, landlord_id, name, url, joined_on, renew_every_months, last_renewed_on, note
) on public.housing_queue to authenticated;

create policy "Members can read their household's queues"
	on public.housing_queue for select to authenticated
	using (household_id = (select private.current_household_id()));

create policy "Members can add queues to their household"
	on public.housing_queue for insert to authenticated
	with check (household_id = (select private.current_household_id()));

create policy "Members can change their household's queues"
	on public.housing_queue for update to authenticated
	using (household_id = (select private.current_household_id()))
	with check (household_id = (select private.current_household_id()));

create policy "Members can remove their household's queues"
	on public.housing_queue for delete to authenticated
	using (household_id = (select private.current_household_id()));

-- Members can see which queue reminders they were sent.
grant select on public.queue_reminder to authenticated;

create policy "Members can read their own queue reminders"
	on public.queue_reminder for select to authenticated
	using (user_id = (select auth.uid()));

-- The fetch endpoint (secret key) reads queues and records what it sends.
grant select on public.housing_queue to service_role;
grant select, insert, update, delete on public.queue_reminder to service_role;

-- ---------------------------------------------------------------------------
-- Download my data
-- ---------------------------------------------------------------------------

-- Same as before (20261219530000_places_and_travel_times.sql), plus
-- "housing_queue" (the household's) and "queue_reminder" (the user's own).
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
		'listing', v_listings,
		'message_template', v_templates,
		'share_link', v_share_links
	);
end;
$$;

