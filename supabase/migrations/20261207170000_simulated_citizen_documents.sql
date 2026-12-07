-- CIVITAS | Documentos fictícios de identificação da simulação.
-- Não são documentos oficiais e não têm validade fora do jogo.

begin;

create table public.character_documents (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.characters(profile_id) on delete cascade,
  document_type text not null check (
    document_type in ('national_identity', 'voter_registration')
  ),
  document_number text not null unique,
  issued_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (profile_id, document_type)
);

create or replace function public.issue_character_documents()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.character_documents (
    profile_id,
    document_type,
    document_number
  )
  values
    (
      new.profile_id,
      'national_identity',
      'SIM-CIN-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10))
    ),
    (
      new.profile_id,
      'voter_registration',
      'SIM-TSE-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10))
    )
  on conflict (profile_id, document_type) do nothing;

  return new;
end;
$$;

create trigger issue_character_documents_after_insert
after insert on public.characters
for each row execute function public.issue_character_documents();

insert into public.character_documents (
  profile_id,
  document_type,
  document_number
)
select
  c.profile_id,
  doc.document_type,
  doc.number_prefix || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10))
from public.characters c
cross join (
  values
    ('national_identity'::text, 'SIM-CIN-'::text),
    ('voter_registration'::text, 'SIM-TSE-'::text)
) as doc(document_type, number_prefix)
on conflict (profile_id, document_type) do nothing;

alter table public.character_documents enable row level security;

create policy "character_documents_read_own"
on public.character_documents for select to authenticated
using (profile_id = (select auth.uid()));

drop policy if exists "characters_read_authenticated" on public.characters;
create policy "characters_read_own"
on public.characters for select to authenticated
using (profile_id = (select auth.uid()));

grant select on public.character_documents to authenticated;

commit;
