-- CIVITAS | Nomeacoes ministeriais e agenda legislativa presidencial
-- Fluxos administrativos auditaveis; proposicoes preservam tramitacao parlamentar.

begin;

alter table public.official_publications
  drop constraint if exists official_publications_source_type_check;

alter table public.official_publications
  add constraint official_publications_source_type_check
  check (source_type in (
    'executive_act',
    'executive_appointment',
    'executive_dismissal',
    'law',
    'bill_veto',
    'judicial_case'
  ));

create table public.executive_minister_appointments (
  id uuid primary key default gen_random_uuid(),
  mandate_id uuid not null unique references public.mandates(id),
  portfolio text not null check (char_length(trim(portfolio)) between 2 and 80),
  appointed_by uuid not null references public.profiles(id),
  appointed_turn_id uuid not null references public.turns(id),
  dismissed_by uuid references public.profiles(id),
  dismissed_turn_id uuid references public.turns(id),
  dismissal_reason text check (
    dismissal_reason is null
    or char_length(trim(dismissal_reason)) between 20 and 2000
  ),
  created_at timestamptz not null default now(),
  check (
    (dismissed_by is null and dismissed_turn_id is null and dismissal_reason is null)
    or
    (dismissed_by is not null and dismissed_turn_id is not null and dismissal_reason is not null)
  )
);

create unique index executive_minister_active_portfolio_idx
on public.executive_minister_appointments (lower(trim(portfolio)))
where dismissed_turn_id is null;

create index executive_minister_appointments_turn_idx
on public.executive_minister_appointments (appointed_turn_id desc);

alter table public.executive_minister_appointments enable row level security;

create policy "executive_minister_appointments_read_authenticated"
on public.executive_minister_appointments
for select to authenticated
using (true);

grant select on public.executive_minister_appointments to authenticated;
revoke select on public.executive_minister_appointments from anon;
revoke insert, update, delete on public.executive_minister_appointments
from anon, authenticated;

create or replace view public.public_executive_cabinet
with (security_invoker = false) as
select
  a.id as appointment_id,
  m.id as mandate_id,
  m.profile_id,
  p.display_name,
  coalesce(a.portfolio, m.notes, 'Pasta nao informada') as portfolio,
  appointed.turn_number as appointed_turn,
  dismissed.turn_number as dismissed_turn,
  m.status::text as mandate_status,
  (
    m.status = 'active'
    and current_turn.turn_number is not null
    and m.start_turn <= current_turn.turn_number
    and (m.end_turn is null or m.end_turn >= current_turn.turn_number)
  ) as is_current
from public.mandates m
join public.offices o on o.id = m.office_id and o.code = 'minister'
join public.institutions i on i.id = o.institution_id and i.code = 'federal_cabinet'
join public.public_profiles p on p.id = m.profile_id
left join public.executive_minister_appointments a on a.mandate_id = m.id
left join public.turns appointed on appointed.id = a.appointed_turn_id
left join public.turns dismissed on dismissed.id = a.dismissed_turn_id
left join public.national_state ns on ns.id = 1
left join public.turns current_turn on current_turn.id = ns.current_turn_id;

grant select on public.public_executive_cabinet to anon, authenticated;

