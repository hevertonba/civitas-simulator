-- CIVITAS | Fluxos partidarios e controles transacionais eleitorais.
-- Regras historicas com parametros ainda nao validados ficam bloqueadas,
-- em vez de assumir limiares ou prazos sem fonte legal.

begin;

alter table public.parties
  add column registration_status text;

update public.parties
set registration_status = case
  when is_active then 'registered'
  else 'suspended'
end
where registration_status is null;

alter table public.parties
  alter column registration_status set default 'organizing',
  alter column registration_status set not null,
  add column civil_registration_number text,
  add column civil_registration_source text,
  add column statute_source text,
  add column constitutional_compliance_attestation text,
  add constraint parties_registration_status_check
    check (registration_status in (
      'organizing',
      'collecting_support',
      'awaiting_review',
      'registered',
      'denied',
      'suspended'
    ));

create table public.party_registration_rules (
  id boolean primary key default true check (id),
  minimum_organizers integer,
  minimum_support_signatures integer,
  minimum_supported_states integer,
  legal_basis text,
  source_url text,
  effective_from date,
  configured_by uuid references public.profiles(id),
  configured_at timestamptz,
  check (minimum_organizers is null or minimum_organizers > 0),
  check (minimum_support_signatures is null or minimum_support_signatures > 0),
  check (minimum_supported_states is null or minimum_supported_states between 1 and 27),
  check (
    (minimum_organizers is null
      and minimum_support_signatures is null
      and minimum_supported_states is null
      and legal_basis is null)
    or
    (minimum_organizers is not null
      and minimum_support_signatures is not null
      and minimum_supported_states is not null
      and char_length(trim(legal_basis)) >= 8)
  )
);

insert into public.party_registration_rules (id)
values (true)
on conflict (id) do nothing;

