-- JSC #7032 scheduling poll: database setup
-- Paste this whole file into the Supabase SQL Editor and press Run.
-- It is safe to run again: it never deletes responses.
--
-- How access works
--   Participants (not signed in) cannot read or write any table. They can only
--   call three functions, and each one checks the private invite code first.
--   The moderator signs in, and must also be listed in the moderators table.

create schema if not exists private;

-- ---------------------------------------------------------------- tables

-- One row only: this project runs a single poll.
create table if not exists public.poll (
  id            int  primary key default 1 check (id = 1),
  member_count  int  not null default 6 check (member_count between 2 and 20),
  invite_code   text not null default replace(gen_random_uuid()::text, '-', '')
);

insert into public.poll (id) values (1)
on conflict (id) do nothing;

-- Availability is a list of slot numbers from 0 to 139, always in Pacific Time.
-- slot = day * 20 + half-hour, where day 0 is Monday and half-hour 0 is 8:00 AM.
create table if not exists public.responses (
  id              uuid primary key default gen_random_uuid(),
  name            text not null check (char_length(name) between 1 and 60),
  name_key        text generated always as (lower(name)) stored unique, -- one response per name
  time_zone       text not null check (time_zone in
                    ('America/Los_Angeles', 'America/Denver', 'America/Chicago')),
  weekly_slots    smallint[] not null,
  notes           text not null default '' check (char_length(notes) <= 1000),
  edit_token_hash text not null unique,  -- only a fingerprint of the edit link is kept
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create table if not exists public.moderators (
  user_id uuid primary key references auth.users (id) on delete cascade
);

-- ---------------------------------------------------------------- helpers

create or replace function private.is_moderator() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.moderators where user_id = (select auth.uid()));
$$;

create or replace function private.hash_token(p_token text) returns text
language sql immutable set search_path = '' as $$
  select encode(sha256(convert_to(p_token, 'UTF8')), 'hex');
$$;

-- Sorts, removes repeats, and rejects anything outside 0-139.
create or replace function private.clean_slots(p_slots int[]) returns smallint[]
language plpgsql immutable set search_path = '' as $$
begin
  if p_slots is null then return null; end if;
  if cardinality(p_slots) > 140
     or exists (select 1 from unnest(p_slots) s where s is null or s < 0 or s > 139) then
    raise exception 'bad_input';
  end if;
  return coalesce(
    (select array_agg(distinct s::smallint order by s::smallint) from unnest(p_slots) s),
    '{}');
end $$;

-- ---------------------------------------------------------------- participant functions

create or replace function public.get_poll(p_invite text) returns json
language sql stable security definer set search_path = '' as $$
  select json_build_object('member_count', member_count)
  from public.poll where invite_code = p_invite;
$$;

create or replace function public.get_my_response(p_invite text, p_edit_token text) returns json
language sql stable security definer set search_path = '' as $$
  select json_build_object(
    'name', r.name, 'time_zone', r.time_zone, 'weekly_slots', r.weekly_slots,
    'notes', r.notes, 'updated_at', r.updated_at)
  from public.responses r
  join public.poll p on p.invite_code = p_invite
  where r.edit_token_hash = private.hash_token(p_edit_token);
$$;

-- Creates a response, or updates the one that belongs to this edit token.
-- Sending the same thing twice is harmless: the second call updates the first.
create or replace function public.save_response(
  p_invite text, p_edit_token text, p_name text, p_time_zone text,
  p_weekly int[], p_notes text
) returns json
language plpgsql security definer set search_path = '' as $$
declare
  v_poll    public.poll;
  v_hash    text := private.hash_token(p_edit_token);
  v_name    text := trim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
  v_id      uuid;
  v_updated timestamptz;
