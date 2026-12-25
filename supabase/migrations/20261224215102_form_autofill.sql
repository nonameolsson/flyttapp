-- Filling in landlords' own application forms with an iPhone shortcut (spec
-- 7.20).
--
-- What such forms ask for and the app did not have is added to
-- finance_profile: the name as on an ID, the home address, the current
-- landlord and two contact persons. The landlord summary does not show them.
--
-- The shortcut runs outside the app and has no session, so each member can
-- make one key for it. Only the key's hash is stored; the key is shown once.
-- public.autofill_data() gives the server what the key's owner may fill in.
--
-- Safe to apply while the current app runs: nullable columns and a new table.
-- public.export_my_data() already exports every column of finance_profile, and
-- a key is a credential, left out like a device's push keys.

alter table public.finance_profile
	add column first_name text check (char_length(first_name) <= 100),
	add column last_name text check (char_length(last_name) <= 100),
	add column home_address text check (char_length(home_address) <= 200),
	add column home_postal_code text check (char_length(home_postal_code) <= 12),
	add column home_city text check (char_length(home_city) <= 100),
	add column current_landlord text check (char_length(current_landlord) <= 200),
	add column landlord_contact text check (char_length(landlord_contact) <= 200),
	add column employer_contact text check (char_length(employer_contact) <= 200),
	add constraint finance_profile_form_fields_check check (not private.has_personnummer(
		concat_ws(' ', first_name, last_name, home_address, home_postal_code, home_city,
			current_landlord, landlord_contact, employer_contact)
	));

grant insert (
	first_name, last_name, home_address, home_postal_code, home_city,
	current_landlord, landlord_contact, employer_contact
) on public.finance_profile to authenticated;
grant update (
	first_name, last_name, home_address, home_postal_code, home_city,
	current_landlord, landlord_contact, employer_contact
) on public.finance_profile to authenticated;

create table public.autofill_key (
	user_id uuid primary key references public.profile (id) on delete cascade,
	-- SHA-256 of the key, in hex. The key itself is never stored.
	key_hash text not null unique,
	created_at timestamptz not null default now(),
	last_used_at timestamptz
);

comment on table public.autofill_key is
	'One key per member for the shortcut that fills in application forms (spec 7.20).';

alter table public.autofill_key enable row level security;
revoke all on public.autofill_key from anon, authenticated;
grant select (user_id, created_at, last_used_at), delete on public.autofill_key to authenticated;

create policy "Members can see their own autofill key"
	on public.autofill_key for select to authenticated
	using (user_id = (select auth.uid()));

create policy "Members can remove their own autofill key"
	on public.autofill_key for delete to authenticated
	using (user_id = (select auth.uid()));

-- Makes a new key for the signed-in member and returns it, the only time it
-- can be read. An earlier key stops working.
create function public.create_autofill_key()
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
	-- 64 hex characters from two random UUIDs: 244 random bits.
	v_key text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
	v_hash text := encode(sha256(convert_to(v_key, 'UTF8')), 'hex');
begin
	if auth.uid() is null then
		raise exception 'not_authenticated' using errcode = '28000';
	end if;
	insert into public.autofill_key (user_id, key_hash)
	values (auth.uid(), v_hash)
	on conflict (user_id) do update
		set key_hash = excluded.key_hash, created_at = now(), last_used_at = null;
	return v_key;
end;
$$;

revoke all on function public.create_autofill_key() from public, anon;
grant execute on function public.create_autofill_key() to authenticated;

-- Server only (secret key): what the key's owner may fill in, or null for a
-- key that does not exist. Savings are left out: no form has asked for them.
create function public.autofill_data(p_key text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
	v_user_id uuid;
	v_household_id uuid;
begin
	update public.autofill_key
	set last_used_at = now()
	where key_hash = encode(sha256(convert_to(p_key, 'UTF8')), 'hex')
	returning user_id into v_user_id;
	if v_user_id is null then
		return null;
	end if;
	select household_id into v_household_id from public.profile where id = v_user_id;

	return jsonb_build_object(
		'language', (select language from public.profile where id = v_user_id),
		'household', (
			select jsonb_build_object(
				'adults', coalesce(h.adults::integer, (
					select count(*)::integer from public.profile p where p.household_id = h.id
				)),
				'children', h.children,
				'intro', h.summary_intro,
				'move_in', (
					select max(u.target_move_in)
					from public.user_preferences u
					join public.profile p on p.id = u.user_id
					where p.household_id = h.id
				)
			)
			from public.household h
			where h.id = v_household_id
		),
		-- The key's owner first, then the other member.
		'members', (
			select jsonb_agg(
				jsonb_build_object(
					'display_name', p.display_name,
					'email', p.email,
					'phone', p.phone,
					'first_name', f.first_name,
					'last_name', f.last_name,
					'home_address', f.home_address,
					'home_postal_code', f.home_postal_code,
					'home_city', f.home_city,
					'current_landlord', f.current_landlord,
					'landlord_contact', f.landlord_contact,
					'employer', f.employer,
					'employer_contact', f.employer_contact,
					'position', f.position,
					'employment_type', f.employment_type,
					'employment_start', f.employment_start,
					'monthly_income', f.monthly_income,
					'pets', f.pets,
					'smoking', f.smoking
				) order by p.id = v_user_id desc, p.created_at
			)
			from public.profile p
			left join public.finance_profile f
				on f.user_id = p.id and f.household_id = p.household_id
			where p.id = v_user_id
				or (v_household_id is not null and p.household_id = v_household_id)
		)
	);
end;
$$;

revoke all on function public.autofill_data(text) from public, anon, authenticated;
grant execute on function public.autofill_data(text) to service_role;
