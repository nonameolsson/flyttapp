-- A reminder to follow up an application (spec 7.7, issue #220).
--
-- Some days after the household applied, each member is asked whether the
-- landlord has answered, and once more as many days later. The days count from
-- the application or the latest letter, and not before the last application
-- day. A member can also say that they keep waiting, which the household
-- shares: then the question comes back after the same number of days.
--
-- Safe to apply while the current app runs: two new columns (one nullable, one
-- with a default), checks that only widen, a new function, and
-- pending_reminders() answers as before with more fields and the homes applied
-- for, which the running app passes over.

alter table public.user_preferences
	add column reminder_follow_up_days smallint not null default 7
		constraint user_preferences_reminder_follow_up_days_check
		check (reminder_follow_up_days between 0 and 30);

comment on column public.user_preferences.reminder_follow_up_days is
	'Days after an application before asking whether the landlord has answered; 0 means never (spec 7.7).';

alter table public.listing add column kept_waiting_at timestamptz;

comment on column public.listing.kept_waiting_at is
	'When a member last said that they keep waiting for the landlord''s answer (spec 7.7).';

-- Members cannot edit fetched listings, so it has its own way in.
create function public.keep_waiting(p_listing uuid, p_at timestamptz default now())
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
	-- An undo sends what was there before: an earlier time, or none.
	update public.listing set kept_waiting_at = case when p_at > now() then now() else p_at end
		where id = p_listing and household_id = private.current_household_id();
	if not found then
		raise exception 'listing_not_found';
	end if;
end;
$$;

revoke all on function public.keep_waiting(uuid, timestamptz) from public, anon;
grant execute on function public.keep_waiting(uuid, timestamptz) to authenticated;

alter table public.reminder
	drop constraint reminder_kind_check,
	add constraint reminder_kind_check
		check (kind in ('deadline', 'viewing', 'saved', 'removed', 'answer', 'follow_up'));

alter table public.notification
	drop constraint notification_kind_check,
	add constraint notification_kind_check check (
		kind in (
			'alert', 'alert_summary', 'deadline', 'viewing', 'saved', 'removed',
			'reminder_summary', 'queue', 'member_left', 'vacancy_page', 'digest',
			'household_changed', 'move', 'status_change', 'listing_change', 'note',
			'answer', 'follow_up'
		)
	);

-- Same as before (20261223101651_answer_offer_by.sql), plus the homes applied
-- for, and what the follow-up is counted from.
create or replace function public.pending_reminders()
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
				'time_zone', up.time_zone,
				'reminder_hours_before', up.reminder_hours_before,
				'reminder_saved_days', up.reminder_saved_days,
				'reminder_follow_up_days', up.reminder_follow_up_days
			),
			'subscriptions', coalesce(subs.list, '[]'::jsonb),
			'listings', listings.list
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
				'id', l.id, 'title', l.title, 'address', l.address, 'area', l.area,
				'rent_sek', l.rent_sek, 'rooms', l.rooms, 'closes_at', l.closes_at,
				'removed_at', case when l.removed_at >= now() - interval '3 days' then l.removed_at end,
				'status', st.status, 'status_at', st.changed_at, 'viewing_at', st.viewing_at,
				'answer_by', st.answer_by,
				'kept_waiting_at', l.kept_waiting_at,
				-- The latest letter saved as sent: how such a note begins is
				-- `message_note_heading` in messages/ (isSentNote() in src/lib/messages.ts).
				'letter_at', (
					select max(n.created_at)
					from public.listing_note n
					where n.listing_id = l.id and st.status = 'applied'
						and (n.body like 'Skickat meddelande:%' or n.body like 'Message sent:%')
				),
				'sources', (
					select coalesce(jsonb_agg(s.source order by s.source), '[]'::jsonb)
					from public.listing_source s
					where s.listing_id = l.id
				),
				'sent', (
					select coalesce(jsonb_agg(jsonb_build_object(
						'kind', r.kind, 'target_at', r.target_at, 'lead_hours', r.lead_hours
					)), '[]'::jsonb)
					from public.reminder r
					where r.listing_id = l.id and r.user_id = p.id
				)
			) order by l.id) as list
			from public.listing l
			cross join lateral (
				select s.status, s.changed_at, s.viewing_at, s.answer_by
				from public.listing_status s
				where s.listing_id = l.id
				order by s.changed_at desc
				limit 1
			) st
			where l.household_id = p.household_id
				and not exists (select 1 from public.listing_hidden h where h.listing_id = l.id)
				and (
					(l.removed_at is null and st.status in ('saved', 'viewing_booked', 'applied'))
					or (
						l.removed_at >= now() - interval '3 days'
						and st.status in ('saved', 'applied', 'viewing_booked', 'offered')
					)
					-- An offer is often made after the source has taken the ad down.
					-- A day kept: in a member's time zone it may not have ended yet.
					or (st.status = 'offered' and st.answer_by >= current_date - 1)
				)
		) listings
		where p.household_id is not null
			and listings.list is not null
	) recipients;
$$;
