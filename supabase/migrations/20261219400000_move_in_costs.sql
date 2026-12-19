-- Move-in cost per listing (spec 7.2, 7.5).
--
-- What moving into a home costs once: the first month's rent, the deposit,
-- moving help and other one-time costs. The deposit is read from the listing
-- text where it says so; otherwise the household's usual number of monthly
-- rents is used (default 0: first-hand rentals rarely ask for one). Moving
-- help and other one-time costs are household estimates. Computed on read;
-- nothing per listing is stored.
--
-- Additive only: the running app keeps working before and after.

alter table public.household
	add column move_in_deposit_months numeric(3, 1) not null default 0
		check (move_in_deposit_months between 0 and 12),
	add column move_in_moving_help integer not null default 5000
		check (move_in_moving_help between 0 and 1000000),
	add column move_in_other integer not null default 0
		check (move_in_other between 0 and 1000000);

comment on column public.household.move_in_deposit_months is
	'Deposit in monthly rents to assume when a listing does not say (spec 7.5).';
comment on column public.household.move_in_moving_help is
	'Estimated moving help (van, movers), SEK once.';
comment on column public.household.move_in_other is
	'Other one-time moving costs, e.g. move-out cleaning, SEK once.';

-- Members change them under Household; the existing update policy keeps
-- them to their own household.
grant update (move_in_deposit_months, move_in_moving_help, move_in_other)
	on public.household to authenticated;
