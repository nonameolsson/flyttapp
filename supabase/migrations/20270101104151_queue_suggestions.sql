-- Suggested housing queues (issue #222, spec 7.14): which landlords in the
-- catalog have a queue of their own, where to join it, and which suggestions a
-- member does not want to see. A queue also says whether it needs no renewal or
-- whether nobody knows, which was the same empty field before.
--
-- Safe while the current app runs: new columns with defaults, a new function,
-- and admin_save_landlord() takes four more arguments that may be left out. Left
-- out, they change nothing, so a save from the running app keeps them.

-- ---------------------------------------------------------------------------
-- The catalog
-- ---------------------------------------------------------------------------

alter table public.landlord
	-- Whether time registered with the landlord decides who gets its homes.
	-- Null: nobody has checked, and the landlord is not suggested.
	add column has_queue boolean,
	-- The page where a member joins the queue; the website is used without one.
	add column queue_url text
		check (queue_url ~ '^https://[^\s]+$' and char_length(queue_url) <= 300),
	-- How often the place must be renewed or logged in to. Null: the
	-- landlord's page does not say.
	add column queue_renew_months smallint check (queue_renew_months between 1 and 36),
	-- Whether the landlord's page says that the queue costs money.
	add column queue_costs boolean not null default false;

comment on column public.landlord.has_queue is
	'Whether the landlord has a queue of its own (spec 7.14); null when not checked.';

-- Read by hand on each landlord's own site on 2027-01-01 (Telge on
-- 2026-12-24). Landlords whose pages did not say stay null. Those that take
-- only students (SSSB, SBS) also do, and so does Sveafastigheter, whose queue
-- counts in two of its towns only.
update public.landlord l
set has_queue = true, queue_url = v.url
from (values
	('simrishamns_bostader', 'https://www.simrishamnsbostader.se/artikel/att-soka-bostad'),
	('stangastaden', 'https://www.stangastaden.se/sokledigt/sa-soker-du-bostad/kopoang/'),
	('balder', 'https://www.balder.se/bostadsko'),
	-- Says it has no traditional queue, but the time registered decides.
	('heimstaden', 'https://mitt.heimstaden.com/mina-sidor/registreringstyp'),
	('botrygg', 'https://www.botrygg.se/uthyrning/'),
	('k2a', 'https://k2a.se/bo-hos-oss/stall-dig-i-var-ko/'),
	('byggvesta', 'https://minasidor.byggvesta.se/signin'),
	('derome_fastighet', 'https://minasidor.deromefastighet.se/mina-sidor/registrering-sokande'),
	('skb', 'https://www.skb.org/om-oss/foreningen/medlemskap/'),
	('bostadsformedlingen_stockholm', 'https://bostad.stockholm.se/minasidor/login/registrera/valj/'),
	('telge_bostader', 'https://www.telge.se/bostader/bli-hyresgast/var-bostadsko/'),
	('sollentunahem', 'https://minasidor.sollentunahem.se/')
) as v (id, url)
where l.id = v.id;

-- Simrishamns Bostäder asks for a login every calendar year, which a renewal
-- within 12 months always meets.
update public.landlord l
set queue_renew_months = v.months
from (values
	('heimstaden', 6),
	('simrishamns_bostader', 12),
	('stangastaden', 12),
	('k2a', 12),
	('byggvesta', 12),
	('derome_fastighet', 12),
	('sollentunahem', 24)
) as v (id, months)
where l.id = v.id;

update public.landlord
set queue_costs = true
where id in ('skb', 'bostadsformedlingen_stockholm');

-- Choose freely among applicants, or let through someone else's queue (MKB:
-- Boplats Syd; Stena: its own queue is for its tenants only).
update public.landlord
set has_queue = false
where id in (
	'victoriahem', 'trianon', 'stadsbostader', 'sbf_bostad', 'lundbergs_fastigheter',
	'mkb_fastighets_ab', 'stena_fastigheter'
);

