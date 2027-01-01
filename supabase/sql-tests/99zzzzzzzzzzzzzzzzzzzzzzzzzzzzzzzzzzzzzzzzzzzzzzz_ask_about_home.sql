-- Tests for asking the other member about a home (spec 7.3, 7.4).
-- Olga and Otto share a household; Petra has one of her own. All data is made up.

\set ON_ERROR_STOP on
\set QUIET on

insert into auth.users (id, email) values
	('00000000-0000-0000-0000-00000000a401', 'olga@example.com'),
	('00000000-0000-0000-0000-00000000a402', 'otto@example.com'),
	('00000000-0000-0000-0000-00000000a403', 'petra@example.com');
insert into public.household (id, name) values
	('00000000-0000-0000-0000-00000000a4f1', 'Frågehemmet'),
	('00000000-0000-0000-0000-00000000a4f2', 'Ensamhemmet');
update public.profile set household_id = '00000000-0000-0000-0000-00000000a4f1', display_name = 'Olga'
	where id = '00000000-0000-0000-0000-00000000a401';
update public.profile set household_id = '00000000-0000-0000-0000-00000000a4f1', display_name = 'Otto'
	where id = '00000000-0000-0000-0000-00000000a402';
update public.profile set household_id = '00000000-0000-0000-0000-00000000a4f2', display_name = 'Petra'
	where id = '00000000-0000-0000-0000-00000000a403';
insert into public.listing (id, household_id, address) values
	('00000000-0000-0000-0000-00000000a4a1', '00000000-0000-0000-0000-00000000a4f1', 'Frågegatan 1'),
	('00000000-0000-0000-0000-00000000a4a2', '00000000-0000-0000-0000-00000000a4f2', 'Ensamgatan 2');

create function test.act_as(p_last text)
returns void
language sql
as $$
	select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000' || p_last || '"}', false);
$$;
grant execute on function test.act_as(text) to authenticated;

-- What a member would be told a minute later.
create function test.opinion_items(p_last text)
returns jsonb
language sql
as $$
	update public.listing_opinion set
		asked_at = asked_at - interval '1 minute', answered_at = answered_at - interval '1 minute';
	select coalesce((
		select r -> 'items' from jsonb_array_elements(public.pending_opinion_notices()) r
		where r ->> 'user_id' = '00000000-0000-0000-0000-00000000' || p_last
	), '[]'::jsonb);
$$;

-- Asked and taken back at once: nothing is left and nothing is sent.
select test.act_as('a401');
set role authenticated;
select public.ask_opinion('00000000-0000-0000-0000-00000000a4a1', 'see');
select public.take_back_question('00000000-0000-0000-0000-00000000a4a1', 'see');
reset role;
select test.assert(
	not exists (select 1 from public.opinion_notice)
		and not exists (select 1 from public.listing_opinion),
	'a question taken back at once leaves nothing and sends nothing'
);

-- Asked: only the other member is told, once it has settled.
set role authenticated;
select public.ask_opinion('00000000-0000-0000-0000-00000000a4a1', 'see');
select test.assert_raises('select * from public.opinion_notice', 'permission denied', 'members cannot read the queue');
select test.assert_raises('select public.pending_opinion_notices()', 'permission denied', 'members cannot read what is to be sent');
select test.assert_raises(
	$q$update public.listing_opinion set answer = 'yes', answered_at = now()$q$,
	'permission denied', 'a member cannot write the other member''s answer'
);
select test.assert_raises(
	$q$select public.ask_opinion('00000000-0000-0000-0000-00000000a4a1', 'move')$q$,
	'violates check constraint', 'an unknown stage is refused'
);
reset role;
set role service_role;
select test.assert(public.pending_opinion_notices() = '[]'::jsonb, 'a question waits while it can be taken back');
reset role;
select test.assert(
	(select jsonb_array_length(i) = 1 and i -> 0 ->> 'kind' = 'question' and i -> 0 ->> 'stage' = 'see'
			and i -> 0 ->> 'other_name' = 'Olga' and i -> 0 -> 'listing' ->> 'address' = 'Frågegatan 1'
		from test.opinion_items('a402') i),
	'the one who is asked is told, with who asks and about which home'
);
select test.assert(test.opinion_items('a401') = '[]'::jsonb, 'the one who asked is not told of the question');

insert into public.listing_hidden (listing_id, household_id)
	values ('00000000-0000-0000-0000-00000000a4a1', '00000000-0000-0000-0000-00000000a4f1');
select test.assert(test.opinion_items('a402') = '[]'::jsonb, 'a hidden home is left out');
delete from public.listing_hidden where listing_id = '00000000-0000-0000-0000-00000000a4a1';

-- Told; then taken back and asked again the same day: no second notice.
delete from public.opinion_notice;
set role authenticated;
select public.take_back_question('00000000-0000-0000-0000-00000000a4a1', 'see');
select test.assert(
	(select asked_at is null and answer is null from public.listing_opinion),
	'a question that was told of can be taken back too'
);
select public.ask_opinion('00000000-0000-0000-0000-00000000a4a1', 'see');
reset role;
select test.assert(not exists (select 1 from public.opinion_notice), 'asking twice within a day sends one notice');
update public.listing_opinion set noticed_at = now() - interval '25 hours';
set role authenticated;
select public.ask_opinion('00000000-0000-0000-0000-00000000a4a1', 'see');
reset role;
select test.assert((select count(*) = 1 from public.opinion_notice), 'asking again the day after sends one more');

