-- Monthly cost per listing and the rent-to-income check (spec 7.2, 7.5).
--
-- The household sets what the costs a rent leaves out usually come to
-- (electricity and heating per m², water, internet, other costs), and the
-- income multiple landlords ask for (usually 3: income at least three times
-- the rent). The app estimates each listing's monthly total from them and
-- compares the rent with the members' combined income from their finance
-- profiles. Both are computed on read; nothing per listing is stored.
--
-- Additive only: the running app keeps working before and after.

alter table public.household
	add column cost_electricity_per_m2 numeric(5, 1) not null default 7
		check (cost_electricity_per_m2 between 0 and 1000),
	add column cost_heating_per_m2 numeric(5, 1) not null default 10
		check (cost_heating_per_m2 between 0 and 1000),
	add column cost_water_month integer not null default 200
		check (cost_water_month between 0 and 100000),
	add column cost_internet_month integer not null default 350
		check (cost_internet_month between 0 and 100000),
	add column cost_other_month integer not null default 0
		check (cost_other_month between 0 and 100000),
	add column income_multiple numeric(3, 1) not null default 3
		check (income_multiple between 1 and 10);

comment on column public.household.cost_electricity_per_m2 is
	'Estimated household electricity, SEK per m² and month, when the rent leaves it out.';
comment on column public.household.cost_heating_per_m2 is
	'Estimated heating, SEK per m² and month, when the rent leaves it out.';
comment on column public.household.cost_water_month is
	'Estimated water, SEK per month, when the rent leaves it out.';
comment on column public.household.cost_internet_month is
	'Estimated internet, SEK per month, when the rent leaves it out.';
comment on column public.household.cost_other_month is
	'Other monthly costs to add to every home, e.g. home insurance or parking.';
comment on column public.household.income_multiple is
	'How many times the rent landlords ask the combined income to be (spec 7.5).';

-- Members change them under Household; the existing update policy keeps
-- them to their own household.
grant update (
	cost_electricity_per_m2, cost_heating_per_m2, cost_water_month, cost_internet_month,
	cost_other_month, income_multiple
) on public.household to authenticated;
