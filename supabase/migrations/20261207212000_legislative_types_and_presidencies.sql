-- CIVITAS | Proposicoes por rito e presidencias eleitas das Casas
-- Regras de jogo: uma legislatura simulada dura 12 turnos (4 anos RPG).

begin;

alter table public.bills
  add column if not exists bill_type text
    check (bill_type is null or bill_type in ('PL', 'PEC', 'PLP', 'PDL', 'PRC', 'PRS', 'PER', 'OUTRO')),
  add column if not exists bill_type_label text
    check (bill_type_label is null or char_length(bill_type_label) between 2 and 10),
  add column if not exists process_track text
    check (process_track is null or process_track in (
      'presidential', 'constitutional_amendment', 'congressional',
      'chamber_resolution', 'senate_resolution'
    )),
  add column if not exists legislative_round smallint not null default 1
    check (legislative_round in (1, 2)),
  add constraint bills_bill_type_pair_check
    check ((bill_type is null and bill_type_label is null)
      or (bill_type is not null and bill_type_label is not null));

create table public.legislative_bill_counters (
  house_code text not null check (house_code in ('chamber', 'senate')),
  bill_type_label text not null check (char_length(bill_type_label) between 2 and 10),
  simulated_year integer not null check (simulated_year between 1 and 9999),
  last_number integer not null check (last_number > 0),
  primary key (house_code, bill_type_label, simulated_year)
);

alter table public.legislative_bill_counters enable row level security;
revoke all on public.legislative_bill_counters from anon, authenticated;

insert into public.offices (
  institution_id, code, title, selection_method, term_length_turns,
  seats, is_elected, is_active, description
)
select
  i.id,
  v.office_code,
  v.title,
  'internal_selection'::public.selection_method,
  6,
  1,
  false,
  true,
  v.description
from (values
  ('chamber', 'chamber_president', 'Presidente da Câmara dos Deputados',
   'Eleito internamente pelos deputados; mandato de seis turnos RPG.'),
  ('senate', 'senate_president', 'Presidente do Senado Federal',
   'Eleito internamente pelos senadores; mandato de seis turnos RPG.')
) as v(institution_code, office_code, title, description)
join public.institutions i on i.code = v.institution_code
on conflict (code) do nothing;

do $$
begin
  if not exists (
    select 1
    from public.offices o
    join public.institutions i on i.id = o.institution_id
    where i.code = 'chamber' and o.code = 'chamber_president'
  ) or not exists (
    select 1
    from public.offices o
    join public.institutions i on i.id = o.institution_id
    where i.code = 'senate' and o.code = 'senate_president'
  ) then
    raise exception 'As instituicoes chamber e senate precisam existir para criar as presidencias legislativas';
  end if;
end;
$$;

create table public.house_president_elections (
  id uuid primary key default gen_random_uuid(),
  house_code text not null check (house_code in ('chamber', 'senate')),
  legislature_number integer not null check (legislature_number > 0),
  status text not null default 'open'
    check (status in ('open', 'elected', 'no_result', 'cancelled')),
  opened_turn_id uuid not null references public.turns(id),
  opened_by uuid not null references public.profiles(id),
  winner_profile_id uuid references public.profiles(id),
  term_start_turn integer,
  term_end_turn integer,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  check (
    (status = 'elected' and winner_profile_id is not null
      and term_start_turn is not null and term_end_turn is not null
      and completed_at is not null)
    or (status <> 'elected' and winner_profile_id is null)
  )
);

create unique index one_open_house_president_election
on public.house_president_elections (house_code)
where status = 'open';

create index house_president_elections_house_created_idx
on public.house_president_elections (house_code, created_at desc);

create table public.house_president_candidates (
  election_id uuid not null references public.house_president_elections(id) on delete cascade,
  profile_id uuid not null references public.profiles(id),
  nominated_at timestamptz not null default now(),
  primary key (election_id, profile_id)
);

create table public.house_president_votes (
  election_id uuid not null,
  voter_profile_id uuid not null references public.profiles(id),
  candidate_profile_id uuid not null,
  cast_at timestamptz not null default now(),
  primary key (election_id, voter_profile_id),
  foreign key (election_id, candidate_profile_id)
    references public.house_president_candidates(election_id, profile_id)
    on delete cascade
);

create index house_president_votes_candidate_idx
on public.house_president_votes (election_id, candidate_profile_id);

alter table public.house_president_elections enable row level security;
alter table public.house_president_candidates enable row level security;
alter table public.house_president_votes enable row level security;

create policy "house_president_elections_read_authenticated"
on public.house_president_elections for select to authenticated using (true);
create policy "house_president_candidates_read_authenticated"
on public.house_president_candidates for select to authenticated using (true);
create policy "house_president_votes_read_own"
on public.house_president_votes for select to authenticated
using (voter_profile_id = (select auth.uid()));

grant select on public.house_president_elections,
  public.house_president_candidates, public.house_president_votes
to authenticated;
revoke insert, update, delete on public.house_president_elections,
  public.house_president_candidates, public.house_president_votes
from anon, authenticated;

create or replace view public.public_house_president_results
with (security_invoker = false) as
select
  e.id as election_id,
  e.house_code,
  e.legislature_number,
  e.status,
  e.winner_profile_id,
  c.profile_id as candidate_profile_id,
  count(v.voter_profile_id)::integer as votes_received
from public.house_president_elections e
left join public.house_president_candidates c on c.election_id = e.id
left join public.house_president_votes v
  on v.election_id = c.election_id and v.candidate_profile_id = c.profile_id
where e.status <> 'open'
group by e.id, c.profile_id;

grant select on public.public_house_president_results to authenticated;

