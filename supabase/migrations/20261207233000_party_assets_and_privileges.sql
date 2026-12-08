-- CIVITAS | Leitura autenticada de partidos e arquivos públicos do registro.

begin;

grant select on public.parties to authenticated;

alter table public.parties
  add column if not exists logo_path text,
  add column if not exists statute_pdf_path text;

insert into storage.buckets (
  id, name, public, file_size_limit, allowed_mime_types
)
values (
  'civitas-party-assets',
  'civitas-party-assets',
  true,
  10485760,
  array['image/png', 'image/jpeg', 'image/webp', 'application/pdf']::text[]
)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

create or replace function public._can_manage_party_asset(
  p_object_name text,
  p_mime_type text
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    array_length(string_to_array(p_object_name, '/'), 1) = 3
    and exists (
      select 1
      from public.party_provisional_commission_members cm
      where cm.party_id::text = split_part(p_object_name, '/', 1)
        and cm.profile_id = (select auth.uid())
        and cm.commission_role = 'chair'
        and cm.active
    )
    and (
      (
        p_object_name ~ (
          '^' || split_part(p_object_name, '/', 1)
          || '/logo/[0-9a-f-]{36}[.](png|jpg|webp)$'
        )
        and p_mime_type in ('image/png', 'image/jpeg', 'image/webp')
      )
      or (
        p_object_name ~ (
          '^' || split_part(p_object_name, '/', 1)
          || '/statute/[0-9a-f-]{36}[.]pdf$'
        )
        and p_mime_type = 'application/pdf'
      )
    );
$$;

revoke all on function public._can_manage_party_asset(text, text)
from public, anon;
grant execute on function public._can_manage_party_asset(text, text)
to authenticated;

drop policy if exists "civitas_party_assets_public_read" on storage.objects;
create policy "civitas_party_assets_public_read"
on storage.objects for select to public
using (bucket_id = 'civitas-party-assets');

drop policy if exists "civitas_party_assets_chair_insert" on storage.objects;
create policy "civitas_party_assets_chair_insert"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'civitas-party-assets'
  and public._can_manage_party_asset(name, metadata->>'mimetype')
);

drop policy if exists "civitas_party_assets_chair_update" on storage.objects;
create policy "civitas_party_assets_chair_update"
on storage.objects for update to authenticated
using (
  bucket_id = 'civitas-party-assets'
  and public._can_manage_party_asset(name, metadata->>'mimetype')
)
with check (
  bucket_id = 'civitas-party-assets'
  and public._can_manage_party_asset(name, metadata->>'mimetype')
);

drop policy if exists "civitas_party_assets_chair_delete" on storage.objects;
create policy "civitas_party_assets_chair_delete"
on storage.objects for delete to authenticated
using (
  bucket_id = 'civitas-party-assets'
  and public._can_manage_party_asset(name, metadata->>'mimetype')
  and not exists (
    select 1
    from public.parties p
    where p.logo_path = storage.objects.name
       or p.statute_pdf_path = storage.objects.name
  )
);

create function public.submit_party_registration_package(
  p_party_id uuid,
  p_civil_registration_number text,
  p_civil_registration_source text,
  p_statute_source text,
  p_compliance_attestation text,
  p_logo_path text,
  p_statute_pdf_path text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
begin
  if v_actor is null then
    raise exception 'Autenticacao obrigatoria' using errcode = '42501';
  end if;
  if char_length(trim(coalesce(p_civil_registration_number, ''))) not between 2 and 120
    or coalesce(p_civil_registration_source, '') !~ '^https://'
    or (
      nullif(trim(coalesce(p_statute_source, '')), '') is not null
      and trim(p_statute_source) !~ '^https://'
    )
    or char_length(trim(coalesce(p_compliance_attestation, ''))) not between 50 and 2000 then
    raise exception 'Informe o registro civil, a fonte HTTPS e a declaracao constitucional';
  end if;
  if coalesce(p_logo_path, '') !~ (
      '^' || p_party_id::text || '/logo/[0-9a-f-]{36}[.](png|jpg|webp)$'
    )
    or coalesce(p_statute_pdf_path, '') !~ (
      '^' || p_party_id::text || '/statute/[0-9a-f-]{36}[.]pdf$'
    ) then
    raise exception 'Envie uma logo valida e o estatuto em PDF';
  end if;
  if not exists (
    select 1
    from storage.objects o
    where o.bucket_id = 'civitas-party-assets'
      and o.name = p_logo_path
      and o.metadata->>'mimetype' in ('image/png', 'image/jpeg', 'image/webp')
  ) or not exists (
    select 1
    from storage.objects o
    where o.bucket_id = 'civitas-party-assets'
      and o.name = p_statute_pdf_path
      and o.metadata->>'mimetype' = 'application/pdf'
  ) then
    raise exception 'Os arquivos da logo e do estatuto precisam estar carregados no armazenamento';
  end if;
  if not exists (
    select 1
    from public.party_provisional_commission_members cm
    where cm.party_id = p_party_id
      and cm.profile_id = v_actor
      and cm.commission_role = 'chair'
      and cm.active
  ) then
    raise exception 'Somente a presidencia da comissao provisoria pode protocolar esses documentos'
      using errcode = '42501';
  end if;

  update public.parties
  set civil_registration_number = trim(p_civil_registration_number),
      civil_registration_source = trim(p_civil_registration_source),
      statute_source = nullif(trim(coalesce(p_statute_source, '')), ''),
      constitutional_compliance_attestation = trim(p_compliance_attestation),
      logo_path = p_logo_path,
      statute_pdf_path = p_statute_pdf_path
  where id = p_party_id
    and registration_status in (
      'organizing', 'collecting_support', 'awaiting_review'
    );
  if not found then
    raise exception 'A organizacao nao esta em fase de registro';
  end if;

  insert into public.party_registration_events (
    party_id, event_type, actor_profile_id, details
  )
  values (
    p_party_id, 'registration_documents_submitted', v_actor,
    jsonb_build_object(
      'civil_registration_number', trim(p_civil_registration_number),
      'logo_uploaded', true,
      'statute_pdf_uploaded', true
    )
  );
end;
$$;

revoke all on function public.submit_party_registration_package(
  uuid, text, text, text, text, text, text
) from public, anon;
grant execute on function public.submit_party_registration_package(
  uuid, text, text, text, text, text, text
) to authenticated;

create or replace function public._require_party_assets_for_registration()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.registration_status = 'registered'
    and old.registration_status is distinct from new.registration_status then
    if not exists (
      select 1
      from storage.objects o
      where o.bucket_id = 'civitas-party-assets'
        and o.name = new.logo_path
        and o.metadata->>'mimetype' in ('image/png', 'image/jpeg', 'image/webp')
    ) or not exists (
      select 1
      from storage.objects o
      where o.bucket_id = 'civitas-party-assets'
        and o.name = new.statute_pdf_path
        and o.metadata->>'mimetype' = 'application/pdf'
    ) then
      raise exception 'O registro partidario exige uma logo e o estatuto em PDF';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists parties_require_assets_for_registration on public.parties;
create trigger parties_require_assets_for_registration
before update of registration_status on public.parties
for each row execute function public._require_party_assets_for_registration();

revoke all on function public._require_party_assets_for_registration()
from public, anon, authenticated;

commit;
