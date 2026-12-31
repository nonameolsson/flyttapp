-- Household electricity is estimated at 10 SEK per m² and month (spec 7.2).
--
-- The old default of 7 left out the grid fee: a two-room flat in Skåne costs
-- about 560 to 610 SEK a month with it, where 7 gave 420. Households still on
-- the old default follow; an estimate a household has changed stays.
--
-- Safe while the current app runs: it reads the value, whatever it is.

alter table public.household alter column cost_electricity_per_m2 set default 10;

update public.household set cost_electricity_per_m2 = 10 where cost_electricity_per_m2 = 7;
