-- Push alerts (spec 7.4): each member's push subscriptions, and a log of the
-- alerts sent so a listing is announced to a member at most once.
--
-- After every hourly fetch the server calls public.pending_alerts() with the
-- secret key, scores the new listings for each member with their own weights
-- (the score is computed in TypeScript, spec 6), and sends a web push for each
-- listing that reaches the member's threshold, unless it is their quiet hours.
-- Held alerts stay pending and go out with the first run after quiet hours.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.push_subscription (
	id uuid primary key default gen_random_uuid(),
	user_id uuid not null references public.profile (id) on delete cascade,
	-- The push service's URL for one browser on one device; secret-ish, so only
	-- its owner and the server can read it.
	endpoint text not null unique
		check (endpoint ~ '^https://' and char_length(endpoint) <= 2000),
	-- The browser's public key and auth secret, used to encrypt each message.
	p256dh text not null check (char_length(p256dh) between 1 and 200),
	auth text not null check (char_length(auth) between 1 and 100),
	created_at timestamptz not null default now()
);

comment on table public.push_subscription is
	'Web push subscriptions, one per browser and device a member turned notifications on in (spec 7.4).';

create index push_subscription_user_id_idx on public.push_subscription (user_id);

create table public.alert (
	id uuid primary key default gen_random_uuid(),
	listing_id uuid not null references public.listing (id) on delete cascade,
	user_id uuid not null references public.profile (id) on delete cascade,
	-- The member's score for the listing when the alert was made.
	score smallint not null check (score between 0 and 100),
	channel text not null default 'push' check (channel in ('push')),
	created_at timestamptz not null default now(),
	-- Null while the alert is being sent.
	sent_at timestamptz,
	unique (listing_id, user_id)
);

comment on table public.alert is
	'Alerts sent to a member about a listing; at most one per listing and member (spec 7.4).';

create index alert_user_id_idx on public.alert (user_id);

-- ---------------------------------------------------------------------------
-- Functions
-- ---------------------------------------------------------------------------

-- Saves the signed-in member's subscription for this browser. A browser has
-- one endpoint, so if another member used to be signed in on it, the
-- subscription moves to whoever turns notifications on now.
create function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
	v_user_id uuid := auth.uid();
begin
	if v_user_id is null then
		raise exception 'not_signed_in' using errcode = '42501';
	end if;
	if not exists (
		select 1 from public.profile where id = v_user_id and household_id is not null
	) then
		raise exception 'no_household' using errcode = 'P0001';
	end if;

	insert into public.push_subscription (user_id, endpoint, p256dh, auth)
	values (v_user_id, p_endpoint, p_p256dh, p_auth)
	on conflict (endpoint) do update set
		user_id = excluded.user_id,
		p256dh = excluded.p256dh,
		auth = excluded.auth,
		created_at = case
			when public.push_subscription.user_id = excluded.user_id
				then public.push_subscription.created_at
			else now()
		end;
end;
$$;

revoke all on function public.save_push_subscription(text, text, text) from public, anon;
grant execute on function public.save_push_subscription(text, text, text) to authenticated;

-- Everything the server needs to send alerts, as one JSON array with an entry
-- per member who has notifications on and new listings to consider:
--   { user_id, language, preferences, subscriptions: [...], listings: [...] }
-- A listing is considered when it was fetched (not entered by hand) in the
-- last three days and after the member turned notifications on, is still
-- listed, is not marked "not interested", and has not been alerted to them.
-- Three days is enough to hold alerts through any quiet hours.
create function public.pending_alerts()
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
			'preferences', to_jsonb(up),
			'subscriptions', subs.list,
			'listings', listings.list
		) as recipient
		from public.profile p
		join public.user_preferences up on up.user_id = p.id
		cross join lateral (
			select
				jsonb_agg(jsonb_build_object(
					'id', s.id, 'endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth
				)) as list,
				min(s.created_at) as since
			from public.push_subscription s
			where s.user_id = p.id
		) subs
		cross join lateral (
			select jsonb_agg(jsonb_build_object(
				'id', l.id, 'title', l.title, 'description', l.description,
				'address', l.address, 'area', l.area, 'lat', l.lat, 'lng', l.lng,
				'rooms', l.rooms, 'rent_sek', l.rent_sek, 'utilities_sek', l.utilities_sek,
				'balcony', l.balcony, 'garden', l.garden, 'build_year', l.build_year,
				'renovation_year', l.renovation_year, 'available_from', l.available_from,
				'first_seen_at', l.first_seen_at,
				'sources', (
					select coalesce(jsonb_agg(jsonb_build_object('posted_at', ls.posted_at)), '[]'::jsonb)
					from public.listing_source ls
					where ls.listing_id = l.id
				)
			) order by l.first_seen_at) as list
			from public.listing l
			where l.household_id = p.household_id
				and l.created_by is null
				and l.removed_at is null
				and l.first_seen_at >= greatest(now() - interval '3 days', subs.since)
				and not exists (select 1 from public.listing_hidden h where h.listing_id = l.id)
				and not exists (
					select 1 from public.alert a where a.listing_id = l.id and a.user_id = p.id
				)
		) listings
		where p.household_id is not null
			and subs.list is not null
			and listings.list is not null
	) recipients;
$$;

revoke all on function public.pending_alerts() from public, anon, authenticated;
grant execute on function public.pending_alerts() to service_role;

-- ---------------------------------------------------------------------------
-- Row-level security and grants
-- ---------------------------------------------------------------------------

alter table public.push_subscription enable row level security;
alter table public.alert enable row level security;

revoke all on public.push_subscription, public.alert from anon, authenticated;

-- push_subscription: members see and remove their own; adding goes through
-- save_push_subscription().
grant select (id, user_id, endpoint, created_at), delete on public.push_subscription to authenticated;

create policy "Members can read their own push subscriptions"
	on public.push_subscription for select to authenticated
	using (user_id = (select auth.uid()));

create policy "Members can remove their own push subscriptions"
	on public.push_subscription for delete to authenticated
	using (user_id = (select auth.uid()));

-- alert: members can see which listings they were alerted to.
grant select on public.alert to authenticated;

create policy "Members can read their own alerts"
	on public.alert for select to authenticated
	using (user_id = (select auth.uid()));

-- The fetch endpoint (secret key) sends alerts: it records them and removes
-- subscriptions the push service says are gone.
grant select, delete on public.push_subscription to service_role;
grant select, insert, update, delete on public.alert to service_role;
