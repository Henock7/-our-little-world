-- =====================================================================
-- OUR LITTLE WORLD — base Supabase (à coller une fois dans SQL Editor → Run)
-- Chaque couple a son propre espace. Personne ne voit les données d'un autre couple.
-- =====================================================================

-- Couples et membres (2 personnes maximum par couple, 1 couple par personne)
create table if not exists public.couples (
  id uuid primary key default gen_random_uuid(),
  code text unique not null,
  created_at timestamptz not null default now()
);
create table if not exists public.members (
  couple_id uuid not null references public.couples(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (couple_id, user_id),
  unique (user_id)
);

-- Toutes les données de l'appli (messages, maison, souvenirs…) : un document JSON par chemin
create table if not exists public.docs (
  couple_id uuid not null references public.couples(id) on delete cascade,
  path text not null,
  coll text not null,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (couple_id, path)
);
create index if not exists docs_coll_idx on public.docs (couple_id, coll);
alter table public.docs replica identity full;

-- Est-ce que la personne connectée fait partie de ce couple ?
create or replace function public.is_member(c uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.members where couple_id = c and user_id = auth.uid());
$$;

alter table public.couples enable row level security;
alter table public.members enable row level security;
alter table public.docs enable row level security;

drop policy if exists couples_lecture on public.couples;
create policy couples_lecture on public.couples for select to authenticated using (public.is_member(id));
drop policy if exists members_lecture on public.members;
create policy members_lecture on public.members for select to authenticated using (public.is_member(couple_id));
drop policy if exists docs_couple on public.docs;
create policy docs_couple on public.docs for all to authenticated
  using (public.is_member(couple_id)) with check (public.is_member(couple_id));

-- Créer son couple (renvoie l'identifiant et le code à donner à l'autre)
create or replace function public.create_couple() returns json
language plpgsql security definer set search_path = public as $$
declare c uuid; k text; deja uuid;
begin
  if auth.uid() is null then raise exception 'Non connecté'; end if;
  select couple_id into deja from public.members where user_id = auth.uid();
  if deja is not null then
    return json_build_object('id', deja, 'code', (select code from public.couples where id = deja));
  end if;
  loop
    k := substr(translate(upper(md5(gen_random_uuid()::text || clock_timestamp()::text)), '01', ''), 1, 6);
    exit when length(k) = 6 and not exists (select 1 from public.couples where code = k);
  end loop;
  insert into public.couples(code) values (k) returning id into c;
  insert into public.members(couple_id, user_id) values (c, auth.uid());
  return json_build_object('id', c, 'code', k);
end $$;

-- Rejoindre un couple avec son code (2 personnes maximum)
create or replace function public.join_couple(p_code text) returns json
language plpgsql security definer set search_path = public as $$
declare c uuid; n int; deja uuid;
begin
  if auth.uid() is null then raise exception 'Non connecté'; end if;
  select id into c from public.couples where code = upper(trim(p_code)) for update;
  if c is null then raise exception 'Code inconnu'; end if;
  select couple_id into deja from public.members where user_id = auth.uid();
  if deja = c then return json_build_object('id', c, 'code', upper(trim(p_code))); end if;
  if deja is not null then raise exception 'Tu fais déjà partie d''un autre couple'; end if;
  select count(*) into n from public.members where couple_id = c;
  if n >= 2 then raise exception 'Ce couple est déjà complet'; end if;
  insert into public.members(couple_id, user_id) values (c, auth.uid());
  return json_build_object('id', c, 'code', upper(trim(p_code)));
end $$;

-- Mon couple (identifiant + code), ou rien
create or replace function public.mon_couple() returns json
language sql stable security definer set search_path = public as $$
  select json_build_object('id', m.couple_id, 'code', c.code)
  from public.members m join public.couples c on c.id = m.couple_id
  where m.user_id = auth.uid() limit 1;
$$;

-- Fusion profonde de JSON (objets fusionnés, le reste remplacé)
create or replace function public.jsonb_fusion(a jsonb, b jsonb) returns jsonb
language plpgsql immutable as $$
declare r jsonb; k text;
begin
  if a is null or jsonb_typeof(a) <> 'object' or jsonb_typeof(b) <> 'object' then return b; end if;
  r := a;
  for k in select jsonb_object_keys(b) loop
    r := jsonb_set(r, array[k], public.jsonb_fusion(a -> k, b -> k), true);
  end loop;
  return r;
end $$;

-- Mise à jour partielle d'un document existant (atomique, côté serveur)
create or replace function public.doc_update(p_couple uuid, p_path text, p_patch jsonb) returns void
language plpgsql security invoker set search_path = public as $$
begin
  update public.docs set data = public.jsonb_fusion(data, p_patch), updated_at = now()
  where couple_id = p_couple and path = p_path;
  if not found then raise exception 'Document absent' using errcode = 'P0002'; end if;
end $$;

-- Accès des personnes connectées aux tables (toujours filtré par les règles ci-dessus)
grant usage on schema public to authenticated;
grant select on public.couples, public.members to authenticated;
grant select, insert, update, delete on public.docs to authenticated;
revoke all on public.couples, public.members, public.docs from anon;

grant execute on function public.create_couple(), public.join_couple(text), public.mon_couple(), public.doc_update(uuid, text, jsonb), public.is_member(uuid) to authenticated;

-- Temps réel sur les données
do $$ begin
  alter publication supabase_realtime add table public.docs;
exception when duplicate_object then null; end $$;

-- Salon en direct (présence, « écrit… », dessin, câlins) : seuls les 2 membres du couple
drop policy if exists salon_lecture on realtime.messages;
create policy salon_lecture on realtime.messages for select to authenticated
  using (public.is_member((split_part(realtime.topic(), ':', 2))::uuid));
drop policy if exists salon_ecriture on realtime.messages;
create policy salon_ecriture on realtime.messages for insert to authenticated
  with check (public.is_member((split_part(realtime.topic(), ':', 2))::uuid));

-- Photos, vidéos, vocaux, dessins : un dossier privé par couple
insert into storage.buckets (id, name, public, file_size_limit)
values ('medias', 'medias', false, 52428800)
on conflict (id) do nothing;
drop policy if exists medias_lecture on storage.objects;
create policy medias_lecture on storage.objects for select to authenticated
  using (bucket_id = 'medias' and public.is_member(((storage.foldername(name))[1])::uuid));
drop policy if exists medias_envoi on storage.objects;
create policy medias_envoi on storage.objects for insert to authenticated
  with check (bucket_id = 'medias' and public.is_member(((storage.foldername(name))[1])::uuid));
drop policy if exists medias_suppression on storage.objects;
create policy medias_suppression on storage.objects for delete to authenticated
  using (bucket_id = 'medias' and public.is_member(((storage.foldername(name))[1])::uuid));