-- Same as before (20261221205019_admin_action_log.sql), plus the queue.
-- p_queue is 'yes', 'no' or 'unknown'; null leaves the queue as it is.
drop function public.admin_save_landlord(text, text, text, text, boolean, text);

create function public.admin_save_landlord(
	p_id text,
	p_name text,
	p_municipality text,
	p_website text,
	p_new boolean,
	p_vacancy_url text default null,
	p_queue text default null,
	p_queue_url text default null,
	p_queue_renew_months integer default null,
	p_queue_costs boolean default false
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
	perform private.require_admin();
	perform private.save_landlord(p_id, p_name, p_municipality, p_website, p_new, p_vacancy_url);
	if p_queue is not null then
		if p_queue not in ('yes', 'no', 'unknown') then
			raise exception 'invalid_queue' using errcode = '22023';
		end if;
		update public.landlord
		set has_queue = case p_queue when 'yes' then true when 'no' then false end,
			queue_url = case when p_queue = 'yes' then nullif(btrim(coalesce(p_queue_url, '')), '') end,
			queue_renew_months = case when p_queue = 'yes' then p_queue_renew_months end,
			queue_costs = p_queue = 'yes' and coalesce(p_queue_costs, false)
		where id = p_id;
	end if;
	perform private.log_admin_action(
		case when p_new then 'add_landlord' else 'update_landlord' end, p_id
	);
end;
$$;

revoke all on function public.admin_save_landlord(text, text, text, text, boolean, text, text, text, integer, boolean)
	from public, anon;
grant execute on function public.admin_save_landlord(text, text, text, text, boolean, text, text, text, integer, boolean)
	to authenticated;

-- ---------------------------------------------------------------------------
-- What a member does not want suggested
-- ---------------------------------------------------------------------------

-- On the preferences, so it is the member's own, follows them between
-- households and is already in export_my_data().
alter table public.user_preferences
	add column hidden_queue_suggestions text[] not null default '{}'
		check (cardinality(hidden_queue_suggestions) <= 500);

comment on column public.user_preferences.hidden_queue_suggestions is
	'Landlords whose queue the member does not want suggested (spec 7.14).';

-- One landlord at a time, so that two quick taps cannot undo each other. Runs
-- as the member: row-level security lets them change only their own row.
create function public.set_queue_suggestion_hidden(p_landlord text, p_hidden boolean)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
	if p_hidden and not exists (select 1 from public.landlord where id = p_landlord) then
		raise exception 'not_found' using errcode = 'P0002';
	end if;
	update public.user_preferences
	set hidden_queue_suggestions = case
		when p_hidden then array_append(array_remove(hidden_queue_suggestions, p_landlord), p_landlord)
		else array_remove(hidden_queue_suggestions, p_landlord)
	end
	where user_id = (select auth.uid());
end;
$$;

revoke all on function public.set_queue_suggestion_hidden(text, boolean) from public, anon;
grant execute on function public.set_queue_suggestion_hidden(text, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- No renewal needed, or not known
-- ---------------------------------------------------------------------------

-- renew_every_months is null in both cases, and the page said "no renewal
-- needed" of a queue nobody had checked. An interval always wins over this.
alter table public.housing_queue
	add column never_renew boolean not null default false;

comment on column public.housing_queue.never_renew is
	'The member knows that the queue needs no renewal; false without an interval means not known.';

-- The form said that an empty field means no renewal, so that is what was meant.
update public.housing_queue set never_renew = true where renew_every_months is null;

grant insert (never_renew), update (never_renew) on public.housing_queue to authenticated;

-- Same as before (20261219550000_housing_queues.sql), plus never_renew: the
-- app that runs while this is applied sets an interval without knowing it.
create or replace function private.check_housing_queue()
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
	new.never_renew := new.never_renew and new.renew_every_months is null;
	new.updated_at := now();
	return new;
end;
$$;
