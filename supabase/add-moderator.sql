-- Makes you the moderator.
-- 1. First create your user in Supabase: Authentication > Users > Add user.
-- 2. Replace the email below with that same email, then press Run.
-- Do not save your real email in this file if your GitHub repository is public.

insert into public.moderators (user_id)
select id from auth.users where lower(email) = lower('you@example.com')
on conflict do nothing
returning 'Done: you are now the moderator' as result;

-- "No rows returned" means the email did not match, or you were already added.
