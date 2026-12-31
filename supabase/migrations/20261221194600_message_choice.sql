-- The composer remembers each member's last message template and language
-- (spec 7.6): a member who always writes with "Med husdjur", or in English,
-- starts there on the next listing. Per member, as slider weights are.
-- Adds two nullable columns; the running app does not read them.

alter table public.user_preferences
	add column message_template_id uuid,
	add column message_language text check (message_language in ('sv', 'en'));

comment on column public.user_preferences.message_template_id is
	'The message template the member last copied or opened (spec 7.6). Null: the first template. '
	'No foreign key: a template that is gone, or one from a household the member left, is ignored by the app.';
comment on column public.user_preferences.message_language is
	'The language the member last wrote a message in (spec 7.6). Null: Swedish.';