alter table public.bill_stage_votes
  drop constraint if exists bill_stage_votes_stage_check;
alter table public.bill_stage_votes
  add constraint bill_stage_votes_stage_check
  check (stage in (
    'chamber', 'senate', 'chamber_round_1', 'chamber_round_2',
    'senate_round_1', 'senate_round_2', 'veto_override'
  ));

alter table public.official_publications
  drop constraint if exists official_publications_source_type_check;
alter table public.official_publications
  add constraint official_publications_source_type_check
  check (source_type in (
    'executive_act', 'law', 'bill_veto', 'judicial_case',
    'legislative_act', 'house_leadership_election'
  ));

create table public.legislative_acts (
  id uuid primary key default gen_random_uuid(),
  bill_id uuid not null unique references public.bills(id),
  act_type text not null check (act_type in (
    'constitutional_amendment', 'legislative_decree',
    'chamber_resolution', 'senate_resolution'
  )),
  instrument_number text not null unique,
  title text not null,
  summary text not null,
  full_text text not null,
  promulgating_institution_code text references public.institutions(code),
  enacted_turn_id uuid not null references public.turns(id),
  enacted_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now()
);

alter table public.legislative_acts enable row level security;
create policy "legislative_acts_read_public"
on public.legislative_acts for select to anon, authenticated using (true);
grant select on public.legislative_acts to anon, authenticated;
revoke insert, update, delete on public.legislative_acts from anon, authenticated;

create or replace view public.public_government
with (security_invoker = false) as
with current_context as (
  select
    ns.country_name,
    coalesce(t.turn_number, 1) as turn_number,
    coalesce(t.simulated_year, 1990) as simulated_year,
    coalesce(t.simulated_month, 3) as simulated_month
  from public.national_state ns
  left join public.turns t on t.id = ns.current_turn_id
  where ns.id = 1
)
select
  cc.country_name,
  cc.turn_number,
  cc.simulated_year,
  cc.simulated_month,
  i.code as institution_code,
  i.name as institution_name,
  i.branch::text as government_branch,
  o.code as office_code,
  o.title as office_title,
  o.selection_method::text as selection_method,
  o.is_elected,
  p.display_name as occupant_name,
  m.status::text as mandate_status,
  m.start_turn,
  m.end_turn,
  o.seats as seats
from public.institutions i
join public.offices o on o.institution_id = i.id
cross join current_context cc
left join lateral (
  select mandate.*
  from public.mandates mandate
  where mandate.office_id = o.id
    and mandate.status = 'active'
    and mandate.start_turn <= cc.turn_number
    and (mandate.end_turn is null or mandate.end_turn >= cc.turn_number)
  order by mandate.start_turn desc
  limit 1
) m on true
left join public.profiles p on p.id = m.profile_id
where i.is_active = true
  and o.is_active = true;

grant select on public.public_government to anon, authenticated;

create or replace function public._simulated_legislature_number(p_turn_number integer)
returns integer
language sql
immutable
security definer
set search_path = ''
as $$
  select ((p_turn_number - 1) / 12) + 1;
$$;

revoke all on function public._simulated_legislature_number(integer)
from public, anon, authenticated;