create table public.party_provisional_commission_members (
  party_id uuid not null references public.parties(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  commission_role text not null check (commission_role in ('chair', 'member')),
  added_by uuid not null references public.profiles(id),
  active boolean not null default true,
  added_at timestamptz not null default now(),
  primary key (party_id, profile_id)
);

create unique index party_one_active_commission_chair
on public.party_provisional_commission_members (party_id)
where active and commission_role = 'chair';

create table public.party_support_signatures (
  party_id uuid not null references public.parties(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  state_code char(2) not null,
  signed_at timestamptz not null default now(),
  primary key (party_id, profile_id)
);

create index party_support_signatures_state_idx
on public.party_support_signatures (party_id, state_code);

create table public.party_registration_decisions (
  id uuid primary key default gen_random_uuid(),
  party_id uuid not null references public.parties(id),
  decision text not null check (decision in ('approved', 'denied')),
  reason text not null check (char_length(trim(reason)) between 10 and 2000),
  legal_basis text not null check (char_length(trim(legal_basis)) between 8 and 1000),
  reviewed_by uuid not null references public.profiles(id),
  reviewed_at timestamptz not null default now()
);

create table public.election_candidate_reviews (
  id uuid primary key default gen_random_uuid(),
  candidate_id uuid not null references public.election_candidates(id) on delete cascade,
  decision text not null check (decision in ('approved', 'denied')),
  reason text not null check (char_length(trim(reason)) between 10 and 2000),
  legal_basis text not null check (char_length(trim(legal_basis)) between 8 and 1000),
  reviewed_by uuid not null references public.profiles(id),
  reviewed_at timestamptz not null default now()
);

alter table public.election_candidates
  add column review_status text;

update public.election_candidates
set review_status = case when is_eligible then 'approved' else 'denied' end
where review_status is null;

alter table public.election_candidates
  alter column review_status set default 'pending',
  alter column review_status set not null,
  add constraint election_candidates_review_status_check
    check (review_status in ('pending', 'approved', 'denied'));

alter table public.elections
  add column state_code char(2),
  add column municipality text,
  add column current_round smallint not null default 1
    check (current_round between 1 and 2);

alter table public.election_ballots
  add column round_number smallint not null default 1
    check (round_number between 1 and 2);

alter table public.election_ballots
  drop constraint if exists election_ballots_election_id_voter_profile_id_key;

alter table public.election_ballots
  add constraint election_ballots_one_vote_per_round
    unique (election_id, round_number, voter_profile_id);

create table public.election_process_events (
  id bigint generated always as identity primary key,
  election_id uuid not null references public.elections(id) on delete cascade,
  event_type text not null,
  previous_status public.election_status,
  new_status public.election_status,
  actor_profile_id uuid references public.profiles(id),
  turn_id uuid references public.turns(id),
  details jsonb not null default '{}'::jsonb
    check (jsonb_typeof(details) = 'object'),
  occurred_at timestamptz not null default now(),
  occurred_at_rpg timestamptz not null default public.current_simulated_at()
);

create index election_process_events_history_idx
on public.election_process_events (election_id, occurred_at);

create table public.party_registration_events (
  id bigint generated always as identity primary key,
  party_id uuid not null references public.parties(id) on delete cascade,
  event_type text not null,
  actor_profile_id uuid references public.profiles(id),
  details jsonb not null default '{}'::jsonb
    check (jsonb_typeof(details) = 'object'),
  occurred_at timestamptz not null default now(),
  occurred_at_rpg timestamptz not null default public.current_simulated_at()
);

create index party_registration_events_history_idx
on public.party_registration_events (party_id, occurred_at);

create table public.electoral_tribunal_seats (
  seat_code text primary key,
  seat_category text not null check (
    seat_category in ('supreme_court', 'superior_court', 'jurist')
  ),
  seat_number smallint not null,
  selection_method text not null check (
    selection_method in ('secret_court_election', 'presidential_appointment')
  ),
  constitutional_basis text not null,
  profile_id uuid unique references public.profiles(id),
  term_start_turn integer references public.turns(turn_number),
  term_end_turn integer references public.turns(turn_number),
  check (
    (seat_category in ('supreme_court', 'superior_court')
      and selection_method = 'secret_court_election')
    or (seat_category = 'jurist'
      and selection_method = 'presidential_appointment')
  ),
  check (
    (profile_id is null and term_start_turn is null and term_end_turn is null)
    or (profile_id is not null and term_start_turn is not null
      and term_end_turn is not null
      and term_end_turn >= term_start_turn)
  ),
  unique (seat_category, seat_number)
);

insert into public.electoral_tribunal_seats (
  seat_code, seat_category, seat_number, selection_method, constitutional_basis
)
values
  ('stf_1', 'supreme_court', 1, 'secret_court_election', 'Constituicao Federal de 1988, art. 119, I, a'),
  ('stf_2', 'supreme_court', 2, 'secret_court_election', 'Constituicao Federal de 1988, art. 119, I, a'),
  ('stf_3', 'supreme_court', 3, 'secret_court_election', 'Constituicao Federal de 1988, art. 119, I, a'),
  ('stj_1', 'superior_court', 1, 'secret_court_election', 'Constituicao Federal de 1988, art. 119, I, b'),
  ('stj_2', 'superior_court', 2, 'secret_court_election', 'Constituicao Federal de 1988, art. 119, I, b'),
  ('jurist_1', 'jurist', 1, 'presidential_appointment', 'Constituicao Federal de 1988, art. 119, II'),
  ('jurist_2', 'jurist', 2, 'presidential_appointment', 'Constituicao Federal de 1988, art. 119, II')
on conflict (seat_code) do nothing;

alter table public.party_registration_rules enable row level security;
alter table public.party_provisional_commission_members enable row level security;
alter table public.party_support_signatures enable row level security;
alter table public.party_registration_decisions enable row level security;
alter table public.election_candidate_reviews enable row level security;
alter table public.election_process_events enable row level security;
alter table public.party_registration_events enable row level security;
alter table public.electoral_tribunal_seats enable row level security;

create policy "party_registration_rules_read_authenticated"
on public.party_registration_rules for select to authenticated using (true);

create policy "party_commissions_read_authenticated"
on public.party_provisional_commission_members for select to authenticated using (true);

create policy "party_decisions_read_authenticated"
on public.party_registration_decisions for select to authenticated using (true);

create policy "candidate_reviews_read_authenticated"
on public.election_candidate_reviews for select to authenticated using (true);

create policy "election_process_events_read_public"
on public.election_process_events for select to anon, authenticated using (true);

create policy "party_registration_events_read_authenticated"
on public.party_registration_events for select to authenticated using (true);

create policy "electoral_tribunal_seats_read_public"
on public.electoral_tribunal_seats for select to anon, authenticated using (true);

create policy "party_support_signatures_read_own_or_admin"
on public.party_support_signatures for select to authenticated
using (
  profile_id = (select auth.uid())
  or (select public.is_platform_admin())
);

grant select on public.party_registration_rules,
  public.party_provisional_commission_members,
  public.party_registration_decisions,
  public.election_candidate_reviews,
  public.election_process_events,
  public.party_registration_events,
  public.electoral_tribunal_seats to anon, authenticated;
grant select on public.party_support_signatures to authenticated;

revoke insert, update, delete on public.parties,
  public.party_memberships,
  public.party_provisional_commission_members,
  public.party_support_signatures,
  public.party_registration_decisions,
  public.election_candidates,
  public.election_candidate_reviews,
  public.election_ballots,
  public.election_process_events,
  public.party_registration_events,
  public.electoral_tribunal_seats
from anon, authenticated;

drop policy if exists "parties_insert_by_founder" on public.parties;
drop policy if exists "parties_update_by_founder" on public.parties;
drop policy if exists "party_memberships_join_self" on public.party_memberships;
drop policy if exists "candidates_register_self" on public.election_candidates;
drop policy if exists "ballots_cast_self" on public.election_ballots;

create or replace function public._record_election_status_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_turn_id uuid;
begin
  if tg_op = 'INSERT' then
    select ns.current_turn_id into v_turn_id
    from public.national_state ns
    where ns.id = 1;

    insert into public.election_process_events (
      election_id, event_type, new_status, actor_profile_id, turn_id
    )
    values (
      new.id, 'election_created', new.status, (select auth.uid()), v_turn_id
    );
    return new;
  end if;

  if new.status is distinct from old.status then
    select ns.current_turn_id into v_turn_id
    from public.national_state ns
    where ns.id = 1;

    insert into public.election_process_events (
      election_id, event_type, previous_status, new_status,
      actor_profile_id, turn_id
    )
    values (
      new.id, 'status_changed', old.status, new.status,
      (select auth.uid()), v_turn_id
    );
  end if;

  return new;
end;
$$;

revoke all on function public._record_election_status_change()
from public, anon, authenticated;

create trigger election_status_audit
after insert or update of status on public.elections
for each row execute function public._record_election_status_change();

create or replace function public.configure_party_registration_rules(
  p_minimum_organizers integer,
  p_minimum_support_signatures integer,
  p_minimum_supported_states integer,
  p_legal_basis text,
  p_source_url text,
  p_effective_from date
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_platform_admin() then
    raise exception 'Somente administradores podem configurar requisitos legais'
      using errcode = '42501';
  end if;

  if p_minimum_organizers is null or p_minimum_organizers <= 0
    or p_minimum_support_signatures is null or p_minimum_support_signatures <= 0
    or p_minimum_supported_states is null
    or p_minimum_supported_states not between 1 and 27
    or char_length(trim(coalesce(p_legal_basis, ''))) < 8
    or coalesce(p_source_url, '') !~ '^https://'
    or p_effective_from is null then
    raise exception 'Informe limites positivos e a fonte legal historica verificavel';
  end if;

  insert into public.party_registration_rules (
    id, minimum_organizers, minimum_support_signatures,
    minimum_supported_states, legal_basis, source_url,
    effective_from, configured_by, configured_at
  )
  values (
    true, p_minimum_organizers, p_minimum_support_signatures,
    p_minimum_supported_states, trim(p_legal_basis), trim(p_source_url),
    p_effective_from, (select auth.uid()), statement_timestamp()
  )
  on conflict (id) do update
  set minimum_organizers = excluded.minimum_organizers,
      minimum_support_signatures = excluded.minimum_support_signatures,
      minimum_supported_states = excluded.minimum_supported_states,
      legal_basis = excluded.legal_basis,
      source_url = excluded.source_url,
      effective_from = excluded.effective_from,
      configured_by = excluded.configured_by,
      configured_at = excluded.configured_at;
end;
$$;

revoke all on function public.configure_party_registration_rules(
  integer, integer, integer, text, text, date
) from public, anon;
grant execute on function public.configure_party_registration_rules(
  integer, integer, integer, text, text, date
) to authenticated;

create or replace function public.create_party(
  p_name text,
  p_acronym text,
  p_ideology text,
  p_description text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_party_id uuid;
begin
  if v_actor is null then
    raise exception 'Autenticacao obrigatoria' using errcode = '42501';
  end if;
  if char_length(trim(coalesce(p_name, ''))) not between 3 and 100
    or char_length(trim(coalesce(p_acronym, ''))) not between 2 and 12
    or char_length(trim(coalesce(p_ideology, ''))) not between 2 and 80
    or char_length(trim(coalesce(p_description, ''))) not between 10 and 1000 then
    raise exception 'Confira nome, sigla, ideologia e descricao do partido';
  end if;
  if not exists (
    select 1
    from public.characters c
    join public.character_documents d
      on d.profile_id = c.profile_id
     and d.document_type = 'voter_registration'
    where c.profile_id = v_actor
  ) then
    raise exception 'Crie um personagem com titulo eleitoral antes de organizar um partido';
  end if;
  if exists (
    select 1 from public.party_memberships pm
    where pm.profile_id = v_actor and pm.left_at is null
  ) then
    raise exception 'Desfilie-se do partido atual antes de fundar outra organizacao';
  end if;

  insert into public.parties (
    name, acronym, ideology, description, founder_id,
    registration_status, is_active
  )
  values (
    trim(p_name), upper(trim(p_acronym)), trim(p_ideology),
    trim(p_description), v_actor, 'organizing', false
  )
  returning id into v_party_id;

  insert into public.party_provisional_commission_members (
    party_id, profile_id, commission_role, added_by
  )
  values (v_party_id, v_actor, 'chair', v_actor);

  insert into public.party_registration_events (
    party_id, event_type, actor_profile_id, details
  )
  values (
    v_party_id, 'organization_created', v_actor,
    jsonb_build_object('registration_status', 'organizing')
  );

  return v_party_id;
end;
$$;

revoke all on function public.create_party(text, text, text, text)
from public, anon;
grant execute on function public.create_party(text, text, text, text)
to authenticated;

create or replace function public.add_party_commission_member(
  p_party_id uuid,
  p_profile_id uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_status text;
begin
  if v_actor is null then
    raise exception 'Autenticacao obrigatoria' using errcode = '42501';
  end if;

  select p.registration_status into v_status
  from public.parties p
  where p.id = p_party_id
  for update;
  if not found or v_status not in ('organizing', 'collecting_support') then
    raise exception 'A comissao so pode ser formada durante a organizacao provisoria';
  end if;
  if not exists (
    select 1
    from public.party_provisional_commission_members cm
    where cm.party_id = p_party_id
      and cm.profile_id = v_actor
      and cm.commission_role = 'chair'
      and cm.active
  ) then
    raise exception 'Somente a presidencia da comissao provisoria pode incluir membros'
      using errcode = '42501';
  end if;
  if not exists (
    select 1
    from public.characters c
    join public.character_documents d
      on d.profile_id = c.profile_id
     and d.document_type = 'voter_registration'
    where c.profile_id = p_profile_id
  ) then
    raise exception 'O integrante precisa possuir personagem e titulo eleitoral';
  end if;

  insert into public.party_provisional_commission_members (
    party_id, profile_id, commission_role, added_by
  )
  values (p_party_id, p_profile_id, 'member', v_actor)
  on conflict (party_id, profile_id) do update
  set active = true;

  insert into public.party_registration_events (
    party_id, event_type, actor_profile_id, details
  )
  values (
    p_party_id, 'commission_member_added', v_actor,
    jsonb_build_object('profile_id', p_profile_id)
  );
end;
$$;

revoke all on function public.add_party_commission_member(uuid, uuid)
from public, anon;
grant execute on function public.add_party_commission_member(uuid, uuid)
to authenticated;

create or replace function public.sign_party_support(
  p_party_id uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_state_code char(2);
begin
  if v_actor is null then
    raise exception 'Autenticacao obrigatoria' using errcode = '42501';
  end if;

  select c.state_code into v_state_code
  from public.characters c
  join public.character_documents d
    on d.profile_id = c.profile_id
   and d.document_type = 'voter_registration'
  where c.profile_id = v_actor;
  if not found then
    raise exception 'E necessario possuir personagem e titulo eleitoral';
  end if;

  update public.parties
  set registration_status = 'collecting_support'
  where id = p_party_id
    and registration_status = 'organizing';

  if not exists (
    select 1 from public.parties p
    where p.id = p_party_id
      and p.registration_status in ('collecting_support', 'awaiting_review')
  ) then
    raise exception 'Este partido nao esta coletando apoiamentos';
  end if;

  insert into public.party_support_signatures (party_id, profile_id, state_code)
  values (p_party_id, v_actor, v_state_code);

  if exists (
    select 1
    from public.party_registration_rules r
    where r.id = true
      and r.minimum_organizers is not null
      and r.minimum_support_signatures is not null
      and r.minimum_supported_states is not null
      and r.effective_from <= public.current_simulated_at()::date
      and (
        select count(*)
        from public.party_provisional_commission_members cm
        where cm.party_id = p_party_id and cm.active
      ) >= r.minimum_organizers
      and (
        select count(*)
        from public.party_support_signatures s
        where s.party_id = p_party_id
      ) >= r.minimum_support_signatures
      and (
        select count(distinct s.state_code)
        from public.party_support_signatures s
        where s.party_id = p_party_id
      ) >= r.minimum_supported_states
  ) then
    update public.parties
    set registration_status = 'awaiting_review'
    where id = p_party_id
      and registration_status = 'collecting_support';
  end if;

  insert into public.party_registration_events (
    party_id, event_type, actor_profile_id, details
  )
  values (p_party_id, 'support_signature_added', v_actor, '{}'::jsonb);
end;
$$;

revoke all on function public.sign_party_support(uuid) from public, anon;
grant execute on function public.sign_party_support(uuid) to authenticated;

create or replace function public.submit_party_registration_documents(
  p_party_id uuid,
  p_civil_registration_number text,
  p_civil_registration_source text,
  p_statute_source text,
  p_compliance_attestation text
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
    or coalesce(p_statute_source, '') !~ '^https://'
    or char_length(trim(coalesce(p_compliance_attestation, ''))) not between 50 and 2000 then
    raise exception 'Informe o registro civil, links HTTPS e a declaracao constitucional';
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
      statute_source = trim(p_statute_source),
      constitutional_compliance_attestation = trim(p_compliance_attestation)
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
    jsonb_build_object('civil_registration_number', trim(p_civil_registration_number))
  );
end;
$$;

revoke all on function public.submit_party_registration_documents(
  uuid, text, text, text, text
) from public, anon;
grant execute on function public.submit_party_registration_documents(
  uuid, text, text, text, text
) to authenticated;

create or replace function public.review_party_registration(
  p_party_id uuid,
  p_decision text,
  p_reason text,
  p_legal_basis text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_rules public.party_registration_rules;
  v_organizers integer;
  v_signatures integer;
  v_states integer;
begin
  if v_actor is null then
    raise exception 'Autenticacao obrigatoria' using errcode = '42501';
  end if;
  if not public._has_current_office(v_actor, 'electoral_court', 'electoral_judge') then
    raise exception 'Somente autoridade eleitoral com mandato ativo pode decidir o registro'
      using errcode = '42501';
  end if;
  if p_decision not in ('approved', 'denied')
    or char_length(trim(coalesce(p_reason, ''))) not between 10 and 2000
    or char_length(trim(coalesce(p_legal_basis, ''))) not between 8 and 1000 then
    raise exception 'Informe decisao, fundamentacao e base legal';
  end if;

  select * into v_rules
  from public.party_registration_rules r
  where r.id = true;
  if v_rules.minimum_organizers is null
    or v_rules.minimum_support_signatures is null
    or v_rules.minimum_supported_states is null
    or v_rules.legal_basis is null
    or v_rules.source_url is null then
    raise exception 'Requisitos partidarios historicos ainda nao foram configurados com fonte legal'
      using errcode = '55000';
  end if;
  if v_rules.effective_from is null
    or v_rules.effective_from > public.current_simulated_at()::date then
    raise exception 'A regra partidaria configurada ainda nao esta vigente no calendario simulado'
      using errcode = '55000';
  end if;

  if p_decision = 'approved' then
    if not exists (
      select 1
      from public.parties p
      where p.id = p_party_id
        and p.civil_registration_number is not null
        and p.civil_registration_source ~ '^https://'
        and p.statute_source ~ '^https://'
        and char_length(coalesce(p.constitutional_compliance_attestation, '')) >= 50
    ) then
      raise exception 'Faltam comprovacao de personalidade civil, estatuto e declaracao constitucional';
    end if;

    select count(*) into v_organizers
    from public.party_provisional_commission_members cm
    where cm.party_id = p_party_id and cm.active;

    select count(*), count(distinct s.state_code)
    into v_signatures, v_states
    from public.party_support_signatures s
    where s.party_id = p_party_id;

    if v_organizers < v_rules.minimum_organizers
      or v_signatures < v_rules.minimum_support_signatures
      or v_states < v_rules.minimum_supported_states then
      raise exception 'Os requisitos configurados de organizadores e apoiamento ainda nao foram cumpridos';
    end if;
  end if;

  update public.parties
  set registration_status = case
        when p_decision = 'approved' then 'registered'
        else 'denied'
      end,
      is_active = (p_decision = 'approved')
  where id = p_party_id
    and registration_status in ('organizing', 'collecting_support', 'awaiting_review');
  if not found then
    raise exception 'O partido nao esta em fase de analise';
  end if;

  insert into public.party_registration_decisions (
    party_id, decision, reason, legal_basis, reviewed_by
  )
  values (
    p_party_id, p_decision, trim(p_reason), trim(p_legal_basis), v_actor
  );
  insert into public.party_registration_events (
    party_id, event_type, actor_profile_id, details
  )
  values (
    p_party_id, 'registration_decided', v_actor,
    jsonb_build_object(
      'decision', p_decision,
      'reason', trim(p_reason),
      'legal_basis', trim(p_legal_basis)
    )
  );
end;
$$;

revoke all on function public.review_party_registration(uuid, text, text, text)
from public, anon;
grant execute on function public.review_party_registration(uuid, text, text, text)
to authenticated;

create or replace function public.join_registered_party(
  p_party_id uuid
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
  if not exists (
    select 1
    from public.characters c
    join public.character_documents d
      on d.profile_id = c.profile_id
     and d.document_type = 'voter_registration'
    where c.profile_id = v_actor
  ) then
    raise exception 'E necessario possuir personagem e titulo eleitoral';
  end if;
  if not exists (
    select 1 from public.parties p
    where p.id = p_party_id
      and p.registration_status = 'registered'
      and p.is_active
  ) then
    raise exception 'Somente partidos registrados podem receber filiacoes';
  end if;

  insert into public.party_memberships (party_id, profile_id, party_role)
  values (p_party_id, v_actor, 'member');
end;
$$;

revoke all on function public.join_registered_party(uuid) from public, anon;
grant execute on function public.join_registered_party(uuid) to authenticated;

create or replace function public.leave_party()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.party_memberships
  set left_at = statement_timestamp()
  where profile_id = (select auth.uid())
    and left_at is null;
  if not found then
    raise exception 'Voce nao possui filiacao partidaria ativa';
  end if;
end;
$$;

revoke all on function public.leave_party() from public, anon;
grant execute on function public.leave_party() to authenticated;

create or replace function public.register_election_candidate(
  p_election_id uuid,
  p_platform text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_party_id uuid;
  v_candidate_id uuid;
begin
  if v_actor is null then
    raise exception 'Autenticacao obrigatoria' using errcode = '42501';
  end if;
  if char_length(trim(coalesce(p_platform, ''))) not between 1 and 2000 then
    raise exception 'A plataforma deve conter entre 1 e 2.000 caracteres';
  end if;
  if not exists (
    select 1 from public.characters c
    join public.character_documents d
      on d.profile_id = c.profile_id
     and d.document_type = 'voter_registration'
    where c.profile_id = v_actor
  ) then
    raise exception 'Crie um personagem com titulo eleitoral antes de se candidatar';
  end if;

  select pm.party_id into v_party_id
  from public.party_memberships pm
  join public.parties p on p.id = pm.party_id
  where pm.profile_id = v_actor
    and pm.left_at is null
    and p.registration_status = 'registered'
    and p.is_active;
  if v_party_id is null then
    raise exception 'A candidatura exige filiacao a partido registrado';
  end if;
  if not exists (
    select 1
    from public.elections e
    join public.offices o on o.id = e.office_id
    where e.id = p_election_id
      and e.status = 'registration'
      and o.is_active
      and o.is_elected
  ) then
    raise exception 'O registro de candidaturas nao esta aberto para esse pleito';
  end if;

  insert into public.election_candidates (
    election_id, profile_id, party_id, platform, is_eligible, review_status
  )
  values (
    p_election_id, v_actor, v_party_id, trim(p_platform), false, 'pending'
  )
  returning id into v_candidate_id;

  return v_candidate_id;
end;
$$;

revoke all on function public.register_election_candidate(uuid, text)
from public, anon;
grant execute on function public.register_election_candidate(uuid, text)
to authenticated;

create or replace function public.review_election_candidate(
  p_candidate_id uuid,
  p_decision text,
  p_reason text,
  p_legal_basis text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_candidate public.election_candidates;
  v_election public.elections;
  v_office_code text;
  v_birth_date date;
  v_state_code char(2);
  v_municipality text;
  v_minimum_age integer;
  v_age integer;
begin
  if v_actor is null then
    raise exception 'Autenticacao obrigatoria' using errcode = '42501';
  end if;
  if not public._has_current_office(v_actor, 'electoral_court', 'electoral_judge') then
    raise exception 'Somente autoridade eleitoral com mandato ativo pode revisar candidaturas'
      using errcode = '42501';
  end if;
  if p_decision not in ('approved', 'denied')
    or char_length(trim(coalesce(p_reason, ''))) not between 10 and 2000
    or char_length(trim(coalesce(p_legal_basis, ''))) not between 8 and 1000 then
    raise exception 'Informe decisao, fundamentacao e base legal';
  end if;

  select * into v_candidate
  from public.election_candidates c
  where c.id = p_candidate_id
  for update;
  if not found then
    raise exception 'Candidatura nao encontrada';
  end if;
  if v_candidate.review_status <> 'pending' then
    raise exception 'Esta candidatura ja foi julgada';
  end if;

  select *
  into v_election
  from public.elections e
  where e.id = v_candidate.election_id
  for update;
  select o.code
  into v_office_code
  from public.offices o
  where o.id = v_election.office_id;
  if v_election.status <> 'registration' then
    raise exception 'A fase de registro do pleito foi encerrada';
  end if;

  if p_decision = 'approved' then
    select c.birth_date, c.state_code, c.municipality
    into v_birth_date, v_state_code, v_municipality
    from public.characters c
    where c.profile_id = v_candidate.profile_id;
    if not found then
      raise exception 'O candidato nao possui personagem';
    end if;

    v_minimum_age := case v_office_code
      when 'president' then 35
      when 'vice_president' then 35
      when 'senator' then 35
      when 'governor' then 30
      when 'vice_governor' then 30
      when 'federal_deputy' then 21
      when 'state_deputy' then 21
      when 'district_deputy' then 21
      when 'mayor' then 21
      when 'vice_mayor' then 21
      when 'city_councilor' then 18
      else null
    end;
    if v_minimum_age is null then
      raise exception 'A idade minima para este cargo ainda nao foi validada historicamente';
    end if;
    v_age := extract(year from age(
      public.current_simulated_at()::date,
      v_birth_date
    ))::integer;
    if v_age < v_minimum_age then
      raise exception 'O candidato nao atingiu a idade minima constitucional para o cargo';
    end if;

    if not exists (
      select 1
      from public.party_memberships pm
      join public.parties p on p.id = pm.party_id
      where pm.profile_id = v_candidate.profile_id
        and pm.party_id = v_candidate.party_id
        and pm.left_at is null
        and p.registration_status = 'registered'
        and p.is_active
    ) then
      raise exception 'A filiacao partidaria exigida nao esta ativa';
    end if;
    if not exists (
      select 1 from public.character_documents d
      where d.profile_id = v_candidate.profile_id
        and d.document_type = 'voter_registration'
    ) then
      raise exception 'O candidato nao possui titulo eleitoral';
    end if;

    select e.state_code, e.municipality
    into v_state_code, v_municipality
    from public.elections e
    where e.id = v_candidate.election_id;
    if v_state_code is not null and not exists (
      select 1 from public.characters c
      where c.profile_id = v_candidate.profile_id
        and c.state_code = v_state_code
        and (v_municipality is null or lower(c.municipality) = lower(v_municipality))
    ) then
      raise exception 'O domicilio do personagem nao corresponde a circunscricao do pleito';
    end if;
  end if;

  update public.election_candidates
  set is_eligible = (p_decision = 'approved'),
      review_status = p_decision
  where id = p_candidate_id;

  insert into public.election_candidate_reviews (
    candidate_id, decision, reason, legal_basis, reviewed_by
  )
  values (
    p_candidate_id, p_decision, trim(p_reason),
    trim(p_legal_basis), v_actor
  );
end;
$$;

revoke all on function public.review_election_candidate(uuid, text, text, text)
from public, anon;
grant execute on function public.review_election_candidate(uuid, text, text, text)
to authenticated;

create or replace function public.cast_election_ballot(
  p_election_id uuid,
  p_candidate_id uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_election public.elections;
  v_birth_date date;
  v_age integer;
begin
  if v_actor is null then
    raise exception 'Autenticacao obrigatoria' using errcode = '42501';
  end if;

  select * into v_election
  from public.elections e
  where e.id = p_election_id
  for update;
  if not found or v_election.status <> 'voting' then
    raise exception 'A votacao nao esta aberta';
  end if;
  if not exists (
    select 1 from public.election_candidates c
    join public.parties p on p.id = c.party_id
    where c.id = p_candidate_id
      and c.election_id = p_election_id
      and c.is_eligible
      and c.review_status = 'approved'
      and p.registration_status = 'registered'
      and p.is_active
  ) then
    raise exception 'Selecione uma candidatura deferida de partido registrado';
  end if;

  select c.birth_date into v_birth_date
  from public.characters c
  join public.character_documents d
    on d.profile_id = c.profile_id
   and d.document_type = 'voter_registration'
  where c.profile_id = v_actor;
  if not found then
    raise exception 'E necessario possuir personagem e titulo eleitoral';
  end if;
  v_age := extract(year from age(
    public.current_simulated_at()::date,
    v_birth_date
  ))::integer;
  if v_age < 16 then
    raise exception 'O eleitor ainda nao atingiu a idade minima constitucional';
  end if;

  insert into public.election_ballots (
    election_id, candidate_id, voter_profile_id, round_number
  )
  values (
    p_election_id, p_candidate_id, v_actor, v_election.current_round
  );

  update public.election_candidates
  set votes_count = votes_count + 1
  where id = p_candidate_id;
end;
$$;

revoke all on function public.cast_election_ballot(uuid, uuid)
from public, anon;
grant execute on function public.cast_election_ballot(uuid, uuid)
to authenticated;

create view public.party_support_totals as
select
  p.id as party_id,
  count(s.profile_id)::bigint as signature_count,
  count(distinct s.state_code)::integer as supported_state_count
from public.parties p
left join public.party_support_signatures s on s.party_id = p.id
group by p.id;

grant select on public.party_support_totals to authenticated;

update public.institutions
set name = 'Tribunal Superior Eleitoral',
    branch = 'judiciary',
    description = 'Órgão superior da Justiça Eleitoral; organiza, conduz e julga matérias eleitorais nos limites constitucionais.'
where code = 'electoral_court';

insert into public.institutions (code, name, branch, description)
values (
  'superior_court',
  'Superior Tribunal de Justiça',
  'judiciary',
  'Tribunal Superior previsto na Constituição Federal.'
)
on conflict (code) do nothing;

insert into public.offices (
  institution_id, code, title, selection_method,
  term_length_turns, seats, is_elected, description
)
select
  i.id,
  'superior_judge',
  'Ministro do Superior Tribunal de Justiça',
  'appointment'::public.selection_method,
  null,
  33,
  false,
  'Ministro do STJ; categoria constitucional que participa da composição do TSE.'
from public.institutions i
where i.code = 'superior_court'
on conflict (code) do nothing;

update public.offices
set title = 'Membro do Tribunal Superior Eleitoral',
    description = 'Ministro do TSE, cuja composicao e forma de escolha seguem o art. 119 da Constituicao Federal.'
where code = 'electoral_judge';

-- A simulacao avanca tres turnos por ano: 5 anos = 15 turnos,
-- 4 anos = 12 turnos e 8 anos = 24 turnos.
update public.offices
set term_length_turns = case code
      when 'president' then 15
      when 'vice_president' then 15
      when 'federal_deputy' then 12
      when 'senator' then 24
      else term_length_turns
    end
where code in ('president', 'vice_president', 'federal_deputy', 'senator');

comment on column public.offices.term_length_turns is
  'Duracao do mandato em turnos; a escala atual possui tres turnos por ano. Metadados presidenciais e legislativos foram alinhados aos arts. 44, 46 e 82 da Constituicao original de 1988.';

comment on table public.party_registration_rules is
  'Requisitos partidarios historicos: valores nulos bloqueiam deferimento ate validacao da fonte legal aplicavel. A Constituicao de 1988, art. 17, remete os requisitos de registro a lei.';
comment on table public.party_support_signatures is
  'Apoiamentos com identidade protegida; a aplicacao expoe somente totais agregados.';
comment on table public.election_process_events is
  'Trilha cronologica imutavel de criacao e transicoes de status dos pleitos.';
comment on table public.electoral_tribunal_seats is
  'Sete assentos constitucionais do TSE: tres do STF, dois do STJ e dois juristas nomeados pelo Presidente a partir de lista do STF. Assentos vazios indicam composicao ainda nao registrada.';

commit;
