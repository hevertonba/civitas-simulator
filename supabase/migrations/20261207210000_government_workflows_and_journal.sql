-- CIVITAS | Fluxos institucionais, efeitos graduais e Diario Oficial simulado
-- Coeficientes sao regras de jogo, nao estimativas ou dados economicos reais.

begin;

create table public.official_publications (
  id uuid primary key default gen_random_uuid(),
  edition_number bigint generated always as identity unique,
  section text not null check (section in ('executive', 'legislative', 'judiciary')),
  document_type text not null,
  issuer_name text not null check (char_length(issuer_name) between 2 and 120),
  institution_code text references public.institutions(code),
  title text not null check (char_length(title) between 3 and 180),
  summary text not null check (char_length(summary) between 1 and 2000),
  full_text text not null check (char_length(full_text) between 1 and 20000),
  source_type text not null check (
    source_type in ('executive_act', 'law', 'bill_veto', 'judicial_case')
  ),
  source_id uuid not null,
  turn_id uuid not null references public.turns(id),
  published_by uuid not null references public.profiles(id),
  published_at_rpg timestamptz not null default public.current_simulated_at(),
  created_at timestamptz not null default now(),
  unique (source_type, source_id)
);

create index official_publications_edition_idx
on public.official_publications (edition_number desc);
create index official_publications_section_date_idx
on public.official_publications (section, published_at_rpg desc);

create table public.executive_acts (
  id uuid primary key default gen_random_uuid(),
  act_number bigint generated always as identity unique,
  institution_id uuid not null references public.institutions(id),
  act_type text not null check (
    act_type in ('decree', 'ministerial_order', 'administrative_act')
  ),
  title text not null check (char_length(title) between 3 and 180),
  summary text not null check (char_length(summary) between 1 and 2000),
  full_text text not null check (char_length(full_text) between 1 and 20000),
  policy_domain text not null check (
    policy_domain in ('economy', 'fiscal', 'health', 'education', 'security', 'social', 'administration')
  ),
  impact_direction text not null check (impact_direction in ('improve', 'worsen')),
  impact_strength smallint not null default 1 check (impact_strength between 1 and 3),
  status text not null default 'draft' check (status in ('draft', 'published')),
  introduced_turn_id uuid not null references public.turns(id),
  proposed_by uuid not null references public.profiles(id),
  signed_by uuid references public.profiles(id),
  signed_at timestamptz,
  created_at timestamptz not null default now(),
  check ((status = 'draft' and signed_by is null and signed_at is null)
    or (status = 'published' and signed_by is not null and signed_at is not null))
);

create index executive_acts_status_created_idx
on public.executive_acts (status, created_at desc);

create table public.judicial_cases (
  id uuid primary key default gen_random_uuid(),
  case_number bigint generated always as identity unique,
  case_type text not null check (
    case_type in ('constitutional', 'electoral')
  ),
  court_code text not null references public.institutions(code),
  title text not null check (char_length(title) between 5 and 180),
  respondent text not null check (char_length(respondent) between 2 and 160),
  facts text not null check (char_length(facts) between 20 and 5000),
  requested_relief text not null check (char_length(requested_relief) between 5 and 2000),
  status text not null default 'filed' check (status in ('filed', 'decided')),
  outcome text check (outcome in ('granted', 'denied', 'partial', 'dismissed')),
  decision_reason text check (decision_reason is null or char_length(decision_reason) between 20 and 5000),
  filed_turn_id uuid not null references public.turns(id),
  decided_turn_id uuid references public.turns(id),
  filed_by uuid not null references public.profiles(id),
  decided_by uuid references public.profiles(id),
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (
    (status = 'filed' and outcome is null and decided_by is null and decided_at is null)
    or
    (status = 'decided' and outcome is not null and decision_reason is not null
      and decided_by is not null and decided_turn_id is not null and decided_at is not null)
  ),
  check (
    (case_type = 'electoral' and court_code = 'electoral_court')
    or (case_type <> 'electoral' and court_code = 'supreme_court')
  )
);

create trigger judicial_cases_updated_at
before update on public.judicial_cases
for each row execute function public.set_updated_at();

create index judicial_cases_court_status_idx
on public.judicial_cases (court_code, status, created_at desc);

alter table public.bills
  add column if not exists origin_house text not null default 'chamber'
    check (origin_house in ('chamber', 'senate')),
  add column if not exists current_house text not null default 'chamber'
    check (current_house in ('chamber', 'senate', 'presidency', 'joint')),
  add column if not exists policy_domain text
    check (policy_domain is null or policy_domain in (
      'economy', 'fiscal', 'health', 'education', 'security', 'social', 'administration'
    )),
  add column if not exists impact_direction text
    check (impact_direction is null or impact_direction in ('improve', 'worsen')),
  add column if not exists impact_strength smallint not null default 1
    check (impact_strength between 1 and 3),
  add column if not exists veto_override_result text
    check (veto_override_result is null or veto_override_result in ('pending', 'sustained', 'overturned'));

create table public.bill_stage_votes (
  id uuid primary key default gen_random_uuid(),
  bill_id uuid not null references public.bills(id) on delete cascade,
  stage text not null check (stage in ('chamber', 'senate', 'veto_override')),
  profile_id uuid not null references public.profiles(id),
  vote text not null check (vote in ('yes', 'no', 'abstain')),
  turn_id uuid not null references public.turns(id),
  cast_at timestamptz not null default now(),
  unique (bill_id, stage, profile_id)
);