create or replace function public.appoint_federal_minister(
  p_profile_id uuid,
  p_portfolio text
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
  v_office_id uuid;
  v_seats integer;
  v_active_count integer;
  v_character public.characters;
  v_display_name text;
  v_portfolio text := trim(coalesce(p_portfolio, ''));
  v_mandate_id uuid;
  v_appointment_id uuid;
begin
  if v_actor is null then
    raise exception 'Autenticacao obrigatoria' using errcode = '42501';
  end if;
  if p_profile_id is null
    or char_length(v_portfolio) not between 2 and 80 then
    raise exception 'Selecione um personagem e informe uma pasta ministerial de 2 a 80 caracteres';
  end if;
  if p_profile_id = v_actor then
    raise exception 'O Presidente nao pode nomear a si proprio para um cargo ministerial';
  end if;

  perform pg_advisory_xact_lock(hashtext('civitas-government-engine'));

  if not public._has_current_office(v_actor, 'presidency', 'president') then
    raise exception 'Somente o Presidente da Republica pode nomear Ministros de Estado'
      using errcode = '42501';
  end if;

  select t.id, t.turn_number
  into v_turn_id, v_turn_number
  from public.national_state ns
  join public.turns t on t.id = ns.current_turn_id
  where ns.id = 1 and t.status = 'open';
  if v_turn_id is null then
    raise exception 'Nao ha turno aberto para nomear ministro';
  end if;

  select o.id, o.seats
  into v_office_id, v_seats
  from public.offices o
  join public.institutions i on i.id = o.institution_id
  where i.code = 'federal_cabinet'
    and o.code = 'minister'
    and i.is_active
    and o.is_active;
  if v_office_id is null then
    raise exception 'O cargo de Ministro de Estado nao esta cadastrado ou ativo';
  end if;

  select c.*
  into v_character
  from public.characters c
  where c.profile_id = p_profile_id;
  if not found then
    raise exception 'A pessoa indicada precisa ter um personagem cadastrado';
  end if;
  if v_character.birth_date > (public.current_simulated_at()::date - interval '21 years')::date then
    raise exception 'A pessoa indicada precisa ter pelo menos 21 anos na data simulada';
  end if;

  if exists (
    select 1
    from public.mandates m
    where m.office_id = v_office_id
      and m.profile_id = p_profile_id
      and m.status = 'active'
      and m.start_turn <= v_turn_number
      and (m.end_turn is null or m.end_turn >= v_turn_number)
  ) then
    raise exception 'Esse personagem ja ocupa um cargo ministerial ativo';
  end if;

  if exists (
    select 1
    from public.executive_minister_appointments a
    join public.mandates m on m.id = a.mandate_id
    where lower(trim(a.portfolio)) = lower(v_portfolio)
      and a.dismissed_turn_id is null
      and m.status = 'active'
      and m.start_turn <= v_turn_number
      and (m.end_turn is null or m.end_turn >= v_turn_number)
  ) then
    raise exception 'Ja existe um ministro ativo responsavel por essa pasta';
  end if;

  select count(*)::integer
  into v_active_count
  from public.mandates m
  where m.office_id = v_office_id
    and m.status = 'active'
    and m.start_turn <= v_turn_number
    and (m.end_turn is null or m.end_turn >= v_turn_number);
  if v_active_count >= v_seats then
    raise exception 'Todos os assentos ministeriais cadastrados estao ocupados';
  end if;

  select p.display_name
  into v_display_name
  from public.profiles p
  where p.id = p_profile_id;

  insert into public.mandates (
    office_id,
    profile_id,
    start_turn,
    status,
    appointed_by,
    notes
  )
  values (
    v_office_id,
    p_profile_id,
    v_turn_number,
    'active',
    v_actor,
    v_portfolio
  )
  returning id into v_mandate_id;

  insert into public.executive_minister_appointments (
    mandate_id,
    portfolio,
    appointed_by,
    appointed_turn_id
  )
  values (
    v_mandate_id,
    v_portfolio,
    v_actor,
    v_turn_id
  )
  returning id into v_appointment_id;

  perform public._publish_official_record(
    'executive',
    'nomeacao_ministerial',
    'Presidencia da Republica',
    'presidency',
    left('Nomeacao de ' || coalesce(v_display_name, 'Ministro de Estado') || ' para ' || v_portfolio, 180),
    'Nomeacao presidencial para o Ministerio de ' || v_portfolio || '.',
    'A Presidencia da Republica nomeia ' || coalesce(v_display_name, 'o indicado')
      || ' para exercer o cargo de Ministro de Estado responsavel pela pasta de '
      || v_portfolio || '.',
    'executive_appointment',
    v_appointment_id,
    v_turn_id,
    v_actor
  );

  perform public._log_government_event(
    'minister_appointed',
    'executive_minister_appointments',
    v_appointment_id,
    v_actor,
    v_turn_id,
    jsonb_build_object('profile_id', p_profile_id, 'portfolio', v_portfolio),
    jsonb_build_object('mandate_id', v_mandate_id, 'status', 'active')
  );

  return v_appointment_id;
end;
$$;

create or replace function public.dismiss_federal_minister(
  p_appointment_id uuid,
  p_reason text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_appointment public.executive_minister_appointments;
  v_mandate public.mandates;
  v_turn_id uuid;
  v_turn_number integer;
  v_display_name text;
  v_reason text := trim(coalesce(p_reason, ''));
begin
  if v_actor is null then
    raise exception 'Autenticacao obrigatoria' using errcode = '42501';
  end if;
  if p_appointment_id is null
    or char_length(v_reason) not between 20 and 2000 then
    raise exception 'Informe o ministro e uma justificativa de exoneracao entre 20 e 2.000 caracteres';
  end if;

  perform pg_advisory_xact_lock(hashtext('civitas-government-engine'));

  if not public._has_current_office(v_actor, 'presidency', 'president') then
    raise exception 'Somente o Presidente da Republica pode exonerar Ministros de Estado'
      using errcode = '42501';
  end if;

  select t.id, t.turn_number
  into v_turn_id, v_turn_number
  from public.national_state ns
  join public.turns t on t.id = ns.current_turn_id
  where ns.id = 1 and t.status = 'open';
  if v_turn_id is null then
    raise exception 'Nao ha turno aberto para exonerar ministro';
  end if;

  select a.*
  into v_appointment
  from public.executive_minister_appointments a
  where a.id = p_appointment_id
  for update;
  if not found or v_appointment.dismissed_turn_id is not null then
    raise exception 'A nomeacao nao esta ativa ou nao foi encontrada';
  end if;

  select m.*
  into v_mandate
  from public.mandates m
  where m.id = v_appointment.mandate_id
  for update;
  if not found
    or v_mandate.status <> 'active'
    or v_mandate.start_turn > v_turn_number
    or (v_mandate.end_turn is not null and v_mandate.end_turn < v_turn_number) then
    raise exception 'O mandato ministerial nao esta vigente';
  end if;

  select p.display_name
  into v_display_name
  from public.profiles p
  where p.id = v_mandate.profile_id;

  update public.mandates
  set status = 'ended',
      end_turn = v_turn_number
  where id = v_mandate.id;

  update public.executive_minister_appointments
  set dismissed_by = v_actor,
      dismissed_turn_id = v_turn_id,
      dismissal_reason = v_reason
  where id = v_appointment.id;

  perform public._publish_official_record(
    'executive',
    'exoneracao_ministerial',
    'Presidencia da Republica',
    'presidency',
    left('Exoneracao de ' || coalesce(v_display_name, 'Ministro de Estado') || ' - ' || v_appointment.portfolio, 180),
    left(v_reason, 2000),
    v_reason,
    'executive_dismissal',
    v_appointment.id,
    v_turn_id,
    v_actor
  );

  perform public._log_government_event(
    'minister_dismissed',
    'executive_minister_appointments',
    v_appointment.id,
    v_actor,
    v_turn_id,
    jsonb_build_object('profile_id', v_mandate.profile_id, 'portfolio', v_appointment.portfolio),
    jsonb_build_object('mandate_status', 'ended', 'reason', v_reason)
  );

  return v_appointment.id;
end;
$$;

create or replace function public.introduce_presidential_bill(
  p_title text,
  p_summary text,
  p_full_text text,
  p_policy_domain text,
  p_direction text,
  p_strength smallint,
  p_bill_type text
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
  v_type text := upper(trim(coalesce(p_bill_type, '')));
  v_track text;
  v_sequence integer;
  v_number text;
begin
  if v_actor is null then
    raise exception 'Autenticacao obrigatoria' using errcode = '42501';
  end if;
  if char_length(trim(coalesce(p_title, ''))) not between 3 and 180
    or char_length(trim(coalesce(p_summary, ''))) not between 1 and 2000
    or char_length(trim(coalesce(p_full_text, ''))) not between 1 and 20000
    or p_policy_domain is null
    or p_policy_domain not in ('economy', 'fiscal', 'health', 'education', 'security', 'social', 'administration')
    or p_direction is null
    or p_direction not in ('improve', 'worsen')
    or p_strength is null
    or p_strength not between 1 and 3
    or v_type not in ('PL', 'PLP', 'PEC') then
    raise exception 'Confira o conteudo, o impacto e o tipo de proposicao presidencial';
  end if;

  perform pg_advisory_xact_lock(hashtext('civitas-government-engine'));

  if not public._has_current_office(v_actor, 'presidency', 'president') then
    raise exception 'Somente o Presidente da Republica pode protocolar proposicao de iniciativa presidencial'
      using errcode = '42501';
  end if;

  select t.id, t.turn_number, t.simulated_year
  into v_turn_id, v_turn_number, v_year
  from public.national_state ns
  join public.turns t on t.id = ns.current_turn_id
  where ns.id = 1 and t.status = 'open';
  if v_turn_id is null then
    raise exception 'Nao ha turno aberto para protocolar proposicao';
  end if;
  if v_year not between 1 and 9999 then
    raise exception 'O ano RPG do turno nao permite numeracao legislativa';
  end if;

  v_track := case
    when v_type = 'PEC' then 'constitutional_amendment'
    else 'presidential'
  end;

  loop
    insert into public.legislative_bill_counters as counters (
      house_code, bill_type_label, simulated_year, last_number
    )
    values ('chamber', v_type, v_year, 1)
    on conflict (house_code, bill_type_label, simulated_year)
    do update set last_number = counters.last_number + 1
    returning last_number into v_sequence;

    v_number := v_type || ' ' || v_sequence::text || '/' || v_year::text || '-CD';
    exit when not exists (
      select 1 from public.bills b where b.bill_number = v_number
    );
  end loop;

  insert into public.bills (
    bill_number,
    title,
    summary,
    full_text,
    author_id,
    status,
    introduced_turn_id,
    origin_house,
    current_house,
    policy_domain,
    impact_direction,
    impact_strength,
    bill_type,
    bill_type_label,
    process_track,
    legislative_round
  )
  values (
    v_number,
    trim(p_title),
    trim(p_summary),
    trim(p_full_text),
    v_actor,
    'introduced',
    v_turn_id,
    'chamber',
    'chamber',
    p_policy_domain,
    p_direction,
    p_strength,
    v_type,
    v_type,
    v_track,
    1
  )
  returning id into v_bill_id;

  perform public._log_government_event(
    'presidential_bill_introduced',
    'bills',
    v_bill_id,
    v_actor,
    v_turn_id,
    jsonb_build_object('bill_type', v_type, 'origin_house', 'chamber'),
    jsonb_build_object('bill_number', v_number, 'process_track', v_track, 'status', 'introduced')
  );

  return v_bill_id;
end;
$$;

revoke all on function public.appoint_federal_minister(uuid, text)
from public, anon;
revoke all on function public.dismiss_federal_minister(uuid, text)
from public, anon;
revoke all on function public.introduce_presidential_bill(text, text, text, text, text, smallint, text)
from public, anon;

grant execute on function public.appoint_federal_minister(uuid, text)
to authenticated;
grant execute on function public.dismiss_federal_minister(uuid, text)
to authenticated;
grant execute on function public.introduce_presidential_bill(text, text, text, text, text, smallint, text)
to authenticated;

comment on table public.executive_minister_appointments is
  'Historico auditavel de nomeacoes e exoneracoes ministeriais da simulacao.';
comment on view public.public_executive_cabinet is
  'Composicao e historico publico do gabinete federal simulado.';

commit;
