-- What's new, per member (spec 7.16).
--
-- The newest changelog entry a member has seen was kept in each browser, so
-- reading it on the computer left the mark on the phone. It now belongs to
-- the account. Null until the member's app first says what it has seen.
--
-- Safe to apply while the current app runs: a nullable column and a grant.
-- The current app does not read the column.

alter table public.profile add column changelog_seen text
	constraint profile_changelog_seen_length check (char_length(changelog_seen) <= 300);

comment on column public.profile.changelog_seen is
	'The address of the newest changelog entry the member has seen, on any device (spec 7.16).';

grant update (changelog_seen) on public.profile to authenticated;