create or replace function public.introduce_typed_government_bill(
  p_title text,
  p_summary text,
  p_full_text text,
  p_origin_house text,
  p_policy_domain text,
  p_direction text,
  p_strength smallint,
  p_bill_type text,
  p_custom_type text,
  p_custom_track text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_turn_id uuid;
  v_turn_number integer;
  v_year integer;
  v_bill_id uuid;
  v_office_code text;
  v_type text := upper(trim(coalesce(p_bill_type, '')));
  v_type_label text;
  v_track text;
  v_sequence integer;
  v_suffix text;
  v_number text;
begin
  if v_actor is null then
    raise exception 'Autenticacao obrigatoria' using errcode = '42501';
  end if;
  if char_length(trim(coalesce(p_title, ''))) not between 3 and 180
    or char_length(trim(coalesce(p_summary, ''))) not between 1 and 2000
    or char_length(trim(coalesce(p_full_text, ''))) not between 1 and 20000
    or p_origin_house is null or p_origin_house not in ('chamber', 'senate')
    or p_policy_domain is null or p_policy_domain not in ('economy', 'fiscal', 'health', 'education', 'security', 'social', 'administration')
    or p_direction is null or p_direction not in ('improve', 'worsen')
    or p_strength is null or p_strength not between 1 and 3
    or v_type not in ('PL', 'PEC', 'PLP', 'PDL', 'PRC', 'PRS', 'PER', 'OUTRO') then
    raise exception 'Confira o conteudo, a casa, o tipo e o impacto indicado para a proposicao';
  end if;

  if v_type = 'OUTRO' then
    v_type_label := upper(trim(coalesce(p_custom_type, '')));
    if char_length(v_type_label) not between 2 and 10
      or v_type_label !~ '^[A-Z][A-Z0-9]{1,9}$' then
      raise exception 'O tipo personalizado deve ter de 2 a 10 letras ou numeros, sem espacos';
    end if;
  else
    v_type_label := v_type;
  end if;

  v_track := case v_type
    when 'PL' then 'presidential'
    when 'PLP' then 'presidential'
    when 'PEC' then 'constitutional_amendment'
    when 'PDL' then 'congressional'
    when 'PRC' then 'chamber_resolution'
    when 'PRS' then 'senate_resolution'
    else null
  end;
  if v_track is null then
    v_track := p_custom_track;
    if v_track not in (
      'presidential', 'constitutional_amendment', 'congressional',
      'chamber_resolution', 'senate_resolution'
    ) then
      raise exception 'Selecione o rito aplicavel para PER ou tipo personalizado';
    end if;
  end if;

  if (v_track = 'chamber_resolution' and p_origin_house <> 'chamber')
    or (v_track = 'senate_resolution' and p_origin_house <> 'senate') then
    raise exception 'A resolucao de cada Casa deve ser protocolada na Casa correspondente';
  end if;

  select t.id, t.turn_number, t.simulated_year
  into v_turn_id, v_turn_number, v_year
  from public.national_state ns
  join public.turns t on t.id = ns.current_turn_id
  where ns.id = 1 and t.status = 'open';
  if v_turn_id is null then
    raise exception 'Nao ha turno aberto para protocolar a proposicao';
  end if;

  v_office_code := case when p_origin_house = 'chamber' then 'federal_deputy' else 'senator' end;
  if not public._has_current_office(v_actor, p_origin_house, v_office_code) then
    raise exception 'Somente membro com mandato ativo na Casa de origem pode protocolar'
      using errcode = '42501';
  end if;

  v_suffix := case when p_origin_house = 'chamber' then 'CD' else 'SF' end;
  loop
    insert into public.legislative_bill_counters as counters (
      house_code, bill_type_label, simulated_year, last_number
    )
    values (p_origin_house, v_type_label, v_year, 1)
    on conflict (house_code, bill_type_label, simulated_year)
    do update set last_number = counters.last_number + 1
    returning last_number into v_sequence;

    v_number := v_type_label || ' ' || v_sequence::text || '/' || v_year::text || '-' || v_suffix;
    exit when not exists (
      select 1 from public.bills b where b.bill_number = v_number
    );
  end loop;

  insert into public.bills (
    bill_number, title, summary, full_text, author_id, status, introduced_turn_id,
    origin_house, current_house, policy_domain, impact_direction, impact_strength,
    bill_type, bill_type_label, process_track, legislative_round
  )
  values (
    v_number, trim(p_title), trim(p_summary), trim(p_full_text), v_actor,
    'introduced', v_turn_id, p_origin_house, p_origin_house, p_policy_domain,
    p_direction, p_strength, v_type, v_type_label, v_track, 1
  )
  returning id into v_bill_id;

  perform public._log_government_event(
    'bill_introduced',
    'bills',
    v_bill_id,
    v_actor,
    v_turn_id,
    jsonb_build_object(
      'origin_house', p_origin_house,
      'bill_type', v_type,
      'bill_number', v_number,
      'process_track', v_track
    ),
    jsonb_build_object('status', 'introduced')
  );

  return v_bill_id;
end;
$$;

revoke all on function public.introduce_government_bill(text, text, text, text, text, text, smallint)
from public, anon, authenticated;
revoke all on function public.introduce_typed_government_bill(
  text, text, text, text, text, text, smallint, text, text, text
) from public, anon;
grant execute on function public.introduce_typed_government_bill(
  text, text, text, text, text, text, smallint, text, text, text
) to authenticated;

create or replace function public.advance_legislative_bill(
  p_bill_id uuid,
  p_next_stage text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_bill public.bills;
  v_turn_id uuid;
  v_house text;
  v_chair_code text;
begin
  if v_actor is null then
    raise exception 'Autenticacao obrigatoria' using errcode = '42501';
  end if;
  if p_next_stage not in ('committee', 'plenary') then
    raise exception 'Etapa legislativa invalida';
  end if;

  perform pg_advisory_xact_lock(hashtext('civitas-government-engine'));
  select * into v_bill from public.bills where id = p_bill_id for update;
  if not found then
    raise exception 'Proposicao nao encontrada';
  end if;

  select t.id into v_turn_id
  from public.national_state ns
  join public.turns t on t.id = ns.current_turn_id
  where ns.id = 1 and t.status = 'open';
  if v_turn_id is null then
    raise exception 'Nao ha turno aberto para tramitar a proposicao';
  end if;

  v_house := v_bill.current_house;
  v_chair_code := case when v_house = 'chamber' then 'chamber_president' else 'senate_president' end;
  if v_house not in ('chamber', 'senate')
    or not public._has_current_office(v_actor, v_house, v_chair_code) then
    raise exception 'Somente a Presidencia da Casa pode organizar a pauta e encaminhar a proposicao'
      using errcode = '42501';
  end if;

  if not (
    (v_bill.status in ('draft', 'introduced') and p_next_stage = 'committee')
    or (v_bill.status = 'committee' and p_next_stage = 'plenary')
  ) then
    raise exception 'A proposicao nao pode avancar para essa etapa';
  end if;

  update public.bills set status = p_next_stage::public.bill_status where id = v_bill.id;
  perform public._log_government_event(
    'bill_stage_advanced',
    'bills',
    v_bill.id,
    v_actor,
    v_turn_id,
    jsonb_build_object('from', v_bill.status),
    jsonb_build_object('to', p_next_stage, 'house', v_house, 'chair_code', v_chair_code)
  );
end;
$$;

revoke all on function public.advance_legislative_bill(uuid, text) from public, anon;
grant execute on function public.advance_legislative_bill(uuid, text) to authenticated;

create or replace function public._promulgate_legislative_act(
  p_bill_id uuid,
  p_actor uuid,
  p_turn_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_bill public.bills;
  v_act_id uuid;
  v_act_type text;
  v_doc_type text;
  v_institution_code text;
  v_issuer text;
begin
  select * into v_bill from public.bills where id = p_bill_id for update;
  if not found or coalesce(v_bill.process_track, 'presidential') = 'presidential'
    or v_bill.process_track not in (
      'constitutional_amendment', 'congressional', 'chamber_resolution', 'senate_resolution'
    ) then
    raise exception 'A proposicao nao pertence a um rito de promulgacao legislativa';
  end if;

  v_act_type := case v_bill.process_track
    when 'constitutional_amendment' then 'constitutional_amendment'
    when 'congressional' then 'legislative_decree'
    when 'chamber_resolution' then 'chamber_resolution'
    when 'senate_resolution' then 'senate_resolution'
  end;
  v_doc_type := v_act_type;
  v_institution_code := case
    when v_bill.process_track = 'chamber_resolution' then 'chamber'
    when v_bill.process_track = 'senate_resolution' then 'senate'
    else null
  end;
  v_issuer := case
    when v_bill.process_track = 'chamber_resolution' then 'Mesa da Câmara dos Deputados'
    when v_bill.process_track = 'senate_resolution' then 'Mesa do Senado Federal'
    else 'Congresso Nacional'
  end;

  insert into public.legislative_acts (
    bill_id, act_type, instrument_number, title, summary, full_text,
    promulgating_institution_code, enacted_turn_id, enacted_by
  )
  values (
    v_bill.id, v_act_type, coalesce(v_bill.bill_number, v_bill.id::text),
    v_bill.title, v_bill.summary, coalesce(v_bill.full_text, v_bill.summary),
    v_institution_code, p_turn_id, p_actor
  )
  returning id into v_act_id;

  update public.bills
  set status = 'enacted',
      current_house = case when v_institution_code is null then 'joint' else v_institution_code end,
      decided_turn_id = p_turn_id
  where id = v_bill.id;

  perform public._publish_official_record(
    'legislative',
    v_doc_type,
    v_issuer,
    v_institution_code,
    left(coalesce(v_bill.bill_number || ' - ', '') || v_bill.title, 180),
    v_bill.summary,
    coalesce(v_bill.full_text, v_bill.summary),
    'legislative_act',
    v_act_id,
    p_turn_id,
    p_actor
  );

  perform public._log_government_event(
    'legislative_act_promulgated',
    'legislative_acts',
    v_act_id,
    p_actor,
    p_turn_id,
    jsonb_build_object('bill_id', v_bill.id, 'act_type', v_act_type),
    jsonb_build_object('status', 'enacted', 'instrument_number', v_bill.bill_number)
  );
  return v_act_id;
end;
$$;

revoke all on function public._promulgate_legislative_act(uuid, uuid, uuid)
from public, anon, authenticated;

create or replace function public.cast_legislative_vote(
  p_bill_id uuid,
  p_vote text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_bill public.bills;
  v_turn_id uuid;
  v_stage text;
  v_house text;
  v_other_house text;
  v_member_code text;
  v_eligible integer;
  v_quorum integer;
  v_required_yes integer;
  v_cast integer;
  v_yes integer;
  v_no integer;
  v_round integer;
  v_result uuid;
begin
  if v_actor is null then
    raise exception 'Autenticacao obrigatoria' using errcode = '42501';
  end if;
  if p_vote not in ('yes', 'no', 'abstain') then
    raise exception 'Voto invalido';
  end if;

  perform pg_advisory_xact_lock(hashtext('civitas-government-engine'));
  select * into v_bill from public.bills where id = p_bill_id for update;
  if not found then
    raise exception 'Proposicao nao encontrada';
  end if;

  select t.id into v_turn_id
  from public.national_state ns
  join public.turns t on t.id = ns.current_turn_id
  where ns.id = 1 and t.status = 'open';
  if v_turn_id is null then
    raise exception 'Nao ha turno aberto para votar';
  end if;

  if v_bill.status = 'plenary' and v_bill.current_house in ('chamber', 'senate') then
    v_house := v_bill.current_house;
    v_member_code := case when v_house = 'chamber' then 'federal_deputy' else 'senator' end;
    v_round := case when v_bill.process_track = 'constitutional_amendment'
      then v_bill.legislative_round else 1 end;
    v_stage := case
      when v_bill.process_track = 'constitutional_amendment'
        then v_house || '_round_' || v_round::text
      else v_house
    end;
    if not public._has_current_office(v_actor, v_house, v_member_code) then
      raise exception 'Voto reservado a membro ativo da Casa em deliberacao'
        using errcode = '42501';
    end if;
  elsif v_bill.status = 'vetoed'
    and v_bill.current_house = 'joint'
    and v_bill.veto_override_result = 'pending' then
    v_house := 'joint';
    v_round := 1;
    v_stage := 'veto_override';
    if not (
      public._has_current_office(v_actor, 'chamber', 'federal_deputy')
      or public._has_current_office(v_actor, 'senate', 'senator')
    ) then
      raise exception 'Voto de veto reservado a membro ativo do Congresso'
        using errcode = '42501';
    end if;
  else
    raise exception 'A proposicao nao esta em votacao';
  end if;

  insert into public.bill_stage_votes (bill_id, stage, profile_id, vote, turn_id)
  values (v_bill.id, v_stage, v_actor, p_vote, v_turn_id);

  if v_house = 'joint' then
    select count(distinct m.profile_id)::integer into v_eligible
    from public.mandates m
    join public.offices o on o.id = m.office_id
    join public.institutions i on i.id = o.institution_id
    join public.turns t on t.id = (select current_turn_id from public.national_state where id = 1)
    where m.status = 'active'
      and m.start_turn <= t.turn_number
      and (m.end_turn is null or m.end_turn >= t.turn_number)
      and ((i.code = 'chamber' and o.code = 'federal_deputy')
        or (i.code = 'senate' and o.code = 'senator'))
      and i.is_active and o.is_active;
  else
    select count(distinct m.profile_id)::integer into v_eligible
    from public.mandates m
    join public.offices o on o.id = m.office_id
    join public.institutions i on i.id = o.institution_id
    join public.turns t on t.id = (select current_turn_id from public.national_state where id = 1)
    where m.status = 'active'
      and m.start_turn <= t.turn_number
      and (m.end_turn is null or m.end_turn >= t.turn_number)
      and i.code = v_house
      and o.code = v_member_code
      and i.is_active and o.is_active;
  end if;

  if v_eligible < 1 then
    raise exception 'Nao ha mandatos ativos suficientes para constituir a votacao';
  end if;
  v_quorum := (v_eligible / 2) + 1;
  v_required_yes := case
    when v_bill.process_track = 'constitutional_amendment'
      then ceil(v_eligible::numeric * 0.6)::integer
    else v_quorum
  end;

  select count(*)::integer,
         count(*) filter (where vote = 'yes')::integer,
         count(*) filter (where vote = 'no')::integer
  into v_cast, v_yes, v_no
  from public.bill_stage_votes
  where bill_id = v_bill.id and stage = v_stage;

  if v_stage = 'veto_override' then
    if v_cast < v_quorum then
      return jsonb_build_object('status', 'pending', 'votes_cast', v_cast, 'quorum', v_quorum, 'yes', v_yes, 'no', v_no);
    end if;
    if v_yes >= v_quorum then
      perform public._enact_bill(v_bill.id, v_actor, v_turn_id, 'Congresso Nacional', null);
      update public.bills set veto_override_result = 'overturned' where id = v_bill.id;
      return jsonb_build_object('status', 'enacted', 'votes_cast', v_cast, 'quorum', v_quorum, 'yes', v_yes, 'no', v_no);
    end if;
    update public.bills
    set veto_override_result = 'sustained', decided_turn_id = v_turn_id
    where id = v_bill.id;
    perform public._log_government_event(
      'bill_veto_sustained', 'bills', v_bill.id, v_actor, v_turn_id,
      jsonb_build_object('yes', v_yes, 'no', v_no),
      jsonb_build_object('status', 'veto_sustained')
    );
    return jsonb_build_object('status', 'veto_sustained', 'votes_cast', v_cast, 'quorum', v_quorum, 'yes', v_yes, 'no', v_no);
  end if;

  if v_bill.process_track = 'constitutional_amendment' then
    if v_yes < v_required_yes
      and (v_cast >= v_eligible or v_yes + v_eligible - v_cast < v_required_yes) then
      update public.bills
      set status = 'rejected', decided_turn_id = v_turn_id
      where id = v_bill.id;
      perform public._log_government_event(
        'constitutional_amendment_rejected', 'bills', v_bill.id, v_actor, v_turn_id,
        jsonb_build_object('house', v_house, 'round', v_round, 'yes', v_yes, 'required_yes', v_required_yes),
        jsonb_build_object('status', 'rejected')
      );
      return jsonb_build_object('status', 'rejected', 'votes_cast', v_cast, 'required_yes', v_required_yes, 'yes', v_yes, 'no', v_no);
    end if;
    if v_yes < v_required_yes then
      return jsonb_build_object('status', 'pending', 'votes_cast', v_cast, 'required_yes', v_required_yes, 'yes', v_yes, 'no', v_no);
    end if;
  else
    if v_cast < v_quorum then
      return jsonb_build_object('status', 'pending', 'votes_cast', v_cast, 'quorum', v_quorum, 'yes', v_yes, 'no', v_no);
    end if;
    if v_yes <= v_no then
      update public.bills
      set status = 'rejected', current_house = v_house, decided_turn_id = v_turn_id
      where id = v_bill.id;
      perform public._log_government_event(
        'bill_rejected', 'bills', v_bill.id, v_actor, v_turn_id,
        jsonb_build_object('stage', v_stage, 'yes', v_yes, 'no', v_no),
        jsonb_build_object('status', 'rejected')
      );
      return jsonb_build_object('status', 'rejected', 'votes_cast', v_cast, 'quorum', v_quorum, 'yes', v_yes, 'no', v_no);
    end if;
  end if;

  if v_bill.process_track = 'constitutional_amendment' and v_round = 1 then
    update public.bills
    set status = 'committee', legislative_round = 2
    where id = v_bill.id;
    return jsonb_build_object('status', 'round_advanced', 'house', v_house, 'round', 2, 'yes', v_yes);
  end if;

  if v_bill.process_track in ('chamber_resolution', 'senate_resolution') then
    v_result := public._promulgate_legislative_act(v_bill.id, v_actor, v_turn_id);
    return jsonb_build_object('status', 'enacted', 'act_id', v_result, 'yes', v_yes);
  end if;

  v_other_house := case when v_house = 'chamber' then 'senate' else 'chamber' end;
  if v_house = v_bill.origin_house then
    update public.bills
    set status = 'committee', current_house = v_other_house, legislative_round = 1
    where id = v_bill.id;
    return jsonb_build_object('status', 'passed_house', 'next_house', v_other_house, 'yes', v_yes);
  end if;

  if coalesce(v_bill.process_track, 'presidential') = 'presidential' then
    update public.bills
    set status = 'approved', current_house = 'presidency', decided_turn_id = v_turn_id
    where id = v_bill.id;
    return jsonb_build_object('status', 'approved', 'next_stage', 'presidency', 'yes', v_yes);
  end if;

  v_result := public._promulgate_legislative_act(v_bill.id, v_actor, v_turn_id);
  return jsonb_build_object('status', 'enacted', 'act_id', v_result, 'yes', v_yes);
end;
$$;

revoke all on function public.cast_legislative_vote(uuid, text) from public, anon;
grant execute on function public.cast_legislative_vote(uuid, text) to authenticated;

create or replace function public.decide_government_bill(
  p_bill_id uuid,
  p_decision text,
  p_reason text default ''
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_bill public.bills;
  v_turn_id uuid;
  v_president_name text;
  v_law_id uuid;
begin
  if v_actor is null then
    raise exception 'Autenticacao obrigatoria' using errcode = '42501';
  end if;
  if p_decision not in ('sanction', 'veto')
    or char_length(trim(coalesce(p_reason, ''))) > 2000
    or (p_decision = 'veto' and char_length(trim(coalesce(p_reason, ''))) < 20) then
    raise exception 'Informe sancao ou veto e a justificativa correspondente';
  end if;

  perform pg_advisory_xact_lock(hashtext('civitas-government-engine'));
  select * into v_bill from public.bills where id = p_bill_id for update;
  if not found or v_bill.status <> 'approved'
    or coalesce(v_bill.process_track, 'presidential') <> 'presidential' then
    raise exception 'Somente projeto de lei aprovado e sujeito a sancao presidencial pode seguir para a Presidencia';
  end if;
  if not public._has_current_office(v_actor, 'presidency', 'president') then
    raise exception 'Somente o Presidente da Republica pode sancionar ou vetar'
      using errcode = '42501';
  end if;

  select t.id into v_turn_id
  from public.national_state ns
  join public.turns t on t.id = ns.current_turn_id
  where ns.id = 1 and t.status = 'open';
  if v_turn_id is null then
    raise exception 'Nao ha turno aberto para decidir a proposicao';
  end if;

  select p.display_name into v_president_name from public.profiles p where p.id = v_actor;
  if p_decision = 'sanction' then
    v_law_id := public._enact_bill(
      v_bill.id, v_actor, v_turn_id,
      coalesce(v_president_name, 'Presidencia da Republica'), 'presidency'
    );
  else
    update public.bills
    set status = 'vetoed', current_house = 'joint',
        veto_override_result = 'pending', decided_turn_id = v_turn_id
    where id = v_bill.id;
    perform public._publish_official_record(
      'executive', 'veto',
      coalesce(v_president_name, 'Presidencia da Republica'), 'presidency',
      'Veto: ' || v_bill.title, left(trim(p_reason), 2000), trim(p_reason),
      'bill_veto', v_bill.id, v_turn_id, v_actor
    );
    perform public._log_government_event(
      'bill_vetoed', 'bills', v_bill.id, v_actor, v_turn_id,
      jsonb_build_object('bill_id', v_bill.id),
      jsonb_build_object('status', 'vetoed', 'reason', trim(p_reason))
    );
  end if;
  return v_law_id;
end;
$$;

revoke all on function public.decide_government_bill(uuid, text, text) from public, anon;
grant execute on function public.decide_government_bill(uuid, text, text) to authenticated;

create or replace function public.start_house_president_election(p_house_code text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_turn_id uuid;
  v_turn_number integer;
  v_legislature integer;
  v_member_code text;
  v_chair_code text;
  v_election_id uuid;
begin
  if v_actor is null then
    raise exception 'Autenticacao obrigatoria' using errcode = '42501';
  end if;
  if p_house_code not in ('chamber', 'senate') then
    raise exception 'Casa legislativa invalida';
  end if;
  v_member_code := case when p_house_code = 'chamber' then 'federal_deputy' else 'senator' end;
  v_chair_code := case when p_house_code = 'chamber' then 'chamber_president' else 'senate_president' end;
  if not public._has_current_office(v_actor, p_house_code, v_member_code) then
    raise exception 'Somente membro ativo da Casa pode abrir a eleicao interna'
      using errcode = '42501';
  end if;

  select t.id, t.turn_number into v_turn_id, v_turn_number
  from public.national_state ns
  join public.turns t on t.id = ns.current_turn_id
  where ns.id = 1 and t.status = 'open';
  if v_turn_id is null then
    raise exception 'Nao ha turno aberto para iniciar a eleicao';
  end if;
  v_legislature := public._simulated_legislature_number(v_turn_number);

  if public._has_current_office(v_actor, p_house_code, v_chair_code) then
    raise exception 'A eleicao seguinte so pode ser aberta quando o mandato de dois anos terminar';
  end if;
  if exists (
    select 1
    from public.mandates m
    join public.offices o on o.id = m.office_id
    where o.code = v_chair_code and m.status = 'active'
      and m.start_turn <= v_turn_number
      and (m.end_turn is null or m.end_turn >= v_turn_number)
  ) then
    raise exception 'A Casa ja possui presidencia com mandato vigente';
  end if;

  update public.house_president_elections
  set status = 'cancelled', completed_at = statement_timestamp()
  where house_code = p_house_code and status = 'open'
    and legislature_number <> v_legislature;
  if exists (
    select 1 from public.house_president_elections
    where house_code = p_house_code and status = 'open'
  ) then
    raise exception 'Ja existe uma eleicao interna aberta para esta Casa';
  end if;

  update public.mandates m
  set status = 'ended'
  from public.offices o
  where m.office_id = o.id and o.code = v_chair_code
    and m.status = 'active' and m.end_turn < v_turn_number;

  insert into public.house_president_elections (
    house_code, legislature_number, opened_turn_id, opened_by
  )
  values (p_house_code, v_legislature, v_turn_id, v_actor)
  returning id into v_election_id;

  perform public._log_government_event(
    'house_president_election_opened', 'house_president_elections',
    v_election_id, v_actor, v_turn_id,
    jsonb_build_object('house', p_house_code, 'legislature', v_legislature),
    jsonb_build_object('status', 'open')
  );
  return v_election_id;
end;
$$;

create or replace function public.nominate_house_president_candidate(p_election_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_election public.house_president_elections;
  v_turn_number integer;
  v_member_code text;
  v_last_winner uuid;
begin
  if v_actor is null then
    raise exception 'Autenticacao obrigatoria' using errcode = '42501';
  end if;
  select * into v_election from public.house_president_elections
  where id = p_election_id for update;
  if not found or v_election.status <> 'open' then
    raise exception 'A eleicao nao esta aberta para candidaturas';
  end if;
  select t.turn_number into v_turn_number
  from public.national_state ns join public.turns t on t.id = ns.current_turn_id
  where ns.id = 1 and t.status = 'open';
  if v_turn_number is null
    or v_election.legislature_number <> public._simulated_legislature_number(v_turn_number) then
    raise exception 'A eleicao pertence a outra legislatura simulada';
  end if;
  v_member_code := case when v_election.house_code = 'chamber' then 'federal_deputy' else 'senator' end;
  if not public._has_current_office(v_actor, v_election.house_code, v_member_code) then
    raise exception 'Somente membro ativo da Casa pode se candidatar'
      using errcode = '42501';
  end if;

  select e.winner_profile_id into v_last_winner
  from public.house_president_elections e
  where e.house_code = v_election.house_code
    and e.legislature_number = v_election.legislature_number
    and e.status = 'elected'
  order by e.created_at desc, e.id desc
  limit 1;
  if v_last_winner = v_actor then
    raise exception 'A Constituicao impede a reeleicao para o mesmo cargo na eleicao imediatamente seguinte da legislatura';
  end if;

  insert into public.house_president_candidates (election_id, profile_id)
  values (v_election.id, v_actor)
  on conflict (election_id, profile_id) do nothing;
end;
$$;

create or replace function public.vote_house_president_candidate(
  p_election_id uuid,
  p_candidate_profile_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_election public.house_president_elections;
  v_turn_id uuid;
  v_turn_number integer;
  v_member_code text;
  v_chair_code text;
  v_office_id uuid;
  v_term_length integer;
  v_eligible integer;
  v_quorum integer;
  v_cast integer;
  v_votes integer;
  v_last_winner uuid;
  v_term_end integer;
  v_candidate_name text;
begin
  if v_actor is null then
    raise exception 'Autenticacao obrigatoria' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtext('civitas-house-presidential-elections'));
  select * into v_election from public.house_president_elections
  where id = p_election_id for update;
  if not found or v_election.status <> 'open' then
    raise exception 'A eleicao nao esta aberta para votacao';
  end if;

  select t.id, t.turn_number into v_turn_id, v_turn_number
  from public.national_state ns join public.turns t on t.id = ns.current_turn_id
  where ns.id = 1 and t.status = 'open';
  if v_turn_id is null
    or v_election.legislature_number <> public._simulated_legislature_number(v_turn_number) then
    raise exception 'A eleicao pertence a outra legislatura simulada';
  end if;

  v_member_code := case when v_election.house_code = 'chamber' then 'federal_deputy' else 'senator' end;
  v_chair_code := case when v_election.house_code = 'chamber' then 'chamber_president' else 'senate_president' end;
  if not public._has_current_office(v_actor, v_election.house_code, v_member_code) then
    raise exception 'Somente membro ativo da Casa pode votar'
      using errcode = '42501';
  end if;
  if not public._has_current_office(p_candidate_profile_id, v_election.house_code, v_member_code)
    or not exists (
      select 1 from public.house_president_candidates c
      where c.election_id = v_election.id and c.profile_id = p_candidate_profile_id
    ) then
    raise exception 'A candidatura nao e valida ou nao possui mandato ativo';
  end if;

  select e.winner_profile_id into v_last_winner
  from public.house_president_elections e
  where e.house_code = v_election.house_code
    and e.legislature_number = v_election.legislature_number
    and e.status = 'elected'
  order by e.created_at desc, e.id desc
  limit 1;
  if v_last_winner = p_candidate_profile_id then
    raise exception 'A Constituicao impede a reeleicao para o mesmo cargo na eleicao imediatamente seguinte da legislatura';
  end if;

  insert into public.house_president_votes (
    election_id, voter_profile_id, candidate_profile_id
  )
  values (v_election.id, v_actor, p_candidate_profile_id);

  select count(distinct m.profile_id)::integer into v_eligible
  from public.mandates m
  join public.offices o on o.id = m.office_id
  join public.institutions i on i.id = o.institution_id
  where i.code = v_election.house_code and o.code = v_member_code
    and i.is_active and o.is_active
    and m.status = 'active' and m.start_turn <= v_turn_number
    and (m.end_turn is null or m.end_turn >= v_turn_number);
  if v_eligible < 1 then
    raise exception 'Nao ha membros ativos suficientes para eleger a presidencia';
  end if;
  v_quorum := (v_eligible / 2) + 1;

  select count(*)::integer into v_cast
  from public.house_president_votes where election_id = v_election.id;
  select count(*)::integer into v_votes
  from public.house_president_votes
  where election_id = v_election.id and candidate_profile_id = p_candidate_profile_id;

  if v_votes >= v_quorum then
    select o.id, o.term_length_turns
    into v_office_id, v_term_length
    from public.offices o
    join public.institutions i on i.id = o.institution_id
    where i.code = v_election.house_code and o.code = v_chair_code
      and o.is_active and i.is_active;
    if v_office_id is null then
      raise exception 'O cargo de presidencia da Casa nao foi cadastrado';
    end if;
    v_term_end := v_turn_number + coalesce(v_term_length, 6) - 1;

    select p.display_name into v_candidate_name
    from public.profiles p where p.id = p_candidate_profile_id;

    update public.mandates m
    set status = 'ended'
    from public.offices o
    where m.office_id = o.id and o.id = v_office_id
      and m.status = 'active';

    insert into public.mandates (
      office_id, profile_id, start_turn, end_turn, status, notes
    )
    values (
      v_office_id, p_candidate_profile_id, v_turn_number, v_term_end,
      'active', 'Eleicao interna da Casa; mandato de dois anos RPG.'
    );

    update public.house_president_elections
    set status = 'elected',
        winner_profile_id = p_candidate_profile_id,
        term_start_turn = v_turn_number,
        term_end_turn = v_term_end,
        completed_at = statement_timestamp()
    where id = v_election.id;

    perform public._publish_official_record(
      'legislative', 'house_president_election',
      case when v_election.house_code = 'chamber'
        then 'Camara dos Deputados' else 'Senado Federal' end,
      v_election.house_code,
      'Eleicao da Presidencia: ' || coalesce(v_candidate_name, 'candidato eleito'),
      'Resultado da eleicao interna da Casa legislativa.',
      'Eleito: ' || coalesce(v_candidate_name, 'candidato') ||
        '. Mandato: turnos ' || v_turn_number::text || ' a ' || v_term_end::text ||
        '. Legislatura simulada ' || v_election.legislature_number::text || '.',
      'house_leadership_election',
      v_election.id,
      v_turn_id,
      v_actor
    );
    perform public._log_government_event(
      'house_president_elected', 'house_president_elections',
      v_election.id, v_actor, v_turn_id,
      jsonb_build_object('house', v_election.house_code, 'winner', p_candidate_profile_id),
      jsonb_build_object('status', 'elected', 'term_start', v_turn_number, 'term_end', v_term_end)
    );
    return jsonb_build_object(
      'status', 'elected', 'votes', v_votes, 'quorum', v_quorum,
      'winner', p_candidate_profile_id, 'term_end_turn', v_term_end
    );
  end if;

  if v_cast >= v_eligible then
    update public.house_president_elections
    set status = 'no_result', completed_at = statement_timestamp()
    where id = v_election.id;
    return jsonb_build_object('status', 'no_result', 'votes_cast', v_cast, 'quorum', v_quorum);
  end if;

  return jsonb_build_object('status', 'pending', 'votes_cast', v_cast, 'quorum', v_quorum);
end;
$$;

create or replace function public.cancel_house_president_election(p_election_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_election public.house_president_elections;
  v_member_code text;
  v_chair_code text;
  v_turn_id uuid;
  v_has_eligible_candidate boolean;
begin
  if v_actor is null then
    raise exception 'Autenticacao obrigatoria' using errcode = '42501';
  end if;
  select * into v_election from public.house_president_elections
  where id = p_election_id for update;
  if not found or v_election.status <> 'open' then
    raise exception 'A eleicao nao esta aberta';
  end if;
  v_member_code := case when v_election.house_code = 'chamber' then 'federal_deputy' else 'senator' end;
  v_chair_code := case when v_election.house_code = 'chamber' then 'chamber_president' else 'senate_president' end;
  select exists (
    select 1
    from public.house_president_candidates c
    where c.election_id = v_election.id
      and public._has_current_office(c.profile_id, v_election.house_code, v_member_code)
  ) into v_has_eligible_candidate;
  if v_actor <> v_election.opened_by
    and not public._has_current_office(v_actor, v_election.house_code, v_chair_code)
    and v_has_eligible_candidate then
    raise exception 'Somente quem abriu a eleicao ou a Presidencia da Casa pode cancela-la'
      using errcode = '42501';
  end if;
  if not public._has_current_office(v_actor, v_election.house_code, v_member_code) then
    raise exception 'Apenas membro ativo da Casa pode cancelar a eleicao'
      using errcode = '42501';
  end if;

  select t.id into v_turn_id
  from public.national_state ns join public.turns t on t.id = ns.current_turn_id
  where ns.id = 1 and t.status = 'open';
  if v_turn_id is null then
    raise exception 'Nao ha turno aberto para cancelar a eleicao';
  end if;

  update public.house_president_elections
  set status = 'cancelled', completed_at = statement_timestamp()
  where id = v_election.id;
  perform public._log_government_event(
    'house_president_election_cancelled', 'house_president_elections',
    v_election.id, v_actor, v_turn_id,
    jsonb_build_object('house', v_election.house_code),
    jsonb_build_object('status', 'cancelled')
  );
end;
$$;

revoke all on function public.start_house_president_election(text)
from public, anon;
revoke all on function public.nominate_house_president_candidate(uuid)
from public, anon;
revoke all on function public.vote_house_president_candidate(uuid, uuid)
from public, anon;
revoke all on function public.cancel_house_president_election(uuid)
from public, anon;
grant execute on function public.start_house_president_election(text)
to authenticated;
grant execute on function public.nominate_house_president_candidate(uuid)
to authenticated;
grant execute on function public.vote_house_president_candidate(uuid, uuid)
to authenticated;
grant execute on function public.cancel_house_president_election(uuid)
to authenticated;

comment on table public.legislative_bill_counters is
  'Contadores transacionais por Casa legislativa, tipo de proposicao e ano RPG.';
comment on table public.house_president_elections is
  'Eleicoes internas das presidencias; uma legislatura simulada corresponde a 12 turnos.';
comment on table public.house_president_votes is
  'Votos secretos da eleicao interna; cada membro ativo vota uma vez.';
comment on table public.legislative_acts is
  'Emendas constitucionais, decretos legislativos e resolucoes promulgados no simulador.';

commit;
