-- =====================================================================
--  School Office (React version) - database setup for a NEW Supabase project
--
--  Use a separate, new Supabase project for this version. Do NOT run this
--  in the school's live project.
--
--  Supabase > SQL Editor > New query > paste ALL of this > Run.
--  Running it again later is safe.
--
--  The tables are the same as the original app's (supabase-setup.sql), so
--  backups and records move between the two apps without changes. The only
--  addition is STEP 5: the first person who registers becomes the owner.
-- =====================================================================

-- STEP 1: one table holds all school records (students, fees, attendance, ...)
create table if not exists public.docs (
  kind        text        not null,
  id          text        not null,
  data        jsonb,
  deleted     boolean     not null default false,
  rev         bigint      not null default 0,
  updated_at  timestamptz not null default now(),
  updated_by  text,
  primary key (kind, id)
);
create sequence if not exists public.docs_rev_seq;
create index if not exists docs_rev_idx on public.docs (rev);

create or replace function public.docs_bump() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.rev        := nextval('public.docs_rev_seq');
  new.updated_at := now();
  new.updated_by := coalesce(auth.jwt() ->> 'email', new.updated_by);
  return new;
end $$;
drop trigger if exists docs_bump on public.docs;
create trigger docs_bump before insert or update on public.docs
for each row execute function public.docs_bump();

-- STEP 2: only approved members can read or change anything
create table if not exists public.members (email text primary key);

create or replace function public.is_member() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.members m
                 where lower(m.email) = lower(coalesce(auth.jwt() ->> 'email', '')));
$$;

alter table public.docs    enable row level security;
alter table public.members enable row level security;

drop policy if exists "members use docs" on public.docs;
create policy "members use docs" on public.docs
  for all to authenticated using (public.is_member()) with check (public.is_member());

drop policy if exists "see own membership" on public.members;
create policy "see own membership" on public.members
  for select to authenticated using (lower(email) = lower(coalesce(auth.jwt() ->> 'email', '')));

revoke all on public.docs, public.members from anon;
grant select, insert, update, delete on public.docs to authenticated;
grant select on public.members to authenticated;

-- STEP 3: approving more people later (run one line per person):
--   insert into public.members (email) values ('teacher@example.com') on conflict do nothing;

-- STEP 4: safety net - the previous version of every changed record is kept
create table if not exists public.docs_history (
  hid          bigserial   primary key,
  kind         text        not null,
  id           text        not null,
  data         jsonb,
  deleted      boolean,
  rev          bigint,
  updated_at   timestamptz,
  updated_by   text,
  replaced_at  timestamptz not null default now(),
  replaced_by  text
);
create index if not exists docs_history_lookup on public.docs_history (kind, id, hid desc);
alter table public.docs_history enable row level security;
revoke all on public.docs_history from anon, authenticated;

create or replace function public.docs_keep_history() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.kind not in ('photo', 'log') then
    if tg_op = 'DELETE' or old.data is distinct from new.data or old.deleted is distinct from new.deleted then
      insert into public.docs_history (kind, id, data, deleted, rev, updated_at, updated_by, replaced_by)
      values (old.kind, old.id, old.data, old.deleted, old.rev, old.updated_at, old.updated_by,
              coalesce(auth.jwt() ->> 'email', current_user));
    end if;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;
drop trigger if exists docs_history_trg on public.docs;
create trigger docs_history_trg before update or delete on public.docs
for each row execute function public.docs_keep_history();

-- STEP 5: the FIRST account registered in the app becomes the owner (a member).
-- Everyone who registers after that sees "Waiting for approval" until added in STEP 3.
create or replace function public.first_user_is_owner() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.members) then
    insert into public.members (email) values (lower(new.email)) on conflict do nothing;
  end if;
  return new;
end $$;
drop trigger if exists first_user_is_owner on auth.users;
create trigger first_user_is_owner after insert on auth.users
for each row execute function public.first_user_is_owner();
