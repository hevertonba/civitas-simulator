-- CIVITAS | Relogio RPG, calendario eleitoral e perfis UapApp
-- Migracao aditiva: preserva conteudo existente e mantem RLS nas tabelas internas.

begin;

create table public.simulation_clock (
  id smallint primary key default 1 check (id = 1),
  is_running boolean not null default false,
  started_at timestamptz,
  updated_at timestamptz not null default now()
);

insert into public.simulation_clock (id)
values (1)
on conflict (id) do nothing;

create table public.simulation_clock_admins (
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  added_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

alter table public.simulation_clock enable row level security;
alter table public.simulation_clock_admins enable row level security;

insert into public.turns (
  turn_number,
  simulated_year,
  simulated_month,
  status,
  engine_version
)
values (1, 1990, 3, 'open', '0.2')
on conflict (turn_number) do nothing;

update public.national_state
set current_turn_id = (
  select id from public.turns where turn_number = 1
)
where id = 1
  and current_turn_id is null;

create or replace function public.is_simulation_clock_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_platform_admin()
    or exists (
      select 1
      from public.simulation_clock_admins a
      where a.profile_id = (select auth.uid())
    );
$$;

revoke all on function public.is_simulation_clock_admin() from public, anon;
grant execute on function public.is_simulation_clock_admin() to authenticated;

create or replace function public.grant_simulation_clock_admin(p_profile_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_platform_admin() then
    raise exception 'Somente um administrador da plataforma pode conceder acesso ao calendario'
      using errcode = '42501';
  end if;

  insert into public.simulation_clock_admins (profile_id, added_by)
  values (p_profile_id, (select auth.uid()))
  on conflict (profile_id) do nothing;
end;
$$;

create or replace function public.revoke_simulation_clock_admin(p_profile_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_platform_admin() then
    raise exception 'Somente um administrador da plataforma pode revogar acesso ao calendario'
      using errcode = '42501';
  end if;

  delete from public.simulation_clock_admins
  where profile_id = p_profile_id;
end;
$$;

revoke all on function public.grant_simulation_clock_admin(uuid) from public, anon;
revoke all on function public.revoke_simulation_clock_admin(uuid) from public, anon;
grant execute on function public.grant_simulation_clock_admin(uuid) to authenticated;
grant execute on function public.revoke_simulation_clock_admin(uuid) to authenticated;

create or replace function public._advance_simulation_turn(p_opened_at timestamptz)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_current public.turns;
  v_next public.turns;
  v_current_turn_id uuid;
  v_next_number integer;
  v_next_year integer;
  v_next_month integer;
begin
  select ns.current_turn_id
  into v_current_turn_id
  from public.national_state ns
  where ns.id = 1
  for update;

  if v_current_turn_id is null then
    raise exception 'O turno atual da simulacao nao esta configurado';
  end if;

  select *
  into v_current
  from public.turns t
  where t.id = v_current_turn_id
  for update;

  if not found or v_current.status <> 'open' then
    raise exception 'Nao existe um turno aberto para avancar';
  end if;

  v_next_number := v_current.turn_number + 1;
  v_next_year := 1990 + ((v_next_number - 1) / 3);
  v_next_month := 3 + (((v_next_number - 1) % 3) * 4);

  select *
  into v_next
  from public.turns t
  where t.turn_number = v_next_number
  for update;

  if not found then
    insert into public.turns (
      turn_number,
      simulated_year,
      simulated_month,
      status,
      opens_at,
      closes_at,
      opened_at,
      engine_version
    )
    values (
      v_next_number,
      v_next_year,
      v_next_month,
      'open',
      p_opened_at,
      p_opened_at + interval '24 hours',
      p_opened_at,
      '0.2'
    )
    returning * into v_next;
  else
    if v_next.status <> 'draft'
      or v_next.simulated_year <> v_next_year
      or v_next.simulated_month <> v_next_month then
      raise exception 'O proximo turno ja existe com dados incompativeis; revise-o antes de avancar';
    end if;

    update public.turns
    set status = 'open',
        opens_at = p_opened_at,
        closes_at = p_opened_at + interval '24 hours',
        opened_at = p_opened_at,
        completed_at = null,
        error_summary = null
    where id = v_next.id
    returning * into v_next;
  end if;

  update public.turns
  set status = 'completed',
      closes_at = p_opened_at,
      completed_at = p_opened_at
  where id = v_current.id;

  update public.national_state
  set current_turn_id = v_next.id
  where id = 1;

  perform public._sync_election_calendar(v_next.turn_number);

  update public.simulation_clock
  set is_running = true,
      started_at = coalesce(started_at, p_opened_at),
      updated_at = statement_timestamp()
  where id = 1;
end;
$$;

revoke all on function public._advance_simulation_turn(timestamptz)
from public, anon, authenticated;

create or replace function public._sync_election_calendar(p_turn_number integer)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.elections e
  set status = case
    when e.result_turn_id is not null
      and p_turn_number >= (
        select t.turn_number from public.turns t
        where t.id = e.result_turn_id
      )
      then 'completed'::public.election_status
    when e.voting_turn_id is not null
      and p_turn_number > (
        select t.turn_number from public.turns t
        where t.id = e.voting_turn_id
      )
      then 'counting'::public.election_status
    when e.voting_turn_id is not null
      and p_turn_number = (
        select t.turn_number from public.turns t
        where t.id = e.voting_turn_id
      )
      then 'voting'::public.election_status
    when e.voting_turn_id is not null
      and p_turn_number > (
        select t.turn_number from public.turns t
        where t.id = e.registration_turn_id
      )
      then 'campaign'::public.election_status
    when e.registration_turn_id is not null
      and p_turn_number >= (
        select t.turn_number from public.turns t
        where t.id = e.registration_turn_id
      )
      then 'registration'::public.election_status
    else 'scheduled'::public.election_status
  end
  where e.status <> 'cancelled'
    and e.registration_turn_id is not null;
$$;

revoke all on function public._sync_election_calendar(integer)
from public, anon, authenticated;

create or replace function public.sync_simulation_clock()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_clock public.simulation_clock;
  v_turn public.turns;
  v_current_turn_id uuid;
  v_steps integer := 0;
begin
  perform pg_advisory_xact_lock(hashtext('civitas-simulation-clock'));

  select * into v_clock
  from public.simulation_clock
  where id = 1
  for update;

  if not coalesce(v_clock.is_running, false) then
    return;
  end if;

  loop
    select ns.current_turn_id
    into v_current_turn_id
    from public.national_state ns
    where ns.id = 1;

    select * into v_turn
    from public.turns t
    where t.id = v_current_turn_id;

    if not found or v_turn.closes_at is null
      or v_turn.closes_at > statement_timestamp() then
      exit;
    end if;

    v_steps := v_steps + 1;
    if v_steps > 1000 then
      raise exception 'O relogio esta atrasado por mais de 1000 turnos; contate a administracao';
    end if;

    perform public._advance_simulation_turn(v_turn.closes_at);
  end loop;
end;
$$;

revoke all on function public.sync_simulation_clock() from public;
grant execute on function public.sync_simulation_clock() to anon, authenticated;

create or replace function public.start_simulation_clock()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_turn_id uuid;
  v_turn public.turns;
  v_now timestamptz := statement_timestamp();
begin
  if not public.is_simulation_clock_admin() then
    raise exception 'Acesso restrito a administradores do calendario'
      using errcode = '42501';
  end if;

  perform pg_advisory_xact_lock(hashtext('civitas-simulation-clock'));

  if exists (
    select 1 from public.simulation_clock
    where id = 1 and is_running
  ) then
    raise exception 'O calendario ja esta ativo; use reiniciar prazo para redefinir o turno';
  end if;

  select ns.current_turn_id into v_turn_id
  from public.national_state ns
  where ns.id = 1
  for update;

  select * into v_turn
  from public.turns t
  where t.id = v_turn_id
  for update;

  if not found or v_turn.status not in ('open', 'draft') then
    raise exception 'Nao existe turno aberto ou em rascunho para iniciar';
  end if;

  update public.turns
  set status = 'open',
      opens_at = v_now,
      closes_at = v_now + interval '24 hours',
      opened_at = coalesce(opened_at, v_now)
  where id = v_turn.id;

  update public.simulation_clock
  set is_running = true,
      started_at = v_now,
      updated_at = v_now
  where id = 1;
end;
$$;

create or replace function public.reset_simulation_turn_deadline()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_turn_id uuid;
  v_turn public.turns;
  v_now timestamptz := statement_timestamp();
begin
  if not public.is_simulation_clock_admin() then
    raise exception 'Acesso restrito a administradores do calendario'
      using errcode = '42501';
  end if;

  perform pg_advisory_xact_lock(hashtext('civitas-simulation-clock'));

  select ns.current_turn_id into v_turn_id
  from public.national_state ns
  where ns.id = 1
  for update;

  select * into v_turn
  from public.turns t
  where t.id = v_turn_id
  for update;

  if not found or v_turn.status not in ('open', 'draft') then
    raise exception 'Nao existe turno aberto ou em rascunho para reiniciar';
  end if;

  update public.turns
  set status = 'open',
      opens_at = v_now,
      closes_at = v_now + interval '24 hours',
      opened_at = coalesce(opened_at, v_now)
  where id = v_turn.id;

  update public.simulation_clock
  set is_running = true,
      started_at = coalesce(started_at, v_now),
      updated_at = v_now
  where id = 1;
end;
$$;

create or replace function public.advance_simulation_turn()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_simulation_clock_admin() then
    raise exception 'Acesso restrito a administradores do calendario'
      using errcode = '42501';
  end if;

  perform pg_advisory_xact_lock(hashtext('civitas-simulation-clock'));
  perform public._advance_simulation_turn(statement_timestamp());
end;
$$;

create or replace function public.rewind_simulation_turn()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_current_id uuid;
  v_current public.turns;
  v_previous public.turns;
  v_now timestamptz := statement_timestamp();
begin
  if not public.is_simulation_clock_admin() then
    raise exception 'Acesso restrito a administradores do calendario'
      using errcode = '42501';
  end if;

  perform pg_advisory_xact_lock(hashtext('civitas-simulation-clock'));

  select ns.current_turn_id into v_current_id
  from public.national_state ns
  where ns.id = 1
  for update;

  select * into v_current
  from public.turns t
  where t.id = v_current_id
  for update;

  if not found or v_current.turn_number <= 1 then
    raise exception 'Nao existe turno anterior para retornar';
  end if;

  select * into v_previous
  from public.turns t
  where t.turn_number = v_current.turn_number - 1
  for update;

  if not found or v_previous.status not in ('completed', 'draft') then
    raise exception 'O turno anterior nao esta disponivel para reabrir';
  end if;

  update public.turns
  set status = 'draft'
  where id = v_current.id;

  update public.turns
  set status = 'open',
      opens_at = v_now,
      closes_at = v_now + interval '24 hours',
      opened_at = coalesce(opened_at, v_now),
      completed_at = null,
      error_summary = null
  where id = v_previous.id;

  update public.national_state
  set current_turn_id = v_previous.id
  where id = 1;

  perform public._sync_election_calendar(v_previous.turn_number);

  update public.simulation_clock
  set is_running = true,
      started_at = coalesce(started_at, v_now),
      updated_at = v_now
  where id = 1;
end;
$$;

revoke all on function public.start_simulation_clock() from public, anon;
revoke all on function public.reset_simulation_turn_deadline() from public, anon;
revoke all on function public.advance_simulation_turn() from public, anon;
revoke all on function public.rewind_simulation_turn() from public, anon;
grant execute on function public.start_simulation_clock() to authenticated;
grant execute on function public.reset_simulation_turn_deadline() to authenticated;
grant execute on function public.advance_simulation_turn() to authenticated;
grant execute on function public.rewind_simulation_turn() to authenticated;

create or replace function public.schedule_simulation_election(
  p_title text,
  p_office_id uuid,
  p_registration_turn integer,
  p_voting_turn integer,
  p_result_turn integer,
  p_seats_available integer default 1
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_current_turn integer;
  v_election_id uuid;
  v_turn_number integer;
  v_turn_year integer;
  v_turn_month integer;
begin
  if not public.is_simulation_clock_admin() then
    raise exception 'Acesso restrito a administradores do calendario'
      using errcode = '42501';
  end if;

  perform pg_advisory_xact_lock(hashtext('civitas-simulation-clock'));

  if char_length(trim(coalesce(p_title, ''))) not between 3 and 120
    or p_seats_available not between 1 and 1000
    or p_seats_available is null
    or p_registration_turn is null
    or p_voting_turn is null
    or p_result_turn is null
    or p_registration_turn < 1
    or p_voting_turn <= p_registration_turn
    or p_result_turn <= p_voting_turn then
    raise exception 'Confira o nome do pleito, as vagas e a ordem dos turnos';
  end if;

  if not exists (
    select 1 from public.offices o
    where o.id = p_office_id and o.is_active and o.is_elected
  ) then
    raise exception 'Selecione um cargo eletivo ativo';
  end if;

  select t.turn_number into v_current_turn
  from public.national_state ns
  join public.turns t on t.id = ns.current_turn_id
  where ns.id = 1;

  if v_current_turn is null or p_registration_turn < v_current_turn then
    raise exception 'O calendario eleitoral nao pode comecar em um turno anterior ao atual';
  end if;

  for v_turn_number in
    select distinct x
    from unnest(array[
      p_registration_turn,
      p_voting_turn,
      p_result_turn
    ]) as values_to_create(x)
    order by x
  loop
    v_turn_year := 1990 + ((v_turn_number - 1) / 3);
    v_turn_month := 3 + (((v_turn_number - 1) % 3) * 4);

    insert into public.turns (
      turn_number,
      simulated_year,
      simulated_month,
      status,
      engine_version
    )
    values (
      v_turn_number,
      v_turn_year,
      v_turn_month,
      'draft',
      '0.2'
    )
    on conflict (turn_number) do nothing;
  end loop;

  select t.id into v_election_id
  from public.turns t
  where t.turn_number = p_registration_turn;

  insert into public.elections (
    office_id,
    title,
    status,
    registration_turn_id,
    voting_turn_id,
    result_turn_id,
    seats_available
  )
  values (
    p_office_id,
    trim(p_title),
    'scheduled',
    v_election_id,
    (select id from public.turns where turn_number = p_voting_turn),
    (select id from public.turns where turn_number = p_result_turn),
    p_seats_available
  )
  returning id into v_election_id;

  perform public._sync_election_calendar(v_current_turn);

  return v_election_id;
end;
$$;

revoke all on function public.schedule_simulation_election(text, uuid, integer, integer, integer, integer)
from public, anon;
grant execute on function public.schedule_simulation_election(text, uuid, integer, integer, integer, integer)
to authenticated;

create or replace function public.current_simulated_at()
returns timestamptz
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_year integer;
  v_month integer;
  v_fraction double precision := 0;
  v_is_running boolean := false;
  v_opens_at timestamptz;
  v_closes_at timestamptz;
begin
  select t.simulated_year, t.simulated_month, t.opens_at, t.closes_at,
         c.is_running
  into v_year, v_month, v_opens_at, v_closes_at, v_is_running
  from public.national_state ns
  join public.turns t on t.id = ns.current_turn_id
  cross join public.simulation_clock c
  where ns.id = 1 and c.id = 1;

  if v_year is null or v_month is null then
    return make_timestamptz(1990, 3, 15, 0, 0, 0, 'UTC');
  end if;

  if v_is_running and v_opens_at is not null and v_closes_at > v_opens_at then
    v_fraction := greatest(
      0,
      least(
        1,
        extract(epoch from (statement_timestamp() - v_opens_at))
          / extract(epoch from (v_closes_at - v_opens_at))
      )
    );
  end if;

  return make_timestamptz(v_year, v_month, 15, 0, 0, 0, 'UTC')
    + interval '4 months' * v_fraction;
end;
$$;

revoke all on function public.current_simulated_at() from public, anon;
grant execute on function public.current_simulated_at() to anon, authenticated;

alter table public.social_posts
  add column if not exists simulated_at timestamptz;
alter table public.uap_messages
  add column if not exists simulated_at timestamptz;

create or replace function public.set_simulated_timestamp()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.simulated_at := public.current_simulated_at();
  return new;
end;
$$;

revoke all on function public.set_simulated_timestamp() from public, anon, authenticated;

drop trigger if exists social_posts_set_simulated_timestamp on public.social_posts;
create trigger social_posts_set_simulated_timestamp
before insert on public.social_posts
for each row execute function public.set_simulated_timestamp();

drop trigger if exists uap_messages_set_simulated_timestamp on public.uap_messages;
create trigger uap_messages_set_simulated_timestamp
before insert on public.uap_messages
for each row execute function public.set_simulated_timestamp();

create table public.uap_profiles (
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  number_id bigint generated always as identity unique,
  rp_number text not null unique,
  display_name text not null check (char_length(display_name) between 2 and 60),
  avatar_url text not null check (char_length(avatar_url) between 8 and 2048),
  status_message text not null check (char_length(status_message) between 1 and 120),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create or replace function public.set_uap_rp_number()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.rp_number is null or new.rp_number = '' then
    new.rp_number := 'UAP-' || lpad(new.number_id::text, 8, '0');
  end if;
  if tg_op = 'UPDATE' then
    new.number_id := old.number_id;
    new.rp_number := old.rp_number;
  end if;
  return new;
end;
$$;

create trigger uap_profiles_set_rp_number
before insert or update on public.uap_profiles
for each row execute function public.set_uap_rp_number();
revoke all on function public.set_uap_rp_number() from public, anon, authenticated;

create trigger uap_profiles_updated_at
before update on public.uap_profiles
for each row execute function public.set_updated_at();

alter table public.uap_profiles enable row level security;

create policy "uap_profiles_read_authenticated"
on public.uap_profiles for select to authenticated using (true);

create policy "uap_profiles_insert_own"
on public.uap_profiles for insert to authenticated
with check (profile_id = (select auth.uid()));

create policy "uap_profiles_update_own"
on public.uap_profiles for update to authenticated
using (profile_id = (select auth.uid()))
with check (profile_id = (select auth.uid()));

grant select, insert, update on public.uap_profiles to authenticated;
grant usage, select on sequence public.uap_profiles_number_id_seq to authenticated;

create or replace view public.public_uap_profiles
with (security_invoker = false) as
select profile_id, rp_number, display_name, avatar_url, status_message
from public.uap_profiles;

grant select on public.public_uap_profiles to authenticated;

create or replace view public.simulation_clock_public
with (security_invoker = false) as
select
  c.is_running,
  coalesce(t.turn_number, 1) as turn_number,
  coalesce(t.simulated_year, 1990) as simulated_year,
  coalesce(t.simulated_month, 3) as simulated_month,
  t.opens_at,
  t.closes_at,
  case
    when c.is_running and t.closes_at is not null
      then greatest(0, ceil(extract(epoch from (t.closes_at - statement_timestamp()))))::bigint
    else null
  end as remaining_seconds,
  public.current_simulated_at() as simulated_at
from public.simulation_clock c
left join public.national_state ns on ns.id = 1
left join public.turns t on t.id = ns.current_turn_id
where c.id = 1;

grant select on public.simulation_clock_public to anon, authenticated;

create or replace view public.public_election_calendar
with (security_invoker = false) as
select
  e.id,
  e.title,
  e.status::text as status,
  e.seats_available,
  o.title as office_title,
  registration.turn_number as registration_turn,
  registration.simulated_year as registration_year,
  registration.simulated_month as registration_month,
  voting.turn_number as voting_turn,
  voting.simulated_year as voting_year,
  voting.simulated_month as voting_month,
  result.turn_number as result_turn,
  result.simulated_year as result_year,
  result.simulated_month as result_month
from public.elections e
join public.offices o on o.id = e.office_id
left join public.turns registration on registration.id = e.registration_turn_id
left join public.turns voting on voting.id = e.voting_turn_id
left join public.turns result on result.id = e.result_turn_id;

grant select on public.public_election_calendar to anon, authenticated;

do $$
begin
  if not exists (
    select 1 from pg_available_extensions where name = 'pg_cron'
  ) then
    raise exception 'A extensao pg_cron precisa estar disponivel para ativar os avancos automaticos do calendario CIVITAS';
  end if;

  execute 'create extension if not exists pg_cron';

  if to_regclass('cron.job') is null then
    raise exception 'A extensao pg_cron foi habilitada, mas o esquema cron.job nao esta acessivel';
  end if;

  execute 'select cron.unschedule(jobid) from cron.job where jobname = ''civitas-simulation-clock''';
  execute 'select cron.schedule(''civitas-simulation-clock'', ''* * * * *'', ''select public.sync_simulation_clock();'')';
end;
$$;

commit;