create index bill_stage_votes_bill_stage_idx
on public.bill_stage_votes (bill_id, stage);

create table public.simulation_effect_rules (
  id uuid primary key default gen_random_uuid(),
  policy_domain text not null check (
    policy_domain in ('economy', 'fiscal', 'health', 'education', 'security', 'social', 'administration')
  ),
  indicator_code text not null references public.indicators(code),
  improvement_delta numeric(12,6) not null check (improvement_delta <> 0),
  max_delta_per_turn numeric(12,6) not null default 0.25
    check (max_delta_per_turn > 0),
  version integer not null default 1 check (version > 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (policy_domain, indicator_code, version)
);

create unique index one_active_effect_rule
on public.simulation_effect_rules (policy_domain, indicator_code)
where is_active;

create table public.simulation_effect_events (
  id uuid primary key default gen_random_uuid(),
  source_type text not null check (source_type in ('executive_act', 'law')),
  source_id uuid not null,
  turn_id uuid not null references public.turns(id),
  indicator_id uuid not null references public.indicators(id),
  policy_domain text not null,
  impact_direction text not null check (impact_direction in ('improve', 'worsen')),
  impact_strength smallint not null check (impact_strength between 1 and 3),
  coefficient numeric(12,6) not null,
  proposed_delta numeric(12,6) not null,
  applied_delta numeric(12,6) not null default 0,
  previous_value numeric(24,8),
  resulting_value numeric(24,8),
  status text not null check (
    status in ('applied', 'awaiting_baseline', 'turn_cap_reached', 'clamped')
  ),
  formula_version integer not null,
  created_at timestamptz not null default now(),
  unique (source_type, source_id, indicator_id)
);

create index simulation_effect_events_turn_indicator_idx
on public.simulation_effect_events (turn_id, indicator_id, status);

alter table public.official_publications enable row level security;
alter table public.executive_acts enable row level security;
alter table public.judicial_cases enable row level security;
alter table public.bill_stage_votes enable row level security;
alter table public.simulation_effect_rules enable row level security;
alter table public.simulation_effect_events enable row level security;

create policy "official_publications_read_public"
on public.official_publications for select to anon, authenticated using (true);

create policy "executive_acts_read_public"
on public.executive_acts for select to anon, authenticated using (true);

create policy "judicial_cases_read_public"
on public.judicial_cases for select to anon, authenticated using (true);

create policy "bill_stage_votes_read_public"
on public.bill_stage_votes for select to anon, authenticated using (true);

create policy "simulation_effect_rules_read_authenticated"
on public.simulation_effect_rules for select to authenticated using (true);

create policy "simulation_effect_events_read_public"
on public.simulation_effect_events for select to anon, authenticated using (true);

grant select on public.official_publications, public.executive_acts,
  public.judicial_cases, public.bill_stage_votes,
  public.simulation_effect_events to anon, authenticated;
grant select on public.simulation_effect_rules to authenticated;

revoke insert, update, delete on public.official_publications,
  public.executive_acts, public.judicial_cases, public.bill_stage_votes,
  public.simulation_effect_rules, public.simulation_effect_events
from anon, authenticated;
revoke insert on public.bills from authenticated;

insert into public.simulation_effect_rules (
  policy_domain,
  indicator_code,
  improvement_delta,
  max_delta_per_turn,
  version,
  is_active
)
values
  ('economy', 'inflation', -0.02, 0.25, 1, true),
  ('economy', 'unemployment', -0.03, 0.25, 1, true),
  ('fiscal', 'public_debt_gdp', -0.02, 0.25, 1, true),
  ('health', 'health_quality', 0.10, 0.25, 1, true),
  ('education', 'education_quality', 0.10, 0.25, 1, true),
  ('security', 'security_index', 0.10, 0.25, 1, true),
  ('social', 'poverty', -0.10, 0.25, 1, true),
  ('administration', 'presidential_approval', 0.10, 0.25, 1, true)
on conflict (policy_domain, indicator_code, version) do nothing;

comment on table public.simulation_effect_rules is
  'Coeficientes abstratos e versionados do motor CIVITAS; nao sao estimativas economicas reais.';
comment on table public.simulation_effect_events is
  'Trilha auditavel de deltas propostos, aplicados, limitados ou aguardando baseline.';

create or replace function public._has_current_office(
  p_profile_id uuid,
  p_institution_code text,
  p_office_code text
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.mandates m
    join public.offices o on o.id = m.office_id
    join public.institutions i on i.id = o.institution_id
    join public.national_state ns on ns.id = 1
    join public.turns t on t.id = ns.current_turn_id
    where m.profile_id = p_profile_id
      and m.status = 'active'
      and m.start_turn <= t.turn_number
      and (m.end_turn is null or m.end_turn >= t.turn_number)
      and i.code = p_institution_code
      and o.code = p_office_code
      and i.is_active
      and o.is_active
  );
$$;

create or replace function public.has_current_mandate(
  p_institution_code text,
  p_office_code text
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select auth.uid()) is not null
    and public._has_current_office(
      (select auth.uid()),
      p_institution_code,
      p_office_code
    );
$$;

revoke all on function public._has_current_office(uuid, text, text)
from public, anon, authenticated;
revoke all on function public.has_current_mandate(text, text)
from public, anon;
grant execute on function public.has_current_mandate(text, text)
to authenticated;

create or replace function public._log_government_event(
  p_event_type text,
  p_table_name text,
  p_record_id uuid,
  p_actor uuid,
  p_turn_id uuid,
  p_input jsonb,
  p_output jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.simulation_logs (
    turn_id,
    engine_version,
    event_type,
    input_snapshot,
    output_snapshot
  )
  values (
    p_turn_id,
    '0.3',
    p_event_type,
    coalesce(p_input, '{}'::jsonb),
    coalesce(p_output, '{}'::jsonb)
  );

  insert into public.audit_logs (
    actor_profile_id,
    operation,
    table_name,
    record_id,
    details
  )
  values (
    p_actor,
    p_event_type,
    p_table_name,
    p_record_id::text,
    jsonb_build_object(
      'turn_id', p_turn_id,
      'input', coalesce(p_input, '{}'::jsonb),
      'output', coalesce(p_output, '{}'::jsonb)
    )
  );
end;
$$;

revoke all on function public._log_government_event(text, text, uuid, uuid, uuid, jsonb, jsonb)
from public, anon, authenticated;

create or replace function public._publish_official_record(
  p_section text,
  p_document_type text,
  p_issuer_name text,
  p_institution_code text,
  p_title text,
  p_summary text,
  p_full_text text,
  p_source_type text,
  p_source_id uuid,
  p_turn_id uuid,
  p_published_by uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_publication_id uuid;
begin
  insert into public.official_publications (
    section,
    document_type,
    issuer_name,
    institution_code,
    title,
    summary,
    full_text,
    source_type,
    source_id,
    turn_id,
    published_by
  )
  values (
    p_section,
    p_document_type,
    p_issuer_name,
    p_institution_code,
    p_title,
    p_summary,
    p_full_text,
    p_source_type,
    p_source_id,
    p_turn_id,
    p_published_by
  )
  on conflict (source_type, source_id) do nothing
  returning id into v_publication_id;

  if v_publication_id is null then
    select id into v_publication_id
    from public.official_publications
    where source_type = p_source_type
      and source_id = p_source_id;
  end if;

  return v_publication_id;
end;
$$;

revoke all on function public._publish_official_record(text, text, text, text, text, text, text, text, uuid, uuid, uuid)
from public, anon, authenticated;

create or replace function public._apply_policy_effects(
  p_source_type text,
  p_source_id uuid,
  p_turn_id uuid,
  p_policy_domain text,
  p_direction text,
  p_strength smallint
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rule record;
  v_indicator_id uuid;
  v_current numeric(24,8);
  v_next numeric(24,8);
  v_proposed numeric(12,6);
  v_applied numeric(12,6);
  v_used numeric(12,6);
  v_room numeric(12,6);
  v_status text;
  v_applied_count integer := 0;
  v_waiting_count integer := 0;
begin
  if p_source_type not in ('executive_act', 'law')
    or p_direction not in ('improve', 'worsen')
    or p_strength not between 1 and 3 then
    raise exception 'Parametros de impacto invalidos';
  end if;

  if exists (
    select 1 from public.simulation_effect_events e
    where e.source_type = p_source_type and e.source_id = p_source_id
  ) then
    return jsonb_build_object('status', 'already_processed');
  end if;

  for v_rule in
    select r.*, i.id as indicator_id, i.min_value, i.max_value
    from public.simulation_effect_rules r
    join public.indicators i on i.code = r.indicator_code
    where r.policy_domain = p_policy_domain
      and r.is_active
    order by r.indicator_code
  loop
    v_indicator_id := v_rule.indicator_id;
    v_proposed := v_rule.improvement_delta * p_strength;
    if p_direction = 'worsen' then
      v_proposed := -v_proposed;
    end if;

    select iv.value into v_current
    from public.indicator_values iv
    where iv.indicator_id = v_indicator_id
    for update;

    if not found then
      insert into public.simulation_effect_events (
        source_type, source_id, turn_id, indicator_id, policy_domain,
        impact_direction, impact_strength, coefficient, proposed_delta,
        applied_delta, status, formula_version
      )
      values (
        p_source_type, p_source_id, p_turn_id, v_indicator_id, p_policy_domain,
        p_direction, p_strength, v_rule.improvement_delta, v_proposed,
        0, 'awaiting_baseline', v_rule.version
      );
      v_waiting_count := v_waiting_count + 1;
      continue;
    end if;

    select coalesce(sum(abs(e.applied_delta)), 0)
    into v_used
    from public.simulation_effect_events e
    where e.turn_id = p_turn_id
      and e.indicator_id = v_indicator_id
      and e.status = 'applied';

    v_room := greatest(0, v_rule.max_delta_per_turn - v_used);
    v_applied := sign(v_proposed) * least(abs(v_proposed), v_room);
    v_next := v_current + v_applied;

    if v_rule.min_value is not null then
      v_next := greatest(v_next, v_rule.min_value);
    end if;
    if v_rule.max_value is not null then
      v_next := least(v_next, v_rule.max_value);
    end if;

    v_applied := v_next - v_current;
    if v_applied <> 0 then
      v_status := 'applied';
      update public.indicator_values
      set value = v_next,
          reference_turn_id = p_turn_id,
          updated_at = statement_timestamp()
      where indicator_id = v_indicator_id;

      insert into public.indicator_history as history (
        indicator_id, turn_id, value, change_value, source
      )
      values (
        v_indicator_id, p_turn_id, v_next, v_applied, 'government_engine'
      )
      on conflict (indicator_id, turn_id) do update
      set value = excluded.value,
          change_value = coalesce(history.change_value, 0)
            + excluded.change_value,
          source = case
            when history.source in ('simulation', 'government_engine')
              then 'government_engine'
            else 'mixed'
          end;
      v_applied_count := v_applied_count + 1;
    elsif v_room = 0 then
      v_status := 'turn_cap_reached';
    else
      v_status := 'clamped';
    end if;

    insert into public.simulation_effect_events (
      source_type, source_id, turn_id, indicator_id, policy_domain,
      impact_direction, impact_strength, coefficient, proposed_delta,
      applied_delta, previous_value, resulting_value, status, formula_version
    )
    values (
      p_source_type, p_source_id, p_turn_id, v_indicator_id, p_policy_domain,
      p_direction, p_strength, v_rule.improvement_delta, v_proposed,
      v_applied, v_current, v_next, v_status, v_rule.version
    );
  end loop;

  return jsonb_build_object(
    'status', 'processed',
    'applied_indicators', v_applied_count,
    'awaiting_baseline', v_waiting_count
  );
end;
$$;

revoke all on function public._apply_policy_effects(text, uuid, uuid, text, text, smallint)
from public, anon, authenticated;

create or replace function public.create_executive_act(
  p_act_type text,
  p_title text,
  p_summary text,
  p_full_text text,
  p_policy_domain text,
  p_direction text,
  p_strength smallint
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_turn_id uuid;
  v_institution_id uuid;
  v_act_id uuid;
begin
  if v_actor is null then
    raise exception 'Autenticacao obrigatoria' using errcode = '42501';
  end if;
  if p_act_type is null or p_act_type not in ('decree', 'ministerial_order', 'administrative_act')
    or char_length(trim(coalesce(p_title, ''))) not between 3 and 180
    or char_length(trim(coalesce(p_summary, ''))) not between 1 and 2000
    or char_length(trim(coalesce(p_full_text, ''))) not between 1 and 20000
    or p_policy_domain is null
    or p_policy_domain not in ('economy', 'fiscal', 'health', 'education', 'security', 'social', 'administration')
    or p_direction is null
    or p_direction not in ('improve', 'worsen')
    or p_strength not between 1 and 3 then
    raise exception 'Confira o tipo, o conteudo e o impacto indicado para o ato';
  end if;

  select t.id into v_turn_id
  from public.national_state ns
  join public.turns t on t.id = ns.current_turn_id
  where ns.id = 1 and t.status = 'open';
  if v_turn_id is null then
    raise exception 'Nao ha turno aberto para protocolar o ato';
  end if;

  select i.id into v_institution_id
  from public.mandates m
  join public.offices o on o.id = m.office_id
  join public.institutions i on i.id = o.institution_id
  join public.turns t on t.id = v_turn_id
  where m.profile_id = v_actor
    and m.status = 'active'
    and m.start_turn <= t.turn_number
    and (m.end_turn is null or m.end_turn >= t.turn_number)
    and i.branch = 'executive'
    and i.is_active
    and o.is_active
    and (
      (p_act_type = 'decree' and o.code = 'president')
      or (p_act_type = 'ministerial_order' and o.code = 'minister')
      or (p_act_type = 'administrative_act' and o.code in ('president', 'minister'))
    )
  order by case when o.code = 'president' then 0 else 1 end
  limit 1;

  if v_institution_id is null then
    raise exception 'Seu mandato executivo nao tem competencia para protocolar este tipo de ato'
      using errcode = '42501';
  end if;

  insert into public.executive_acts (
    institution_id, act_type, title, summary, full_text, policy_domain,
    impact_direction, impact_strength, introduced_turn_id, proposed_by
  )
  values (
    v_institution_id, p_act_type, trim(p_title), trim(p_summary), trim(p_full_text),
    p_policy_domain, p_direction, p_strength, v_turn_id, v_actor
  )
  returning id into v_act_id;

  perform public._log_government_event(
    'executive_act_proposed',
    'executive_acts',
    v_act_id,
    v_actor,
    v_turn_id,
    jsonb_build_object('type', p_act_type, 'domain', p_policy_domain),
    jsonb_build_object('status', 'draft')
  );

  return v_act_id;
end;
$$;

create or replace function public.sign_executive_act(p_act_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_act public.executive_acts;
  v_turn_id uuid;
  v_issuer text;
  v_institution_code text;
  v_effects jsonb;
begin
  if v_actor is null then
    raise exception 'Autenticacao obrigatoria' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtext('civitas-government-engine'));

  select * into v_act
  from public.executive_acts a
  where a.id = p_act_id
  for update;
  if not found or v_act.status <> 'draft' then
    raise exception 'O ato nao esta disponivel para assinatura';
  end if;

  select t.id into v_turn_id
  from public.national_state ns
  join public.turns t on t.id = ns.current_turn_id
  where ns.id = 1 and t.status = 'open';
  if v_turn_id is null then
    raise exception 'Nao ha turno aberto para assinar o ato';
  end if;

  if not (
    (v_act.act_type = 'decree'
      and public._has_current_office(v_actor, 'presidency', 'president'))
    or (v_act.act_type = 'ministerial_order'
      and public._has_current_office(v_actor, 'federal_cabinet', 'minister'))
    or (v_act.act_type = 'administrative_act'
      and (
        public._has_current_office(v_actor, 'presidency', 'president')
        or public._has_current_office(v_actor, 'federal_cabinet', 'minister')
      ))
  ) then
    raise exception 'Seu mandato nao pode assinar este ato'
      using errcode = '42501';
  end if;

  select i.code, i.name into v_institution_code, v_issuer
  from public.institutions i
  where i.id = v_act.institution_id;

  update public.executive_acts
  set status = 'published',
      signed_by = v_actor,
      signed_at = statement_timestamp()
  where id = v_act.id;

  perform public._publish_official_record(
    'executive',
    v_act.act_type,
    v_issuer,
    v_institution_code,
    v_act.title,
    v_act.summary,
    v_act.full_text,
    'executive_act',
    v_act.id,
    v_turn_id,
    v_actor
  );

  v_effects := public._apply_policy_effects(
    'executive_act',
    v_act.id,
    v_turn_id,
    v_act.policy_domain,
    v_act.impact_direction,
    v_act.impact_strength
  );

  perform public._log_government_event(
    'executive_act_published',
    'executive_acts',
    v_act.id,
    v_actor,
    v_turn_id,
    jsonb_build_object('type', v_act.act_type, 'domain', v_act.policy_domain),
    jsonb_build_object('status', 'published', 'effects', v_effects)
  );

  return v_effects;
end;
$$;

create or replace function public.introduce_government_bill(
  p_title text,
  p_summary text,
  p_full_text text,
  p_origin_house text,
  p_policy_domain text,
  p_direction text,
  p_strength smallint
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_turn_id uuid;
  v_bill_id uuid;
  v_office_code text;
begin
  if v_actor is null then
    raise exception 'Autenticacao obrigatoria' using errcode = '42501';
  end if;
  if char_length(trim(coalesce(p_title, ''))) not between 3 and 180
    or char_length(trim(coalesce(p_summary, ''))) not between 1 and 2000
    or char_length(trim(coalesce(p_full_text, ''))) not between 1 and 20000
    or p_origin_house is null
    or p_origin_house not in ('chamber', 'senate')
    or p_policy_domain is null
    or p_policy_domain not in ('economy', 'fiscal', 'health', 'education', 'security', 'social', 'administration')
    or p_direction is null
    or p_direction not in ('improve', 'worsen')
    or p_strength not between 1 and 3 then
    raise exception 'Confira os dados, a casa de origem e o impacto da proposicao';
  end if;

  select t.id into v_turn_id
  from public.national_state ns
  join public.turns t on t.id = ns.current_turn_id
  where ns.id = 1 and t.status = 'open';
  if v_turn_id is null then
    raise exception 'Nao ha turno aberto para protocolar a proposicao';
  end if;

  v_office_code := case when p_origin_house = 'chamber' then 'federal_deputy' else 'senator' end;
  if not public._has_current_office(
    v_actor,
    p_origin_house,
    v_office_code
  ) then
    raise exception 'Somente membro com mandato ativo na casa de origem pode protocolar'
      using errcode = '42501';
  end if;

  insert into public.bills (
    title, summary, full_text, author_id, status, introduced_turn_id,
    origin_house, current_house, policy_domain, impact_direction, impact_strength
  )
  values (
    trim(p_title), trim(p_summary), trim(p_full_text), v_actor, 'introduced',
    v_turn_id, p_origin_house, p_origin_house, p_policy_domain, p_direction, p_strength
  )
  returning id into v_bill_id;

  perform public._log_government_event(
    'bill_introduced',
    'bills',
    v_bill_id,
    v_actor,
    v_turn_id,
    jsonb_build_object('origin_house', p_origin_house, 'domain', p_policy_domain),
    jsonb_build_object('status', 'introduced')
  );

  return v_bill_id;
end;
$$;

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
  v_office_code text;
begin
  if v_actor is null then
    raise exception 'Autenticacao obrigatoria' using errcode = '42501';
  end if;
  if p_next_stage is null or p_next_stage not in ('committee', 'plenary') then
    raise exception 'Etapa legislativa invalida';
  end if;

  perform pg_advisory_xact_lock(hashtext('civitas-government-engine'));

  select * into v_bill
  from public.bills b
  where b.id = p_bill_id
  for update;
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
  v_office_code := case when v_house = 'chamber' then 'federal_deputy' else 'senator' end;
  if v_house not in ('chamber', 'senate')
    or not public._has_current_office(v_actor, v_house, v_office_code) then
    raise exception 'Tramitacao reservada a membro ativo da casa responsavel'
      using errcode = '42501';
  end if;

  if not (
    (v_bill.status in ('draft', 'introduced') and p_next_stage = 'committee')
    or (v_bill.status = 'committee' and p_next_stage = 'plenary')
  ) then
    raise exception 'A proposicao nao pode avancar para essa etapa';
  end if;

  update public.bills
  set status = p_next_stage::public.bill_status
  where id = v_bill.id;

  perform public._log_government_event(
    'bill_stage_advanced',
    'bills',
    v_bill.id,
    v_actor,
    v_turn_id,
    jsonb_build_object('from', v_bill.status),
    jsonb_build_object('to', p_next_stage, 'house', v_house)
  );
end;
$$;

create or replace function public._enact_bill(
  p_bill_id uuid,
  p_actor uuid,
  p_turn_id uuid,
  p_issuer_name text,
  p_institution_code text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_bill public.bills;
  v_law_id uuid;
  v_year integer;
  v_law_number text;
  v_effects jsonb;
begin
  select * into v_bill
  from public.bills b
  where b.id = p_bill_id
  for update;
  if not found or v_bill.full_text is null then
    raise exception 'A proposicao nao contem texto integral para promulgacao';
  end if;

  select t.simulated_year into v_year
  from public.turns t
  where t.id = p_turn_id;
  v_law_number := 'CIV-' || v_year::text || '-' || upper(left(replace(v_bill.id::text, '-', ''), 8));

  insert into public.laws (
    bill_id, law_number, title, full_text, enacted_turn_id, effective_turn_id
  )
  values (
    v_bill.id, v_law_number, v_bill.title, v_bill.full_text, p_turn_id, p_turn_id
  )
  on conflict (bill_id) do nothing
  returning id into v_law_id;

  if v_law_id is null then
    select id into v_law_id from public.laws where bill_id = v_bill.id;
  end if;

  update public.bills
  set status = 'enacted',
      current_house = 'presidency',
      decided_turn_id = p_turn_id
  where id = v_bill.id;

  perform public._publish_official_record(
    'legislative',
    'law',
    p_issuer_name,
    p_institution_code,
    v_bill.title,
    v_bill.summary,
    v_bill.full_text,
    'law',
    v_law_id,
    p_turn_id,
    p_actor
  );

  v_effects := public._apply_policy_effects(
    'law',
    v_law_id,
    p_turn_id,
    v_bill.policy_domain,
    v_bill.impact_direction,
    v_bill.impact_strength
  );

  perform public._log_government_event(
    'bill_enacted',
    'laws',
    v_law_id,
    p_actor,
    p_turn_id,
    jsonb_build_object('bill_id', v_bill.id, 'law_number', v_law_number),
    jsonb_build_object('status', 'enacted', 'effects', v_effects)
  );

  return v_law_id;
end;
$$;

revoke all on function public._enact_bill(uuid, uuid, uuid, text, text)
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
  v_eligible integer;
  v_quorum integer;
  v_cast integer;
  v_yes integer;
  v_no integer;
begin
  if v_actor is null then
    raise exception 'Autenticacao obrigatoria' using errcode = '42501';
  end if;
  if p_vote is null or p_vote not in ('yes', 'no', 'abstain') then
    raise exception 'Voto invalido';
  end if;

  perform pg_advisory_xact_lock(hashtext('civitas-government-engine'));

  select * into v_bill
  from public.bills b
  where b.id = p_bill_id
  for update;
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
    v_stage := v_bill.current_house;
    if not public._has_current_office(
      v_actor,
      v_stage,
      case when v_stage = 'chamber' then 'federal_deputy' else 'senator' end
    ) then
      raise exception 'Voto reservado a membro ativo da casa em deliberacao'
        using errcode = '42501';
    end if;
  elsif v_bill.status = 'vetoed'
    and v_bill.current_house = 'joint'
    and v_bill.veto_override_result = 'pending' then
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

  if v_stage = 'veto_override' then
    select count(distinct m.profile_id)::integer into v_eligible
    from public.mandates m
    join public.offices o on o.id = m.office_id
    join public.institutions i on i.id = o.institution_id
    join public.turns t on t.id = (select current_turn_id from public.national_state where id = 1)
    where m.status = 'active'
      and m.start_turn <= t.turn_number
      and (m.end_turn is null or m.end_turn >= t.turn_number)
      and (
        (i.code = 'chamber' and o.code = 'federal_deputy')
        or (i.code = 'senate' and o.code = 'senator')
      )
      and i.is_active
      and o.is_active;
  else
    select count(distinct m.profile_id)::integer into v_eligible
    from public.mandates m
    join public.offices o on o.id = m.office_id
    join public.institutions i on i.id = o.institution_id
    join public.turns t on t.id = (select current_turn_id from public.national_state where id = 1)
    where m.status = 'active'
      and m.start_turn <= t.turn_number
      and (m.end_turn is null or m.end_turn >= t.turn_number)
      and i.code = v_stage
      and o.code = case when v_stage = 'chamber' then 'federal_deputy' else 'senator' end
      and i.is_active
      and o.is_active;
  end if;

  if v_eligible < 1 then
    raise exception 'Nao ha mandatos ativos suficientes para constituir a votacao';
  end if;
  v_quorum := (v_eligible / 2) + 1;

  select count(*)::integer,
         count(*) filter (where vote = 'yes')::integer,
         count(*) filter (where vote = 'no')::integer
  into v_cast, v_yes, v_no
  from public.bill_stage_votes
  where bill_id = v_bill.id and stage = v_stage;

  if v_cast < v_quorum then
    perform public._log_government_event(
      'bill_vote_cast',
      'bill_stage_votes',
      v_bill.id,
      v_actor,
      v_turn_id,
      jsonb_build_object('stage', v_stage, 'vote', p_vote),
      jsonb_build_object('votes_cast', v_cast, 'quorum', v_quorum, 'status', 'pending')
    );
    return jsonb_build_object(
      'status', 'pending', 'votes_cast', v_cast, 'quorum', v_quorum,
      'yes', v_yes, 'no', v_no
    );
  end if;

  if v_stage = 'veto_override' then
    if v_yes >= v_quorum then
      perform public._enact_bill(
        v_bill.id,
        v_actor,
        v_turn_id,
        'Congresso Nacional',
        null
      );
      update public.bills
      set veto_override_result = 'overturned'
      where id = v_bill.id;
      return jsonb_build_object(
        'status', 'enacted', 'votes_cast', v_cast, 'quorum', v_quorum,
        'yes', v_yes, 'no', v_no
      );
    end if;

    update public.bills
    set veto_override_result = 'sustained',
        decided_turn_id = v_turn_id
    where id = v_bill.id;

    perform public._log_government_event(
      'bill_veto_sustained',
      'bills',
      v_bill.id,
      v_actor,
      v_turn_id,
      jsonb_build_object('yes', v_yes, 'no', v_no),
      jsonb_build_object('status', 'veto_sustained')
    );

    return jsonb_build_object(
      'status', 'veto_sustained', 'votes_cast', v_cast, 'quorum', v_quorum,
      'yes', v_yes, 'no', v_no
    );
  end if;

  if v_yes <= v_no then
    update public.bills
    set status = 'rejected', current_house = v_stage, decided_turn_id = v_turn_id
    where id = v_bill.id;
    perform public._log_government_event(
      'bill_rejected',
      'bills',
      v_bill.id,
      v_actor,
      v_turn_id,
      jsonb_build_object('stage', v_stage, 'yes', v_yes, 'no', v_no),
      jsonb_build_object('status', 'rejected')
    );
    return jsonb_build_object(
      'status', 'rejected', 'votes_cast', v_cast, 'quorum', v_quorum,
      'yes', v_yes, 'no', v_no
    );
  end if;

  if v_stage = 'chamber' then
    update public.bills
    set status = 'committee', current_house = 'senate'
    where id = v_bill.id;
    perform public._log_government_event(
      'bill_passed_chamber',
      'bills',
      v_bill.id,
      v_actor,
      v_turn_id,
      jsonb_build_object('yes', v_yes, 'no', v_no),
      jsonb_build_object('next_house', 'senate', 'status', 'committee')
    );
    return jsonb_build_object(
      'status', 'passed_chamber', 'next_house', 'senate',
      'votes_cast', v_cast, 'quorum', v_quorum, 'yes', v_yes, 'no', v_no
    );
  end if;

  update public.bills
  set status = 'approved', current_house = 'presidency'
  where id = v_bill.id;
  perform public._log_government_event(
    'bill_passed_senate',
    'bills',
    v_bill.id,
    v_actor,
    v_turn_id,
    jsonb_build_object('yes', v_yes, 'no', v_no),
    jsonb_build_object('next_stage', 'presidency', 'status', 'approved')
  );
  return jsonb_build_object(
    'status', 'approved', 'next_stage', 'presidency',
    'votes_cast', v_cast, 'quorum', v_quorum, 'yes', v_yes, 'no', v_no
  );
end;
$$;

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
  if p_decision is null or p_decision not in ('sanction', 'veto')
    or char_length(trim(coalesce(p_reason, ''))) > 2000
    or (p_decision = 'veto' and char_length(trim(coalesce(p_reason, ''))) < 20) then
    raise exception 'Informe sancao ou veto e a justificativa correspondente';
  end if;

  perform pg_advisory_xact_lock(hashtext('civitas-government-engine'));

  select * into v_bill
  from public.bills b
  where b.id = p_bill_id
  for update;
  if not found or v_bill.status <> 'approved' then
    raise exception 'Somente proposicao aprovada pelo Congresso pode seguir para a Presidencia';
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

  select p.display_name into v_president_name
  from public.profiles p where p.id = v_actor;

  if p_decision = 'sanction' then
    v_law_id := public._enact_bill(
      v_bill.id,
      v_actor,
      v_turn_id,
      coalesce(v_president_name, 'Presidencia da Republica'),
      'presidency'
    );
  else
    update public.bills
    set status = 'vetoed',
        current_house = 'joint',
        veto_override_result = 'pending',
        decided_turn_id = v_turn_id
    where id = v_bill.id;

    perform public._publish_official_record(
      'executive',
      'veto',
      coalesce(v_president_name, 'Presidencia da Republica'),
      'presidency',
      'Veto: ' || v_bill.title,
      left(trim(p_reason), 2000),
      trim(p_reason),
      'bill_veto',
      v_bill.id,
      v_turn_id,
      v_actor
    );

    perform public._log_government_event(
      'bill_vetoed',
      'bills',
      v_bill.id,
      v_actor,
      v_turn_id,
      jsonb_build_object('bill_id', v_bill.id),
      jsonb_build_object('status', 'vetoed', 'reason', trim(p_reason))
    );
  end if;

  return v_law_id;
end;
$$;

create or replace function public.file_judicial_case(
  p_case_type text,
  p_title text,
  p_respondent text,
  p_facts text,
  p_requested_relief text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_turn_id uuid;
  v_court_code text;
  v_case_id uuid;
begin
  if v_actor is null then
    raise exception 'Autenticacao obrigatoria' using errcode = '42501';
  end if;
  if p_case_type is null or p_case_type not in ('constitutional', 'electoral')
    or char_length(trim(coalesce(p_title, ''))) not between 5 and 180
    or char_length(trim(coalesce(p_respondent, ''))) not between 2 and 160
    or char_length(trim(coalesce(p_facts, ''))) not between 20 and 5000
    or char_length(trim(coalesce(p_requested_relief, ''))) not between 5 and 2000 then
    raise exception 'Confira a classe, as partes e os fundamentos simulados';
  end if;

  if not exists (
    select 1 from public.characters c where c.profile_id = v_actor
  ) then
    raise exception 'Crie um personagem antes de protocolar um processo'
      using errcode = '42501';
  end if;

  select t.id into v_turn_id
  from public.national_state ns
  join public.turns t on t.id = ns.current_turn_id
  where ns.id = 1 and t.status = 'open';
  if v_turn_id is null then
    raise exception 'Nao ha turno aberto para protocolar o processo';
  end if;

  v_court_code := case when p_case_type = 'electoral'
    then 'electoral_court' else 'supreme_court' end;

  if not exists (
    select 1 from public.institutions i
    where i.code = v_court_code and i.is_active
  ) then
    raise exception 'O tribunal correspondente nao esta cadastrado';
  end if;

  insert into public.judicial_cases (
    case_type, court_code, title, respondent, facts, requested_relief,
    filed_turn_id, filed_by
  )
  values (
    p_case_type, v_court_code, trim(p_title), trim(p_respondent),
    trim(p_facts), trim(p_requested_relief), v_turn_id, v_actor
  )
  returning id into v_case_id;

  perform public._log_government_event(
    'judicial_case_filed',
    'judicial_cases',
    v_case_id,
    v_actor,
    v_turn_id,
    jsonb_build_object('case_type', p_case_type, 'court', v_court_code),
    jsonb_build_object('status', 'filed')
  );

  return v_case_id;
end;
$$;

create or replace function public.decide_judicial_case(
  p_case_id uuid,
  p_outcome text,
  p_reason text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_case public.judicial_cases;
  v_turn_id uuid;
  v_turn_number integer;
  v_judge_name text;
  v_institution_name text;
  v_publication_id uuid;
begin
  if v_actor is null then
    raise exception 'Autenticacao obrigatoria' using errcode = '42501';
  end if;
  if p_outcome is null or p_outcome not in ('granted', 'denied', 'partial', 'dismissed')
    or char_length(trim(coalesce(p_reason, ''))) not between 20 and 5000 then
    raise exception 'Informe um resultado e uma fundamentacao entre 20 e 5.000 caracteres';
  end if;

  perform pg_advisory_xact_lock(hashtext('civitas-government-engine'));

  select * into v_case
  from public.judicial_cases c
  where c.id = p_case_id
  for update;
  if not found or v_case.status <> 'filed' then
    raise exception 'O processo nao esta pendente de decisao';
  end if;

  if not public._has_current_office(
    v_actor,
    v_case.court_code,
    case when v_case.court_code = 'electoral_court'
      then 'electoral_judge' else 'supreme_judge' end
  ) then
    raise exception 'Somente magistrado com mandato ativo no tribunal pode decidir'
      using errcode = '42501';
  end if;

  select t.id, t.turn_number into v_turn_id, v_turn_number
  from public.national_state ns
  join public.turns t on t.id = ns.current_turn_id
  where ns.id = 1 and t.status = 'open';
  if v_turn_id is null then
    raise exception 'Nao ha turno aberto para decidir o processo';
  end if;

  select p.display_name into v_judge_name
  from public.profiles p where p.id = v_actor;

  select i.name into v_institution_name
  from public.institutions i where i.code = v_case.court_code;

  update public.judicial_cases
  set status = 'decided',
      outcome = p_outcome,
      decision_reason = trim(p_reason),
      decided_turn_id = v_turn_id,
      decided_by = v_actor,
      decided_at = statement_timestamp()
  where id = v_case.id;

  v_publication_id := public._publish_official_record(
    'judiciary',
    'judicial_decision',
    v_institution_name,
    v_case.court_code,
    'Decisao: ' || v_case.title,
    left(trim(p_reason), 2000),
    trim(p_reason),
    'judicial_case',
    v_case.id,
    v_turn_id,
    v_actor
  );

  perform public._log_government_event(
    'judicial_case_decided',
    'judicial_cases',
    v_case.id,
    v_actor,
    v_turn_id,
    jsonb_build_object('outcome', p_outcome, 'judge', v_judge_name),
    jsonb_build_object(
      'status', 'decided',
      'publication_id', v_publication_id,
      'turn_number', v_turn_number
    )
  );

  return v_publication_id;
end;
$$;

revoke all on function public.create_executive_act(text, text, text, text, text, text, smallint)
from public, anon;
revoke all on function public.sign_executive_act(uuid)
from public, anon;
revoke all on function public.introduce_government_bill(text, text, text, text, text, text, smallint)
from public, anon;
revoke all on function public.advance_legislative_bill(uuid, text)
from public, anon;
revoke all on function public.cast_legislative_vote(uuid, text)
from public, anon;
revoke all on function public.decide_government_bill(uuid, text, text)
from public, anon;
revoke all on function public.file_judicial_case(text, text, text, text, text)
from public, anon;
revoke all on function public.decide_judicial_case(uuid, text, text)
from public, anon;

grant execute on function public.create_executive_act(text, text, text, text, text, text, smallint)
to authenticated;
grant execute on function public.sign_executive_act(uuid)
to authenticated;
grant execute on function public.introduce_government_bill(text, text, text, text, text, text, smallint)
to authenticated;
grant execute on function public.advance_legislative_bill(uuid, text)
to authenticated;
grant execute on function public.cast_legislative_vote(uuid, text)
to authenticated;
grant execute on function public.decide_government_bill(uuid, text, text)
to authenticated;
grant execute on function public.file_judicial_case(text, text, text, text, text)
to authenticated;
grant execute on function public.decide_judicial_case(uuid, text, text)
to authenticated;

commit;
