-- What a move costs (issue #425, spec 7.19): one row per line that a member has said
-- something about. What the app already knows (the first rent, the days of double rent, the
-- list of things to buy) is worked out when it is read and never copied here; only what has
-- been paid is, since that no longer changes with the plan.
--
-- Safe to apply while the current app runs: new tables and functions, and
-- private.detach_member(), public.prune_move_helpers() and public.export_my_data() also know
-- of them.

create table public.move_cost (
	id uuid primary key default gen_random_uuid(),
	plan_id uuid not null,
	household_id uuid not null,
	-- 'custom' is a line of the members' own; 'old_deposit' is money that comes back.
	kind text not null check (kind in (
		'first_rent', 'deposit', 'double_rent', 'movers', 'things', 'cleaning', 'custom', 'old_deposit'
	)),
	-- Whose old home, as the plan's tasks have it: null is both members'.
	home_of uuid references public.profile (id) on delete cascade,
	name text check (
		char_length(btrim(name)) between 1 and 80 and not private.has_personnummer(name)
	),
	-- Kronor. Null: what the app works out, or nobody knows yet. 0: it costs nothing.
	amount integer check (amount between 0 and 1000000),
	-- The old home's monthly rent, which the double rent is counted from.
	old_rent integer check (old_rent between 0 and 1000000),
	-- What was paid, or received for the old deposit.
	paid_amount integer check (paid_amount between 0 and 1000000),
	-- Who paid, if somebody has said. 'both' is half each.
	payer text check (payer in ('member', 'both', 'friend')),
	payer_id uuid references public.profile (id) on delete set null,
	-- A friend from the invite, whose name goes when the invite's names do; or a name written here.
	payer_helper uuid references public.move_helper (id) on delete set null,
	payer_name text check (
		char_length(btrim(payer_name)) between 1 and 40 and not private.has_personnummer(payer_name)
	),
	-- The friend has got the money back, from this member; null is from both, half each.
	repaid_at timestamptz,
	repaid_by uuid references public.profile (id) on delete set null,
	-- The members are even about it.
	settled_at timestamptz,
	created_at timestamptz not null default now(),
	updated_at timestamptz not null default now(),
	foreign key (plan_id, household_id)
		references public.move_plan (id, household_id) on delete cascade,
	check ((kind = 'custom') = (name is not null)),
	check (home_of is null or kind in ('double_rent', 'old_deposit')),
	check (old_rent is null or kind = 'double_rent'),
	check (payer is null or (paid_amount is not null and kind <> 'old_deposit')),
	check (payer_id is null or payer = 'member'),
	check ((payer_helper is null and payer_name is null) or payer = 'friend'),
	check (payer_helper is null or payer_name is null),
	check (repaid_at is null or payer = 'friend'),
	check (settled_at is null or payer is not null)
);

comment on table public.move_cost is
	'What a move costs, who paid and what is settled (spec 7.19). Only for the household.';

create unique index move_cost_line_key on public.move_cost (plan_id, kind, home_of)
	nulls not distinct where (kind <> 'custom');
create index move_cost_plan_id_idx on public.move_cost (plan_id, household_id);
create index move_cost_household_id_idx on public.move_cost (household_id);
create index move_cost_home_of_idx on public.move_cost (home_of);
create index move_cost_payer_id_idx on public.move_cost (payer_id);
create index move_cost_payer_helper_idx on public.move_cost (payer_helper);
create index move_cost_repaid_by_idx on public.move_cost (repaid_by);

alter table public.move_cost enable row level security;
revoke all on public.move_cost from anon, authenticated;
-- Written only through the functions below.
grant select on public.move_cost to authenticated;
grant select, update on public.move_cost to service_role;
create policy "Members can see what their household's move costs"
	on public.move_cost for select to authenticated
	using (household_id = (select private.current_household_id()));

-- The caller's plan for a home, locked so that two phones take turns.
create function private.my_move_plan(p_listing_id uuid)
returns public.move_plan
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
	v_plan public.move_plan;
begin
	if (select auth.uid()) is null then
		raise exception 'not_authenticated' using errcode = '28000';
	end if;
	select * into v_plan from public.move_plan p
		where p.listing_id = p_listing_id and p.household_id = private.current_household_id()
		for no key update;
	if v_plan.id is null then
		raise exception 'not_found' using errcode = 'P0002';
	end if;
	return v_plan;
end;
$$;

revoke all on function private.my_move_plan(uuid) from public;

-- Saves one line as the member's form has it. p_seen is the updated_at the form was opened
-- with (null: there was no row), so that two members never write over each other unseen.
create function public.save_move_cost(
	p_listing_id uuid,
	p_kind text,
	p_id uuid default null,
	p_home_of uuid default null,
	p_name text default null,
	p_amount integer default null,
	p_old_rent integer default null,
	p_paid_amount integer default null,
	p_payer text default null,
	p_payer_id uuid default null,
	p_payer_helper uuid default null,
	p_payer_name text default null,
	p_seen timestamptz default null
)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
	v_plan public.move_plan := private.my_move_plan(p_listing_id);
	v_row public.move_cost;
begin
	if p_kind = 'custom' then
		if p_id is null then
			raise exception 'invalid_cost' using errcode = '22023';
		end if;
		select * into v_row from public.move_cost c where c.id = p_id;
		if v_row.id is not null and (v_row.plan_id <> v_plan.id or v_row.kind <> 'custom') then
			raise exception 'not_found' using errcode = 'P0002';
		end if;
	else
		select * into v_row from public.move_cost c
			where c.plan_id = v_plan.id and c.kind = p_kind and c.home_of is not distinct from p_home_of;
	end if;
	if v_row.updated_at is distinct from p_seen then
		raise exception 'cost_changed' using errcode = 'P0001';
	end if;
	-- What is settled stands until somebody takes that back.
	if (v_row.settled_at is not null or v_row.repaid_at is not null)
		and (v_row.paid_amount, v_row.payer, v_row.payer_id, v_row.payer_helper, v_row.payer_name)
			is distinct from (p_paid_amount, p_payer, p_payer_id, p_payer_helper, btrim(p_payer_name))
	then
		raise exception 'cost_changed' using errcode = 'P0001';
	end if;
	if exists (
		select 1 from unnest(array[p_home_of, p_payer_id]) as who
		where who is not null and not exists (
			select 1 from public.profile p where p.id = who and p.household_id = v_plan.household_id
		)
	) or (p_payer = 'member' and p_payer_id is null) or (p_payer_helper is not null and not exists (
		select 1 from public.move_helper h where h.id = p_payer_helper and h.plan_id = v_plan.id
	)) then
		raise exception 'invalid_cost' using errcode = '22023';
	end if;

	if v_row.id is not null then
		update public.move_cost set
			name = btrim(p_name), amount = p_amount, old_rent = p_old_rent,
			paid_amount = p_paid_amount, payer = p_payer, payer_id = p_payer_id,
			payer_helper = p_payer_helper, payer_name = btrim(p_payer_name),
			updated_at = clock_timestamp()
			where id = v_row.id;
		return;
	end if;
	if p_kind = 'custom' and (
		select count(*) >= 100 from public.move_cost c where c.plan_id = v_plan.id and c.kind = 'custom'
	) then
		raise exception 'too_many_costs' using errcode = 'P0001';
	end if;
	insert into public.move_cost (
		id, plan_id, household_id, kind, home_of, name, amount, old_rent, paid_amount,
		payer, payer_id, payer_helper, payer_name
	) values (
		coalesce(case when p_kind = 'custom' then p_id end, gen_random_uuid()),
		v_plan.id, v_plan.household_id, p_kind, p_home_of, btrim(p_name), p_amount, p_old_rent,
		p_paid_amount, p_payer, p_payer_id, p_payer_helper, btrim(p_payer_name)
	);
end;
$$;

-- Removes a line of the members' own.
create function public.remove_move_cost(p_listing_id uuid, p_id uuid, p_seen timestamptz)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
	v_plan public.move_plan := private.my_move_plan(p_listing_id);
begin
	if exists (
		select 1 from public.move_cost c
		where c.id = p_id and c.plan_id = v_plan.id and c.updated_at <> p_seen
	) then
		raise exception 'cost_changed' using errcode = 'P0001';
	end if;
	delete from public.move_cost c
		where c.id = p_id and c.plan_id = v_plan.id and c.kind = 'custom';
end;
$$;

-- The members are even about these lines, or a friend has got the money back. p_sum is what
-- the lines came to on the member's screen: if the other member has changed one meanwhile,
-- nothing is settled. p_repaid_by: 'both', or the member who paid the friend; null is for
-- what is between the members. Returns how many lines it was.
create function public.settle_move_costs(
	p_listing_id uuid, p_ids uuid[], p_sum bigint, p_repaid_by text default null
)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
	v_plan public.move_plan := private.my_move_plan(p_listing_id);
	v_count integer;
	v_sum bigint;
	v_by uuid;
begin
	if p_repaid_by is not null and p_repaid_by <> 'both' then
		select p.id into v_by from public.profile p
			where p.id::text = p_repaid_by and p.household_id = v_plan.household_id;
		if v_by is null then
			raise exception 'invalid_cost' using errcode = '22023';
		end if;
	end if;
	select count(*), coalesce(sum(c.paid_amount), 0) into v_count, v_sum
		from public.move_cost c
		where c.id = any (p_ids) and c.plan_id = v_plan.id and c.settled_at is null
			and case when p_repaid_by is null
				then c.payer = 'member' or (c.payer = 'friend' and c.repaid_at is not null)
				else c.payer = 'friend' and c.repaid_at is null end;
	if v_count = 0 or v_count <> cardinality(p_ids) or v_sum <> p_sum then
		raise exception 'cost_changed' using errcode = 'P0001';
	end if;
	update public.move_cost c set
		repaid_at = case when p_repaid_by is null then c.repaid_at else now() end,
		repaid_by = case when p_repaid_by is null then c.repaid_by else v_by end,
		-- Half each, or nobody to share it with: there is nothing left between the members.
		settled_at = case when p_repaid_by is null or p_repaid_by = 'both' or (
			select count(*) from public.profile p where p.household_id = v_plan.household_id
		) < 2 then now() end,
		updated_at = clock_timestamp()
		where c.id = any (p_ids);
	return v_count;
end;
$$;

-- Takes back that lines are settled, always with all that was settled at the same time: one of
-- them alone would come back at its full half, though the money for all of them is sent.
-- p_whole also takes back that a friend was paid.
create function public.unsettle_move_costs(p_listing_id uuid, p_ids uuid[], p_whole boolean)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
	v_plan public.move_plan := private.my_move_plan(p_listing_id);
	v_settled timestamptz[];
	v_repaid timestamptz[];
begin
	select array_agg(c.settled_at) filter (where c.settled_at is not null),
			array_agg(c.repaid_at) filter (where p_whole and c.repaid_at is not null)
		into v_settled, v_repaid
		from public.move_cost c
		where c.id = any (p_ids) and c.plan_id = v_plan.id;
	update public.move_cost c set
		settled_at = null,
		repaid_at = case when c.repaid_at = any (v_repaid) then null else c.repaid_at end,
		repaid_by = case when c.repaid_at = any (v_repaid) then null else c.repaid_by end,
		updated_at = clock_timestamp()
		where c.plan_id = v_plan.id
			and (c.settled_at = any (v_settled) or c.repaid_at = any (v_repaid));
end;
$$;

revoke all on function public.save_move_cost(
	uuid, text, uuid, uuid, text, integer, integer, integer, text, uuid, uuid, text, timestamptz
) from public, anon;
revoke all on function public.remove_move_cost(uuid, uuid, timestamptz) from public, anon;
revoke all on function public.settle_move_costs(uuid, uuid[], bigint, text) from public, anon;
revoke all on function public.unsettle_move_costs(uuid, uuid[], boolean) from public, anon;
grant execute on function public.save_move_cost(
	uuid, text, uuid, uuid, text, integer, integer, integer, text, uuid, uuid, text, timestamptz
) to authenticated;
grant execute on function public.remove_move_cost(uuid, uuid, timestamptz) to authenticated;
grant execute on function public.settle_move_costs(uuid, uuid[], bigint, text) to authenticated;
grant execute on function public.unsettle_move_costs(uuid, uuid[], boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- Friends' names go when the invite's do
-- ---------------------------------------------------------------------------

-- The last day the name of the friend who paid is kept, as prune_move_helpers() counts it.
create function private.cost_name_until(c public.move_cost)
returns date
language sql
stable
security definer
set search_path = ''
as $$
	select private.move_last_day(c.plan_id) + coalesce((
		select case when h.guest_id is null then i.keep_days else least(i.keep_days, h.keep_days) end
		from public.move_invite i
		left join public.move_helper h on h.id = c.payer_helper
		where i.plan_id = c.plan_id
	), 14)
	where c.payer = 'friend' and (c.payer_helper is not null or c.payer_name is not null);
$$;

revoke all on function private.cost_name_until(public.move_cost) from public;

-- The day that each member was last told that a name will be deleted.
create table public.move_cost_notice (
	plan_id uuid not null references public.move_plan (id) on delete cascade,
	user_id uuid not null references public.profile (id) on delete cascade,
	day date not null,
	primary key (plan_id, user_id)
);

comment on table public.move_cost_notice is
	'Which members have been told that the name of a friend who is owed money goes (spec 7.19). Server only.';

create index move_cost_notice_user_id_idx on public.move_cost_notice (user_id);
alter table public.move_cost_notice enable row level security;
revoke all on public.move_cost_notice from anon, authenticated;
grant select, insert, update, delete on public.move_cost_notice to service_role;

-- One entry per member whose household owes a friend money, from three days before the
-- friend's name is deleted.
create function public.pending_cost_names(p_now timestamptz default now())
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
	select coalesce(jsonb_agg(jsonb_build_object(
		'user_id', p.id,
		'language', p.language,
		'preferences', jsonb_build_object(
			'quiet_hours_start', up.quiet_hours_start,
			'quiet_hours_end', up.quiet_hours_end,
			'time_zone', up.time_zone
		),
		'subscriptions', (
			select coalesce(jsonb_agg(jsonb_build_object(
				'id', s.id, 'endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth
			)), '[]')
			from public.push_subscription s where s.user_id = p.id
		),
		'plan_id', mp.id,
		'listing_id', mp.listing_id,
		'told', n.day,
		'day', owed.until,
		'friends', owed.friends
	) order by p.id), '[]')
	from (
		select f.plan_id, min(f.until) as until,
			jsonb_agg(jsonb_build_object('name', f.name, 'amount', f.amount) order by f.name) as friends
		from (
			select c.plan_id, private.cost_name_until(c) as until,
				coalesce(btrim(h.name), c.payer_name) as name, sum(c.paid_amount) as amount
			from public.move_cost c
			left join public.move_helper h on h.id = c.payer_helper
			where c.payer = 'friend' and c.repaid_at is null and c.paid_amount > 0
			group by 1, 2, 3
		) f
		where (p_now at time zone 'Europe/Stockholm')::date between f.until - 3 and f.until
		group by f.plan_id
	) owed
	join public.move_plan mp on mp.id = owed.plan_id
	join public.profile p on p.household_id = mp.household_id
	join public.user_preferences up on up.user_id = p.id
	left join public.move_cost_notice n on n.plan_id = mp.id and n.user_id = p.id
	where n.day is distinct from owed.until;
$$;

revoke all on function public.pending_cost_names(timestamptz) from public, anon, authenticated;
grant execute on function public.pending_cost_names(timestamptz) to service_role;

-- Same as before (20270101234341_day_of_the_move.sql), plus the names beside what a move costs.
create or replace function public.prune_move_helpers()
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
	v_today date := (now() at time zone 'Europe/Stockholm')::date;
	v_count integer;
begin
	-- Where the van is, is nobody's business once the last part is over.
	update public.move_invite i set van_url = null
		where i.van_url is not null and not private.move_goes_on(i.plan_id);
	-- As below, for the names written beside what a move costs.
	update public.move_cost c set payer_name = null, updated_at = clock_timestamp()
		where c.payer_name is not null and private.cost_name_until(c) < v_today;
	with ended as (
		select mp.id, coalesce(
			(select max(p.day) from public.move_part p where p.plan_id = mp.id), mp.move_in_on
		) as last, i.keep_days
		from public.move_plan mp
		join public.move_invite i on i.plan_id = mp.id
	), closed as (
		update public.move_invite i set open = false
		from ended e where e.id = i.plan_id and i.open and e.last < v_today - e.keep_days
	), told as (
		delete from public.move_helper_notice n
		using ended e where e.id = n.plan_id and e.last < v_today - e.keep_days
	)
	delete from public.move_helper h
	using public.move_plan mp
	where mp.id = h.plan_id and coalesce(
		(select max(p.day) from public.move_part p where p.plan_id = mp.id), mp.move_in_on
	) < v_today - coalesce((
		select case when h.guest_id is null then i.keep_days else least(i.keep_days, h.keep_days) end
		from public.move_invite i where i.plan_id = mp.id
	), 14);
	get diagnostics v_count = row_count;
	return v_count;
end;
$$;

-- Same as before (20270101234341_day_of_the_move.sql), plus what the friend has paid for.
create or replace function public.merge_move_helpers(p_answer uuid, p_added uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
	v_added public.move_helper;
begin
	if (select auth.uid()) is null then
		raise exception 'not_authenticated' using errcode = '28000';
	end if;
	-- What they were given is theirs still, in the parts they come to.
	insert into public.move_helper_job (job_id, helper_id, part_id, plan_id, household_id)
		select hj.job_id, hp.helper_id, hj.part_id, hj.plan_id, hj.household_id
		from public.move_helper_job hj
		join public.move_helper added on added.id = hj.helper_id and added.guest_id is null
		join public.move_helper a on a.id = p_answer and a.plan_id = added.plan_id and a.guest_id is not null
		join public.move_helper_part hp on hp.helper_id = a.id and hp.part_id = hj.part_id
		where hj.helper_id = p_added and hj.household_id = private.current_household_id()
		on conflict do nothing;
	update public.move_item it set brought_by = p_answer
		from public.move_helper added, public.move_helper a
		where it.brought_by = p_added and it.household_id = private.current_household_id()
			and added.id = p_added and added.guest_id is null
			and a.id = p_answer and a.plan_id = added.plan_id and a.guest_id is not null
			and not a.declined;
	-- Seen there under the name that goes away.
	update public.move_helper_part hp set here_at = had.here_at
		from public.move_helper_part had
		join public.move_helper added on added.id = had.helper_id and added.guest_id is null
		where had.helper_id = p_added and had.household_id = private.current_household_id()
			and hp.helper_id = p_answer and hp.part_id = had.part_id and hp.day = had.day
			and hp.here_at is null and had.here_at is not null;
	-- What they paid for is theirs still.
	update public.move_cost c set payer_helper = p_answer
		where c.payer_helper = p_added and c.household_id = private.current_household_id()
			and exists (
				select 1 from public.move_helper a
				where a.id = p_answer and a.plan_id = c.plan_id and a.guest_id is not null
			);
	delete from public.move_helper h
	where h.id = p_added and h.guest_id is null
		and h.household_id = private.current_household_id()
		and exists (
			select 1 from public.move_helper a
			where a.id = p_answer and a.plan_id = h.plan_id and a.guest_id is not null
		)
	returning * into v_added;
	if v_added.id is null then
		raise exception 'not_found' using errcode = 'P0002';
	end if;
	update public.move_helper set note = left(concat_ws(' ', note, v_added.note), 200)
	where id = p_answer and v_added.note is not null;
	-- What they have said themselves since counts before what was written down for them.
	update public.move_helper h set
		brings = (
			select coalesce(array_agg(distinct one), '{}') from unnest(h.brings || v_added.brings) one
		),
		brings_own = coalesce(h.brings_own, v_added.brings_own),
		food = coalesce(h.food, v_added.food)
	where h.id = p_answer and not h.declined;
end;
$$;

-- ---------------------------------------------------------------------------
-- Leaving the household, and the member's own data
-- ---------------------------------------------------------------------------

-- Same as before (20270101110042_move_lists.sql), plus what the move costs.
create or replace function private.detach_member(p_user_id uuid, p_household_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
	delete from public.finance_profile where user_id = p_user_id;
	delete from public.housing_queue where user_id = p_user_id and household_id = p_household_id;
	delete from public.listing_rating where user_id = p_user_id and household_id = p_household_id;
	-- What they thought of a home goes with them, and so do their questions.
	delete from public.listing_opinion where user_id = p_user_id and household_id = p_household_id;
	update public.listing_opinion set asked_by = null, asked_at = null
		where asked_by = p_user_id and household_id = p_household_id;
	delete from public.opinion_notice n
		using public.listing l
		where n.listing_id = l.id and l.household_id = p_household_id;
	-- The plan stays with the household. What was about the leaver's own old
	-- home goes with them; the rest of their tasks belong to nobody in particular.
	delete from public.move_task
		where home_of = p_user_id and household_id = p_household_id;
	update public.move_task set assignee_id = null
		where assignee_id = p_user_id and household_id = p_household_id;
	update public.move_item set assignee_id = null
		where assignee_id = p_user_id and household_id = p_household_id;
	-- What the leaver's old home costs is theirs; what they paid for the move stays in the sum.
	delete from public.move_cost
		where home_of = p_user_id and household_id = p_household_id;
	update public.move_cost set
		payer = case when payer = 'member' then null else payer end, payer_id = null,
		settled_at = case when payer = 'member' then null else settled_at end,
		updated_at = clock_timestamp()
		where payer_id = p_user_id and household_id = p_household_id;
	update public.move_cost set
		repaid_by = null, settled_at = coalesce(settled_at, now()), updated_at = clock_timestamp()
		where repaid_by = p_user_id and household_id = p_household_id;
	delete from public.move_cost_notice where user_id = p_user_id;
	delete from public.move_reminder where user_id = p_user_id;
	delete from public.alert a
		using public.listing l
		where a.listing_id = l.id and a.user_id = p_user_id and l.household_id = p_household_id;
	delete from public.reminder r
		using public.listing l
		where r.listing_id = l.id and r.user_id = p_user_id and l.household_id = p_household_id;
	update public.profile set
		household_id = null,
		left_household_name = (select name from public.household where id = p_household_id),
		left_household_reason = p_reason,
		left_household_at = now()
		where id = p_user_id and household_id = p_household_id;
end;
$$;

-- Same as before (20270102114007_move_recap.sql), plus "move_cost" under each moving plan.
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
	v_furniture jsonb := '[]';
	v_listings jsonb := '[]';
	v_move_plans jsonb := '[]';
	v_templates jsonb := '[]';
	v_share_links jsonb := '[]';
	v_shortlists jsonb := '[]';
	v_model_links jsonb := '[]';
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
				private.export_row(to_jsonb(f), v_user_id, array['household_id']) order by f.created_at, f.id
			), '[]')
		into v_furniture
		from public.furniture f
		where f.household_id = v_household_id;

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
					'listing_change', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(lc), v_user_id, array['household_id', 'listing_id']
								) order by lc.changed_at, lc.id
							), '[]')
						from public.listing_change lc
						where lc.listing_id = l.id and lc.household_id = v_household_id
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
					),
					-- What each member thinks of the home, which both can see.
					'listing_opinion', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(op), v_user_id,
									array['household_id', 'listing_id', 'noticed_at'],
									array['user_id', 'asked_by']
								) order by op.user_id = v_user_id desc, op.stage
							), '[]')
						from public.listing_opinion op
						where op.listing_id = l.id and op.household_id = v_household_id
							and num_nonnulls(op.answer, op.asked_at) > 0
					),
					'scam_flag', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(sf), v_user_id,
									array['household_id', 'listing_id'], array['created_by']
								) order by sf.created_at, sf.id
							), '[]')
						from public.scam_flag sf
						where sf.listing_id = l.id and sf.household_id = v_household_id
					),
					'signing_check', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(sc), v_user_id,
									array['household_id', 'listing_id'], array['updated_by']
								) order by sc.created_at, sc.step
							), '[]')
						from public.signing_check sc
						where sc.listing_id = l.id and sc.household_id = v_household_id
					),
					'viewing_check', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(vc), v_user_id,
									array['household_id', 'listing_id'], array['updated_by']
								) order by vc.created_at, vc.item
							), '[]')
						from public.viewing_check vc
						where vc.listing_id = l.id and vc.household_id = v_household_id
					),
					'plan_scale', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(ps), v_user_id, array['household_id', 'listing_id']
								) order by ps.plan_url
							), '[]')
						from public.plan_scale ps
						where ps.listing_id = l.id and ps.household_id = v_household_id
					),
					'furniture_place', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(fp), v_user_id, array['household_id', 'listing_id']
								) order by fp.plan_url, fp.furniture_id
							), '[]')
						from public.furniture_place fp
						where fp.listing_id = l.id and fp.household_id = v_household_id
					),
					'plan_rooms', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(pr), v_user_id, array['household_id', 'listing_id']
								) order by pr.plan_url
							), '[]')
						from public.plan_rooms pr
						where pr.listing_id = l.id and pr.household_id = v_household_id
					),
					'plan_correction', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(po), v_user_id, array['household_id', 'listing_id']
								) order by po.plan_url
							), '[]')
						from public.plan_correction po
						where po.listing_id = l.id and po.household_id = v_household_id
					),
					'plan_cleared', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(pc), v_user_id, array['household_id', 'listing_id']
								) order by pc.plan_url
							), '[]')
						from public.plan_cleared pc
						where pc.listing_id = l.id and pc.household_id = v_household_id
					),
					'plan_photo_no', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(pq), v_user_id, array['household_id', 'listing_id']
								) order by pq.plan_url, pq.kind, pq.x, pq.y
							), '[]')
						from public.plan_photo_no pq
						where pq.listing_id = l.id and pq.household_id = v_household_id
					),
					'plan_materials', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(pm), v_user_id, array['household_id', 'listing_id']
								) order by pm.plan_url
							), '[]')
						from public.plan_materials pm
						where pm.listing_id = l.id and pm.household_id = v_household_id
					),
					'plan_door', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(pd), v_user_id, array['household_id', 'listing_id'], array['updated_by']
								) order by pd.plan_url, pd.x, pd.y
							), '[]')
						from public.plan_door pd
						where pd.listing_id = l.id and pd.household_id = v_household_id
					),
					'plan_measure', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(pe), v_user_id, array['household_id', 'listing_id'], array['updated_by']
								) order by pe.created_at, pe.plan_url, pe.room
							), '[]')
						from public.plan_measure pe
						where pe.listing_id = l.id and pe.household_id = v_household_id
					),
					-- When and by whom; the picture itself is on the listing's page.
					'viewing_photo', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(vp), v_user_id,
									array['household_id', 'listing_id', 'path', 'small_path'],
									array['uploaded_by']
								) order by vp.created_at, vp.id
							), '[]')
						from public.viewing_photo vp
						where vp.listing_id = l.id and vp.household_id = v_household_id
							and vp.uploaded_at is not null
					),
					-- The inspection on moving in; the pictures are on its page.
					'move_in_inspection', (
						select private.export_row(
								to_jsonb(mi), v_user_id,
								array['household_id', 'listing_id'], array['created_by', 'updated_by']
							)
							|| jsonb_build_object(
								'inspection_room', (
									select coalesce(jsonb_agg(
											private.export_row(
												to_jsonb(ir), v_user_id,
												array['household_id', 'listing_id'], array['updated_by']
											) order by ir.position, ir.created_at, ir.id
										), '[]')
									from public.inspection_room ir
									where ir.listing_id = l.id and ir.household_id = v_household_id
								),
								'inspection_fault', (
									select coalesce(jsonb_agg(
											private.export_row(
												to_jsonb(f), v_user_id,
												array['household_id', 'listing_id'], array['created_by']
											) order by f.found_on, f.created_at, f.id
										), '[]')
									from public.inspection_fault f
									where f.listing_id = l.id and f.household_id = v_household_id
								),
								'inspection_photo', (
									select coalesce(jsonb_agg(
											private.export_row(
												to_jsonb(ip), v_user_id,
												array['household_id', 'listing_id', 'path', 'small_path'],
												array['uploaded_by']
											) order by ip.taken_at, ip.id
										), '[]')
									from public.inspection_photo ip
									where ip.listing_id = l.id and ip.household_id = v_household_id
										and ip.uploaded_at is not null
								)
							)
						from public.move_in_inspection mi
						where mi.listing_id = l.id and mi.household_id = v_household_id
					)
				)
				order by l.first_seen_at, l.id
			), '[]')
		into v_listings
		from public.listing l
		where l.household_id = v_household_id;

		-- The household's moving plans with their tasks (spec 7.19).
		select coalesce(jsonb_agg(
				private.export_row(to_jsonb(mp), v_user_id, array['household_id'], array['created_by'])
				|| jsonb_build_object(
					'move_task', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(mt), v_user_id,
									array['household_id', 'plan_id'], array['assignee_id', 'home_of', 'called_by', 'done_by']
								) order by mt.due_on, mt.id
							), '[]')
						from public.move_task mt
						where mt.plan_id = mp.id and mt.household_id = v_household_id
					),
					'move_contact', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(mk), v_user_id, array['household_id', 'plan_id']
								) order by mk.created_at, mk.id
							), '[]')
						from public.move_contact mk
						where mk.plan_id = mp.id and mk.household_id = v_household_id
					),
					'move_item', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(mi), v_user_id,
									array['household_id', 'plan_id'], array['assignee_id', 'done_by']
								) order by mi.list, mi.created_at, mi.id
							), '[]')
						from public.move_item mi
						where mi.plan_id = mp.id and mi.household_id = v_household_id
					),
					'moving_room', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(mr), v_user_id, array['household_id', 'plan_id']
								) order by mr.created_at, mr.letter
							), '[]')
						from public.moving_room mr
						where mr.plan_id = mp.id and mr.household_id = v_household_id
					),
					'moving_piece', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(mc), v_user_id,
									array['household_id', 'plan_id'], array['out_by', 'in_by']
								) order by mc.out_at, mc.furniture_id
							), '[]')
						from public.moving_piece mc
						where mc.plan_id = mp.id and mc.household_id = v_household_id
					),
					-- What friends are asked to help with, and who comes to what.
					'move_part', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(pt), v_user_id, array['household_id', 'plan_id']
								) order by pt.day, pt.starts_at nulls last, pt.created_at, pt.id
							), '[]')
						from public.move_part pt
						where pt.plan_id = mp.id and pt.household_id = v_household_id
					),
					'move_job', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(j), v_user_id, array['household_id', 'plan_id']
								) order by j.created_at, j.id
							), '[]')
						from public.move_job j
						where j.plan_id = mp.id and j.household_id = v_household_id
					),
					-- What they told friends is heavy.
					'move_heavy', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(hv), v_user_id, array['household_id', 'plan_id']
								) order by hv.created_at, hv.id
							), '[]')
						from public.move_heavy hv
						where hv.plan_id = mp.id and hv.household_id = v_household_id
					),
					'move_invite', (
						select jsonb_build_object(
								'open', i.open, 'opened_at', i.opened_at, 'show_times', i.show_times,
								'show_addresses', i.show_addresses, 'addresses_to', i.addresses_to,
								'show_names', i.show_names, 'keep_days', i.keep_days, 'asks', i.asks,
								'food_question', i.food_question, 'van_url', i.van_url,
								'photos', i.photos
							)
						from public.move_invite i
						where i.plan_id = mp.id and i.household_id = v_household_id
					),
					-- When and by whom; the picture itself is on the memories' page.
					'move_photo', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(ph), v_user_id,
									array[
										'household_id', 'plan_id', 'path', 'small_path', 'link_id', 'guest_id'
									],
									array['uploaded_by']
								) order by ph.created_at, ph.id
							), '[]')
						from public.move_photo ph
						where ph.plan_id = mp.id and ph.household_id = v_household_id
							and ph.uploaded_at is not null
					),
					-- The recap's link without its token.
					'move_recap', (
						select private.export_row(
								to_jsonb(rc), v_user_id, array['household_id', 'plan_id', 'token'],
								array['created_by']
							)
						from public.move_recap rc
						where rc.plan_id = mp.id and rc.household_id = v_household_id
					),
					'move_cost', (
						select coalesce(jsonb_agg(
							private.export_row(
								to_jsonb(mc), v_user_id, array['household_id', 'plan_id'],
								array['home_of', 'payer_id', 'repaid_by']
							) order by mc.created_at
						), '[]')
						from public.move_cost mc
						where mc.plan_id = mp.id and mc.household_id = v_household_id
					),
					'move_helper', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(mh), v_user_id,
									array['household_id', 'plan_id', 'guest_id'], array['created_by']
								)
								|| jsonb_build_object(
									'parts', (
										select coalesce(jsonb_agg(hp.part_id order by hp.part_id), '[]')
										from public.move_helper_part hp
										where hp.helper_id = mh.id and hp.household_id = v_household_id
									),
									'jobs', (
										select coalesce(jsonb_agg(hj.job_id order by hj.created_at, hj.job_id), '[]')
										from public.move_helper_job hj
										where hj.helper_id = mh.id and hj.household_id = v_household_id
									),
									-- When they came, and when they said they would if they were late.
									'day', (
										select coalesce(jsonb_object_agg(hp.part_id, jsonb_build_object(
												'here_at', hp.here_at, 'late_to', hp.late_to
											)), '{}')
										from public.move_helper_part hp
										where hp.helper_id = mh.id and hp.household_id = v_household_id
											and (hp.here_at is not null or hp.late_to is not null)
									),
									-- When they can, for those they come to only part of the time.
									'stays', (
										select coalesce(jsonb_object_agg(
												hp.part_id, private.stay_payload(hp.stays_from, hp.stays_until)
											), '{}')
										from public.move_helper_part hp
										where hp.helper_id = mh.id and hp.household_id = v_household_id
											and (hp.stays_from is not null or hp.stays_until is not null)
									)
								) order by mh.created_at, mh.id
							), '[]')
						from public.move_helper mh
						where mh.plan_id = mp.id and mh.household_id = v_household_id
					),
					-- Links for helpers without their token, and views as timestamps only.
					'helper_link', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(hl), v_user_id,
									array['household_id', 'plan_id', 'token'], array['created_by']
								)
								|| jsonb_build_object(
									'views', (
										select coalesce(jsonb_agg(v.viewed_at order by v.viewed_at), '[]')
										from public.helper_link_view v
										where v.helper_link_id = hl.id and v.household_id = v_household_id
									)
								) order by hl.created_at, hl.id
							), '[]')
						from public.helper_link hl
						where hl.plan_id = mp.id and hl.household_id = v_household_id
					),
					-- The pictures are on the boxes' page.
					'moving_box', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(mb), v_user_id,
									array['household_id', 'plan_id'], array['created_by', 'updated_by', 'out_by', 'in_by', 'done_by']
								)
								|| jsonb_build_object(
									'moving_box_photo', (
										select coalesce(jsonb_agg(
												private.export_row(
													to_jsonb(bp), v_user_id,
													array['household_id', 'plan_id', 'box_id', 'path', 'small_path'],
													array['uploaded_by']
												) order by bp.taken_at, bp.id
											), '[]')
										from public.moving_box_photo bp
										where bp.box_id = mb.id and bp.household_id = v_household_id
											and bp.uploaded_at is not null
									)
								) order by mb.number
							), '[]')
						from public.moving_box mb
						where mb.plan_id = mp.id and mb.household_id = v_household_id
					)
				) order by mp.created_at, mp.id
			), '[]')
		into v_move_plans
		from public.move_plan mp
		where mp.household_id = v_household_id;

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

		-- Shortlists without their token, and views as timestamps only.
		select coalesce(jsonb_agg(
				private.export_row(
					to_jsonb(s), v_user_id, array['household_id', 'token'], array['created_by']
				) || jsonb_build_object(
					'listing_ids', (
						select coalesce(jsonb_agg(sl.listing_id order by sl.position), '[]')
						from public.shortlist_listing sl
						where sl.shortlist_id = s.id and sl.household_id = v_household_id
					),
					'views', (
						select coalesce(jsonb_agg(v.viewed_at order by v.viewed_at), '[]')
						from public.shortlist_view v
						where v.shortlist_id = s.id and v.household_id = v_household_id
					)
				) order by s.created_at, s.id
			), '[]')
		into v_shortlists
		from public.shortlist s
		where s.household_id = v_household_id;

		-- Links to a home in 3D without their token, and views as timestamps only.
		select coalesce(jsonb_agg(
				private.export_row(
					to_jsonb(k), v_user_id, array['household_id', 'token', 'ratio'], array['created_by']
				) || jsonb_build_object(
					'views', (
						select coalesce(jsonb_agg(v.viewed_at order by v.viewed_at), '[]')
						from public.model_link_view v
						where v.model_link_id = k.id and v.household_id = v_household_id
					)
				) order by k.created_at, k.id
			), '[]')
		into v_model_links
		from public.model_link k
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
			'phone', v_profile.phone,
			'share_email', v_profile.share_email,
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
		-- The member's own photo for landlords, as base64.
		'member_photo', (
			select private.export_row(to_jsonb(mp), v_user_id, array['user_id', 'household_id'])
			from public.member_photo mp
			where mp.user_id = v_user_id and not mp.of_both
		),
		-- The household's photo of both members, whoever added it: it shows the user.
		'photo_of_both', (
			select private.export_row(to_jsonb(mp), v_user_id, array['household_id', 'of_both'], array['user_id'])
			from public.member_photo mp
			where mp.household_id = v_household_id and mp.of_both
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
		'listing_change_notice', (
			select coalesce(jsonb_agg(
					private.export_row(to_jsonb(n), v_user_id, array['user_id']) order by n.created_at, n.change_id
				), '[]')
			from public.listing_change_notice n
			where n.user_id = v_user_id
		),
		'queue_reminder', (
			select coalesce(jsonb_agg(
					private.export_row(to_jsonb(r), v_user_id, array['user_id']) order by r.created_at, r.id
				), '[]')
			from public.queue_reminder r
			where r.user_id = v_user_id
		),
		'move_reminder', (
			select coalesce(jsonb_agg(
					private.export_row(to_jsonb(r), v_user_id, array['user_id']) order by r.created_at, r.id
				), '[]')
			from public.move_reminder r
			where r.user_id = v_user_id
		),
		'digest', (
			select coalesce(jsonb_agg(
					private.export_row(to_jsonb(d), v_user_id, array['user_id']) order by d.created_at, d.id
				), '[]')
			from public.digest d
			where d.user_id = v_user_id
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
		'admin_action', (
			select coalesce(jsonb_agg(
					jsonb_build_object('action', l.action, 'created_at', l.created_at)
					order by l.created_at, l.id
				), '[]')
			from public.admin_action l
			where l.admin_id = v_user_id
		),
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
		'furniture', v_furniture,
		'listing', v_listings,
		'move_plan', v_move_plans,
		'message_template', v_templates,
		'share_link', v_share_links,
		'shortlist', v_shortlists,
		'model_link', v_model_links
	);
end;
$$;
