-- OUR LITTLE WORLD — notifications (aucun secret dans ce script)
drop trigger if exists olw_notifier on public.docs;
drop function if exists public.olw_notifier();
create table if not exists public.push_subs (
  endpoint text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  couple_id uuid not null references public.couples(id) on delete cascade,
  sub jsonb not null,
  created_at timestamptz not null default now()
);
alter table public.push_subs enable row level security;
drop policy if exists push_soi on public.push_subs;
drop policy if exists push_lecture on public.push_subs;
create policy push_lecture on public.push_subs for select to authenticated using (public.is_member(couple_id));
drop policy if exists push_ajout on public.push_subs;
create policy push_ajout on public.push_subs for insert to authenticated with check (user_id = auth.uid() and public.is_member(couple_id));
drop policy if exists push_maj on public.push_subs;
create policy push_maj on public.push_subs for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid() and public.is_member(couple_id));
drop policy if exists push_suppr on public.push_subs;
create policy push_suppr on public.push_subs for delete to authenticated using (user_id = auth.uid());
grant select, insert, update, delete on public.push_subs to authenticated;
revoke all on public.push_subs from anon;