-- The answer: the question is done with, and the one who asked is told once.
select test.act_as('a402');
set role authenticated;
select test.assert_raises(
	$q$select public.give_opinion('00000000-0000-0000-0000-00000000a4a1', 'see', 'perhaps')$q$,
	'violates check constraint', 'an unknown answer is refused'
);
select test.assert_raises(
	$q$select public.give_opinion('00000000-0000-0000-0000-00000000a4a1', 'see', 'no', '19811218-9876')$q$,
	'violates check constraint', 'a personal identity number is refused'
);
select public.give_opinion('00000000-0000-0000-0000-00000000a4a1', 'see', 'yes');
select public.give_opinion('00000000-0000-0000-0000-00000000a4a1', 'see', 'unsure', '  Mörkt kök ');
reset role;
select test.assert(
	(select count(*) = 1 and min(kind) = 'opinion'
			and min(user_id::text) = '00000000-0000-0000-0000-00000000a401'
		from public.opinion_notice),
	'an answer takes the question off the queue and tells the one who asked, once'
);
select test.assert(
	(select i -> 0 ->> 'answer' = 'unsure' and i -> 0 ->> 'words' = 'Mörkt kök' and i -> 0 ->> 'other_name' = 'Otto'
		from test.opinion_items('a401') i),
	'they are told of the answer as it stands'
);
delete from public.opinion_notice;
set role authenticated;
select public.give_opinion('00000000-0000-0000-0000-00000000a4a1', 'see', 'no');
select public.give_opinion('00000000-0000-0000-0000-00000000a4a1', 'offer', 'yes');
reset role;
select test.assert(
	not exists (select 1 from public.opinion_notice),
	'a changed answer, and one nobody asked for, tell nobody'
);
select test.assert(
	not exists (select 1 from public.listing_status where listing_id = '00000000-0000-0000-0000-00000000a4a1')
		and not exists (select 1 from public.listing_hidden where listing_id = '00000000-0000-0000-0000-00000000a4a1'),
	'an answer changes no status and hides nothing'
);

-- A new question at the same stage keeps the old answer.
select test.act_as('a401');
set role authenticated;
select public.ask_opinion('00000000-0000-0000-0000-00000000a4a1', 'see');
select test.assert(
	(select answer = 'no' and asked_at > answered_at from public.listing_opinion where stage = 'see'),
	'a new question clears no answer and is open'
);
select test.assert(
	(select jsonb_array_length(l -> 'listing_opinion') = 2
			and l -> 'listing_opinion' -> 0 ->> 'user_id' = 'other member'
			and not l -> 'listing_opinion' -> 0 ? 'noticed_at'
		from jsonb_array_elements(public.export_my_data() -> 'listing') l),
	'the data download has the opinions'
);
reset role;

-- A home that came to nothing is no longer asked about.
update public.opinion_notice set created_at = now();
insert into public.opinion_notice (listing_id, stage, user_id, kind) values
	('00000000-0000-0000-0000-00000000a4a1', 'see', '00000000-0000-0000-0000-00000000a402', 'question')
	on conflict do nothing;
select test.assert(jsonb_array_length(test.opinion_items('a402')) = 1, 'the question is there to send');
insert into public.listing_status (listing_id, household_id, status, changed_by) values
	('00000000-0000-0000-0000-00000000a4a1', '00000000-0000-0000-0000-00000000a4f1', 'rejected',
		'00000000-0000-0000-0000-00000000a401');
select test.assert(test.opinion_items('a402') = '[]'::jsonb, 'a home that came to nothing is left out');

-- Another household, and a member alone in one.
select test.act_as('a403');
set role authenticated;
select test.assert(not exists (select 1 from public.listing_opinion), 'another household reads nothing');
select test.assert_raises(
	$q$select public.ask_opinion('00000000-0000-0000-0000-00000000a4a1', 'see')$q$, 'not_found', 'nor asks'
);
select test.assert_raises(
	$q$select public.take_back_question('00000000-0000-0000-0000-00000000a4a1', 'see')$q$, 'not_found', 'nor takes back'
);
select test.assert_raises(
	$q$select public.give_opinion('00000000-0000-0000-0000-00000000a4a1', 'see', 'yes')$q$, 'not_found', 'nor answers'
);
select test.assert_raises(
	$q$select public.ask_opinion('00000000-0000-0000-0000-00000000a4a2', 'see')$q$,
	'no_other_member', 'a member alone has nobody to ask'
);
reset role;

insert into public.notification (user_id, kind, listing_id, title, body, url) values
	('00000000-0000-0000-0000-00000000a402', 'question', '00000000-0000-0000-0000-00000000a4a1', 'x', '', '/'),
	('00000000-0000-0000-0000-00000000a401', 'opinion', '00000000-0000-0000-0000-00000000a4a1', 'x', '', '/');

-- A member who leaves takes their answers and questions with them.
select private.detach_member(
	'00000000-0000-0000-0000-00000000a401', '00000000-0000-0000-0000-00000000a4f1', 'left'
);
select test.assert(
	(select count(*) = 2 and bool_and(asked_at is null) from public.listing_opinion)
		and not exists (select 1 from public.opinion_notice),
	'the one who stays keeps their answers, and is asked nothing by the one who left'
);

drop function test.opinion_items(text);
drop function test.act_as(text);