begin
  -- Locking the poll row makes simultaneous submissions take turns,
  -- so the member limit cannot be exceeded.
  select * into v_poll from public.poll where invite_code = p_invite for update;
  if not found then raise exception 'invalid_invite'; end if;
  if p_edit_token is null or char_length(p_edit_token) not between 32 and 100
     or char_length(v_name) not between 1 and 60
     or char_length(coalesce(p_notes, '')) > 1000
     or p_weekly is null
     or p_time_zone is null
     or p_time_zone not in ('America/Los_Angeles', 'America/Denver', 'America/Chicago') then
    raise exception 'bad_input';
  end if;

  select id into v_id from public.responses where edit_token_hash = v_hash;

  if exists (select 1 from public.responses
             where name_key = lower(v_name) and id is distinct from v_id) then
    raise exception 'name_taken';
  end if;

  if v_id is null then
    if (select count(*) from public.responses) >= v_poll.member_count then
      raise exception 'poll_full';
    end if;
    insert into public.responses
      (name, time_zone, weekly_slots, notes, edit_token_hash)
    values
      (v_name, p_time_zone, private.clean_slots(p_weekly), trim(coalesce(p_notes, '')), v_hash)
    returning updated_at into v_updated;
  else
    update public.responses set
      name = v_name, time_zone = p_time_zone,
      weekly_slots = private.clean_slots(p_weekly),
      notes = trim(coalesce(p_notes, '')), updated_at = now()
    where id = v_id
    returning updated_at into v_updated;
  end if;

  return json_build_object('updated_at', v_updated);
end $$;

-- ---------------------------------------------------------------- moderator functions

-- Deletes every response. Optionally replaces the invite link too.
create or replace function public.reset_poll(p_new_invite boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_moderator() then raise exception 'not_moderator'; end if;
  delete from public.responses where id is not null;
  if p_new_invite then
    update public.poll set invite_code = replace(gen_random_uuid()::text, '-', '') where id = 1;
  end if;
end $$;

-- Gives one member a fresh edit link. Their old one stops working.
create or replace function public.replace_edit_token(p_response_id uuid, p_edit_token text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_moderator() then raise exception 'not_moderator'; end if;
  if p_edit_token is null or char_length(p_edit_token) not between 32 and 100 then
    raise exception 'bad_input';
  end if;
  update public.responses set edit_token_hash = private.hash_token(p_edit_token)
  where id = p_response_id;
  if not found then raise exception 'not_found'; end if;
end $$;

-- ---------------------------------------------------------------- access rules

alter table public.poll       enable row level security;
alter table public.responses  enable row level security;
alter table public.moderators enable row level security;  -- no policies: nobody reads it directly

revoke all on public.poll, public.responses, public.moderators from public, anon, authenticated;

grant select on public.poll to authenticated;
grant update (member_count) on public.poll to authenticated;
-- The edit link fingerprint is left out on purpose: not even the moderator's browser gets it.
grant select (id, name, time_zone, weekly_slots, notes,
              created_at, updated_at) on public.responses to authenticated;
grant delete on public.responses to authenticated;

drop policy if exists "moderator reads poll"       on public.poll;
drop policy if exists "moderator updates poll"     on public.poll;
drop policy if exists "moderator reads responses"  on public.responses;
drop policy if exists "moderator deletes responses" on public.responses;

create policy "moderator reads poll" on public.poll
  for select to authenticated using ((select private.is_moderator()));
create policy "moderator updates poll" on public.poll
  for update to authenticated using ((select private.is_moderator()))
  with check ((select private.is_moderator()));
create policy "moderator reads responses" on public.responses
  for select to authenticated using ((select private.is_moderator()));
create policy "moderator deletes responses" on public.responses
  for delete to authenticated using ((select private.is_moderator()));

revoke all on schema private from public, anon;
grant usage on schema private to authenticated;
revoke execute on all functions in schema private from public, anon, authenticated;
grant execute on function private.is_moderator() to authenticated;

revoke execute on function
  public.get_poll(text),
  public.get_my_response(text, text),
  public.save_response(text, text, text, text, int[], text),
  public.reset_poll(boolean),
  public.replace_edit_token(uuid, text)
from public, anon, authenticated;

grant execute on function
  public.get_poll(text),
  public.get_my_response(text, text),
  public.save_response(text, text, text, text, int[], text)
to anon, authenticated;

grant execute on function
  public.reset_poll(boolean),
  public.replace_edit_token(uuid, text)
to authenticated;
