-- CIVITAS | Migration 001
-- Fundação institucional, jogadores, turnos, eleições, legislação e economia.
-- Alvo: PostgreSQL 15+ / Supabase.
-- Execute em um projeto novo. Operações sensíveis do motor devem usar backend
-- com SERVICE_ROLE; nunca exponha essa chave no navegador.

begin;

create extension if not exists pgcrypto;

-- 1. Tipos
create type public.platform_role as enum ('player', 'admin');
create type public.power_branch as enum ('executive', 'legislative', 'judiciary', 'oversight');
create type public.selection_method as enum ('election', 'appointment', 'internal_selection', 'admin_assignment');
create type public.mandate_status as enum ('active', 'ended', 'removed', 'suspended');
create type public.turn_status as enum ('draft', 'open', 'closing', 'processing', 'completed', 'failed');
create type public.action_status as enum ('submitted', 'accepted', 'rejected', 'processed', 'cancelled');
create type public.election_status as enum ('scheduled', 'registration', 'campaign', 'voting', 'counting', 'completed', 'cancelled');
create type public.bill_status as enum ('draft', 'introduced', 'committee', 'plenary', 'approved', 'rejected', 'sanctioned', 'vetoed', 'enacted', 'archived');
create type public.budget_transaction_type as enum ('revenue', 'expense', 'transfer', 'adjustment');

-- 2. Funções auxiliares
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;



-- 3. Jogadores e perfis
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check (char_length(display_name) between 2 and 40),
  avatar_url text,
  platform_role public.platform_role not null default 'player',
  biography text check (biography is null or char_length(biography) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create or replace function public.is_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = (select auth.uid())
      and p.platform_role = 'admin'
  );
$$;

create trigger profiles_updated_at
before update on public.profiles
for each row execute function public.set_updated_at();

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  chosen_name text;
begin
  chosen_name := coalesce(
    nullif(trim(new.raw_user_meta_data ->> 'display_name'), ''),
    nullif(trim(new.raw_user_meta_data ->> 'name'), ''),
    split_part(new.email, '@', 1)
  );

  insert into public.profiles (id, display_name)
  values (new.id, left(chosen_name, 40))
  on conflict (id) do nothing;

  return new;
end;
$$;

create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_user();

-- 4. Estrutura institucional
create table public.institutions (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  branch public.power_branch not null,
  description text,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.offices (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  code text not null unique,
  title text not null,
  selection_method public.selection_method not null,
  term_length_turns integer check (term_length_turns is null or term_length_turns > 0),
  seats integer not null default 1 check (seats > 0),
  is_elected boolean not null default false,
  is_active boolean not null default true,
  description text,
  created_at timestamptz not null default now(),
  check ((selection_method = 'election') = is_elected)
);

create table public.mandates (
  id uuid primary key default gen_random_uuid(),
  office_id uuid not null references public.offices(id),
  profile_id uuid not null references public.profiles(id),
  start_turn integer not null check (start_turn > 0),
  end_turn integer check (end_turn is null or end_turn >= start_turn),
  status public.mandate_status not null default 'active',
  appointed_by uuid references public.profiles(id),
  notes text,
  created_at timestamptz not null default now()
);

create unique index one_active_mandate_per_profile_office
on public.mandates (office_id, profile_id)
where status = 'active';

create index mandates_profile_status_idx on public.mandates (profile_id, status);
create index mandates_office_status_idx on public.mandates (office_id, status);

-- 5. Partidos
create table public.parties (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  acronym text not null unique,
  ideology text,
  description text,
  founder_id uuid not null references public.profiles(id),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger parties_updated_at
before update on public.parties
for each row execute function public.set_updated_at();

create table public.party_memberships (
  id uuid primary key default gen_random_uuid(),
  party_id uuid not null references public.parties(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  party_role text not null default 'member',
  joined_at timestamptz not null default now(),
  left_at timestamptz,
  check (left_at is null or left_at >= joined_at)
);

create unique index one_current_party_per_player
on public.party_memberships(profile_id)
where left_at is null;

create index party_memberships_party_idx on public.party_memberships (party_id);

-- 6. Turnos e estado do país
create table public.turns (
  id uuid primary key default gen_random_uuid(),
  turn_number integer not null unique check (turn_number > 0),
  simulated_year integer not null,
  simulated_month integer not null check (simulated_month between 1 and 12),
  status public.turn_status not null default 'draft',
  opens_at timestamptz,
  closes_at timestamptz,
  opened_at timestamptz,
  completed_at timestamptz,
  engine_version text,
  random_seed bigint,
  processing_started_at timestamptz,
  error_summary text,
  created_at timestamptz not null default now(),
  check (closes_at is null or opens_at is null or closes_at > opens_at)
);

create table public.national_state (
  id smallint primary key default 1 check (id = 1),
  country_code char(2) not null default 'BR',
  country_name text not null default 'República Federativa Simulada',
  constitution_version text not null default '1.0',
  current_turn_id uuid references public.turns(id),
  treasury_balance numeric(20,2) not null default 0,
  public_debt numeric(20,2) not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger national_state_updated_at
before update on public.national_state
for each row execute function public.set_updated_at();

-- 7. Indicadores e histórico
create table public.indicators (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  description text,
  unit text not null,
  category text not null,
  min_value numeric,
  max_value numeric,
  display_precision smallint not null default 2 check (display_precision between 0 and 6),
  is_public boolean not null default true,
  created_at timestamptz not null default now(),
  check (min_value is null or max_value is null or max_value >= min_value)
);

create table public.indicator_values (
  indicator_id uuid primary key references public.indicators(id) on delete cascade,
  value numeric(24,8) not null,
  reference_turn_id uuid references public.turns(id),
  updated_at timestamptz not null default now()
);

create table public.indicator_history (
  id bigserial primary key,
  indicator_id uuid not null references public.indicators(id),
  turn_id uuid not null references public.turns(id),
  value numeric(24,8) not null,
  change_value numeric(24,8),
  source text not null default 'simulation',
  created_at timestamptz not null default now(),
  unique (indicator_id, turn_id)
);

create index indicator_history_turn_idx on public.indicator_history (turn_id);

-- 8. Ações submetidas pelos jogadores
create table public.player_actions (
  id uuid primary key default gen_random_uuid(),
  turn_id uuid not null references public.turns(id),
  submitted_by uuid not null references public.profiles(id),
  action_type text not null,
  title text not null check (char_length(title) between 3 and 120),
  payload jsonb not null default '{}'::jsonb check (jsonb_typeof(payload) = 'object'),
  status public.action_status not null default 'submitted',
  validation_message text,
  result_summary text,
  client_request_id uuid not null,
  submitted_at timestamptz not null default now(),
  processed_at timestamptz,
  unique (turn_id, submitted_by, client_request_id)
);

create index player_actions_turn_status_idx on public.player_actions (turn_id, status);
create index player_actions_submitter_idx on public.player_actions (submitted_by, submitted_at desc);

-- 9. Eleições e votação
create table public.elections (
  id uuid primary key default gen_random_uuid(),
  office_id uuid not null references public.offices(id),
  title text not null,
  status public.election_status not null default 'scheduled',
  registration_turn_id uuid references public.turns(id),
  voting_turn_id uuid references public.turns(id),
  result_turn_id uuid references public.turns(id),
  seats_available integer not null default 1 check (seats_available > 0),
  rules jsonb not null default '{}'::jsonb check (jsonb_typeof(rules) = 'object'),
  created_at timestamptz not null default now()
);

create table public.election_candidates (
  id uuid primary key default gen_random_uuid(),
  election_id uuid not null references public.elections(id) on delete cascade,
  profile_id uuid not null references public.profiles(id),
  party_id uuid references public.parties(id),
  ballot_number integer,
  platform text,
  registered_at timestamptz not null default now(),
  votes_count bigint not null default 0 check (votes_count >= 0),
  is_eligible boolean not null default true,
  unique (election_id, profile_id),
  unique (election_id, id)
);

create table public.election_ballots (
  id uuid primary key default gen_random_uuid(),
  election_id uuid not null references public.elections(id) on delete cascade,
  candidate_id uuid not null,
  voter_profile_id uuid not null references public.profiles(id),
  cast_at timestamptz not null default now(),
  unique (election_id, voter_profile_id),
  foreign key (election_id, candidate_id)
    references public.election_candidates(election_id, id)
    on delete cascade
);

-- 10. Processo legislativo
create table public.bills (
  id uuid primary key default gen_random_uuid(),
  bill_number text unique,
  title text not null,
  summary text not null,
  full_text text,
  author_id uuid not null references public.profiles(id),
  party_id uuid references public.parties(id),
  status public.bill_status not null default 'draft',
  introduced_turn_id uuid references public.turns(id),
  decided_turn_id uuid references public.turns(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger bills_updated_at
before update on public.bills
for each row execute function public.set_updated_at();

create table public.bill_votes (
  id uuid primary key default gen_random_uuid(),
  bill_id uuid not null references public.bills(id) on delete cascade,
  profile_id uuid not null references public.profiles(id),
  vote text not null check (vote in ('yes', 'no', 'abstain')),
  turn_id uuid references public.turns(id),
  cast_at timestamptz not null default now(),
  unique (bill_id, profile_id)
);

create table public.laws (
  id uuid primary key default gen_random_uuid(),
  bill_id uuid unique references public.bills(id),
  law_number text not null unique,
  title text not null,
  full_text text not null,
  enacted_turn_id uuid references public.turns(id),
  effective_turn_id uuid references public.turns(id),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

-- 11. Orçamento público
create table public.budget_accounts (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  category text not null,
  balance numeric(20,2) not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger budget_accounts_updated_at
before update on public.budget_accounts
for each row execute function public.set_updated_at();

create table public.budget_transactions (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.budget_accounts(id),
  turn_id uuid not null references public.turns(id),
  transaction_type public.budget_transaction_type not null,
  amount numeric(20,2) not null check (amount > 0),
  description text not null,
  related_action_id uuid references public.player_actions(id),
  created_at timestamptz not null default now()
);

create index budget_transactions_account_turn_idx
on public.budget_transactions (account_id, turn_id);

-- 12. Auditoria e parâmetros do motor
create table public.simulation_parameters (
  id uuid primary key default gen_random_uuid(),
  code text not null,
  version integer not null check (version > 0),
  value jsonb not null check (jsonb_typeof(value) in ('object', 'array', 'number', 'string', 'boolean')),
  description text,
  is_active boolean not null default false,
  created_at timestamptz not null default now(),
  unique (code, version)
);

create unique index one_active_parameter_version
on public.simulation_parameters(code)
where is_active = true;

create table public.simulation_logs (
  id bigserial primary key,
  turn_id uuid not null references public.turns(id),
  engine_version text not null,
  event_type text not null,
  input_snapshot jsonb not null default '{}'::jsonb,
  output_snapshot jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index simulation_logs_turn_idx on public.simulation_logs (turn_id);

create table public.audit_logs (
  id bigserial primary key,
  actor_profile_id uuid references public.profiles(id),
  operation text not null,
  table_name text not null,
  record_id text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- 13. RLS: padrão fechado, abertura explícita por tabela
alter table public.profiles enable row level security;
alter table public.institutions enable row level security;
alter table public.offices enable row level security;
alter table public.mandates enable row level security;
alter table public.parties enable row level security;
alter table public.party_memberships enable row level security;
alter table public.turns enable row level security;
alter table public.national_state enable row level security;
alter table public.indicators enable row level security;
alter table public.indicator_values enable row level security;
alter table public.indicator_history enable row level security;
alter table public.player_actions enable row level security;
alter table public.elections enable row level security;
alter table public.election_candidates enable row level security;
alter table public.election_ballots enable row level security;
alter table public.bills enable row level security;
alter table public.bill_votes enable row level security;
alter table public.laws enable row level security;
alter table public.budget_accounts enable row level security;
alter table public.budget_transactions enable row level security;
alter table public.simulation_parameters enable row level security;
alter table public.simulation_logs enable row level security;
alter table public.audit_logs enable row level security;

-- Perfis: leitura pública limitada ao perfil de jogo; edição apenas do próprio perfil.
create policy "profiles_select_authenticated"
on public.profiles for select to authenticated
using (true);

create policy "profiles_update_own"
on public.profiles for update to authenticated
using (id = (select auth.uid()))
with check (
  id = (select auth.uid())
  and platform_role = 'player'
);

-- Conteúdo institucional e indicadores: leitura para usuários autenticados.
create policy "institutions_read_authenticated"
on public.institutions for select to authenticated using (true);
create policy "offices_read_authenticated"
on public.offices for select to authenticated using (true);
create policy "mandates_read_authenticated"
on public.mandates for select to authenticated using (true);
create policy "parties_read_authenticated"
on public.parties for select to authenticated using (true);
create policy "party_memberships_read_authenticated"
on public.party_memberships for select to authenticated using (true);
create policy "turns_read_authenticated"
on public.turns for select to authenticated using (true);
create policy "national_state_read_authenticated"
on public.national_state for select to authenticated using (true);
create policy "indicators_read_authenticated"
on public.indicators for select to authenticated using (true);
create policy "indicator_values_read_authenticated"
on public.indicator_values for select to authenticated using (true);
create policy "indicator_history_read_authenticated"
on public.indicator_history for select to authenticated using (true);
create policy "elections_read_authenticated"
on public.elections for select to authenticated using (true);
create policy "candidates_read_authenticated"
on public.election_candidates for select to authenticated using (true);
create policy "bills_read_authenticated"
on public.bills for select to authenticated using (true);
create policy "bill_votes_read_authenticated"
on public.bill_votes for select to authenticated using (true);
create policy "laws_read_authenticated"
on public.laws for select to authenticated using (true);
create policy "budget_accounts_read_authenticated"
on public.budget_accounts for select to authenticated using (true);
create policy "budget_transactions_read_authenticated"
on public.budget_transactions for select to authenticated using (true);

-- Jogadores só podem consultar suas próprias ações.
create policy "actions_read_own"
on public.player_actions for select to authenticated
using (submitted_by = (select auth.uid()));

-- Ações só podem ser submetidas pelo próprio jogador durante turno aberto.
create policy "actions_insert_own_open_turn"
on public.player_actions for insert to authenticated
with check (
  submitted_by = (select auth.uid())
  and status = 'submitted'
  and exists (
    select 1 from public.turns t
    where t.id = turn_id and t.status = 'open'
  )
);

-- Cédulas são privadas: cada jogador consulta somente seu próprio voto.
create policy "ballots_read_own"
on public.election_ballots for select to authenticated
using (voter_profile_id = (select auth.uid()));

-- Parâmetros e registros internos: somente administradores podem ler pelo cliente.
create policy "parameters_admin_read"
on public.simulation_parameters for select to authenticated
using ((select public.is_platform_admin()));

create policy "simulation_logs_admin_read"
on public.simulation_logs for select to authenticated
using ((select public.is_platform_admin()));

create policy "audit_logs_admin_read"
on public.audit_logs for select to authenticated
using ((select public.is_platform_admin()));

-- Escritas administrativas via cliente ficam limitadas a administradores.
-- O motor/backend com SERVICE_ROLE poderá executar as operações internas.
create policy "institutions_admin_all"
on public.institutions for all to authenticated
using ((select public.is_platform_admin()))
with check ((select public.is_platform_admin()));

create policy "offices_admin_all"
on public.offices for all to authenticated
using ((select public.is_platform_admin()))
with check ((select public.is_platform_admin()));

create policy "mandates_admin_all"
on public.mandates for all to authenticated
using ((select public.is_platform_admin()))
with check ((select public.is_platform_admin()));

create policy "parties_admin_all"
on public.parties for all to authenticated
using ((select public.is_platform_admin()))
with check ((select public.is_platform_admin()));

create policy "party_memberships_admin_all"
on public.party_memberships for all to authenticated
using ((select public.is_platform_admin()))
with check ((select public.is_platform_admin()));

create policy "turns_admin_all"
on public.turns for all to authenticated
using ((select public.is_platform_admin()))
with check ((select public.is_platform_admin()));

create policy "national_state_admin_all"
on public.national_state for all to authenticated
using ((select public.is_platform_admin()))
with check ((select public.is_platform_admin()));

create policy "indicators_admin_all"
on public.indicators for all to authenticated
using ((select public.is_platform_admin()))
with check ((select public.is_platform_admin()));

create policy "indicator_values_admin_all"
on public.indicator_values for all to authenticated
using ((select public.is_platform_admin()))
with check ((select public.is_platform_admin()));

create policy "indicator_history_admin_all"
on public.indicator_history for all to authenticated
using ((select public.is_platform_admin()))
with check ((select public.is_platform_admin()));

create policy "elections_admin_all"
on public.elections for all to authenticated
using ((select public.is_platform_admin()))
with check ((select public.is_platform_admin()));

create policy "candidates_admin_all"
on public.election_candidates for all to authenticated
using ((select public.is_platform_admin()))
with check ((select public.is_platform_admin()));

create policy "ballots_admin_all"
on public.election_ballots for all to authenticated
using ((select public.is_platform_admin()))
with check ((select public.is_platform_admin()));

create policy "bills_admin_all"
on public.bills for all to authenticated
using ((select public.is_platform_admin()))
with check ((select public.is_platform_admin()));

create policy "bill_votes_admin_all"
on public.bill_votes for all to authenticated
using ((select public.is_platform_admin()))
with check ((select public.is_platform_admin()));

create policy "laws_admin_all"
on public.laws for all to authenticated
using ((select public.is_platform_admin()))
with check ((select public.is_platform_admin()));

create policy "budget_accounts_admin_all"
on public.budget_accounts for all to authenticated
using ((select public.is_platform_admin()))
with check ((select public.is_platform_admin()));

create policy "budget_transactions_admin_all"
on public.budget_transactions for all to authenticated
using ((select public.is_platform_admin()))
with check ((select public.is_platform_admin()));

create policy "parameters_admin_all"
on public.simulation_parameters for all to authenticated
using ((select public.is_platform_admin()))
with check ((select public.is_platform_admin()));

create policy "simulation_logs_admin_all"
on public.simulation_logs for all to authenticated
using ((select public.is_platform_admin()))
with check ((select public.is_platform_admin()));

create policy "audit_logs_admin_all"
on public.audit_logs for all to authenticated
using ((select public.is_platform_admin()))
with check ((select public.is_platform_admin()));

-- Permissões de participação dos jogadores.
-- Ações institucionais privilegiadas continuam reservadas ao backend/admin.

create policy "parties_insert_by_founder"
on public.parties for insert to authenticated
with check (founder_id = (select auth.uid()));

create policy "parties_update_by_founder"
on public.parties for update to authenticated
using (founder_id = (select auth.uid()))
with check (founder_id = (select auth.uid()));

create policy "party_memberships_join_self"
on public.party_memberships for insert to authenticated
with check (
  profile_id = (select auth.uid())
  and party_role = 'member'
  and left_at is null
  and exists (
    select 1 from public.parties p
    where p.id = party_id and p.is_active = true
  )
);

create policy "candidates_register_self"
on public.election_candidates for insert to authenticated
with check (
  profile_id = (select auth.uid())
  and exists (
    select 1
    from public.elections e
    join public.offices o on o.id = e.office_id
    where e.id = election_id
      and e.status = 'registration'
      and o.is_elected = true
  )
);

create policy "ballots_cast_self"
on public.election_ballots for insert to authenticated
with check (
  voter_profile_id = (select auth.uid())
  and exists (
    select 1
    from public.elections e
    join public.election_candidates c
      on c.election_id = e.id
    where e.id = election_id
      and e.status = 'voting'
      and c.id = candidate_id
      and c.is_eligible = true
  )
);

create policy "bills_submit_by_legislators"
on public.bills for insert to authenticated
with check (
  author_id = (select auth.uid())
  and exists (
    select 1
    from public.mandates m
    join public.offices o on o.id = m.office_id
    join public.institutions i on i.id = o.institution_id
    where m.profile_id = (select auth.uid())
      and m.status = 'active'
      and i.branch = 'legislative'
  )
);

create policy "bill_votes_cast_by_legislators"
on public.bill_votes for insert to authenticated
with check (
  profile_id = (select auth.uid())
  and exists (
    select 1
    from public.mandates m
    join public.offices o on o.id = m.office_id
    join public.institutions i on i.id = o.institution_id
    join public.bills b on b.id = bill_id
    where m.profile_id = (select auth.uid())
      and m.status = 'active'
      and i.branch = 'legislative'
      and b.status in ('committee', 'plenary')
  )
);

-- 14. Dados institucionais iniciais
insert into public.institutions (code, name, branch, description) values
('presidency', 'Presidência da República', 'executive', 'Chefia de Estado e de Governo do universo simulado.'),
('federal_cabinet', 'Ministérios', 'executive', 'Órgãos de direção e execução das políticas nacionais.'),
('chamber', 'Câmara dos Deputados', 'legislative', 'Câmara baixa do Poder Legislativo.'),
('senate', 'Senado Federal', 'legislative', 'Câmara alta do Poder Legislativo.'),
('supreme_court', 'Supremo Tribunal', 'judiciary', 'Corte constitucional do universo simulado.'),
('electoral_court', 'Justiça Eleitoral', 'oversight', 'Administração e fiscalização dos processos eleitorais.'),
('audit_court', 'Tribunal de Contas', 'oversight', 'Fiscalização contábil, financeira e orçamentária.')
on conflict (code) do nothing;

insert into public.offices
(institution_id, code, title, selection_method, term_length_turns, seats, is_elected, description)
select i.id, v.code, v.title, v.method::public.selection_method, v.term_length, v.seats, v.elected, v.description
from (values
  ('presidency', 'president', 'Presidente da República', 'election', 48, 1, true, 'Chefe do Poder Executivo.'),
  ('presidency', 'vice_president', 'Vice-Presidente da República', 'election', 48, 1, true, 'Eleito em chapa com o Presidente.'),
  ('federal_cabinet', 'minister', 'Ministro de Estado', 'appointment', null, 20, false, 'Cargo de nomeação presidencial; limite inicial de 20 pastas.'),
  ('chamber', 'federal_deputy', 'Deputado Federal', 'election', 48, 513, true, 'Representante eleito para a Câmara dos Deputados.'),
  ('senate', 'senator', 'Senador', 'election', 96, 81, true, 'Representante eleito para o Senado Federal.'),
  ('supreme_court', 'supreme_judge', 'Ministro do Supremo Tribunal', 'appointment', null, 11, false, 'Magistrado da corte constitucional, conforme regras próprias.'),
  ('electoral_court', 'electoral_judge', 'Membro da Justiça Eleitoral', 'internal_selection', null, 7, false, 'Membro da autoridade eleitoral simulada.'),
  ('audit_court', 'audit_member', 'Ministro do Tribunal de Contas', 'appointment', null, 9, false, 'Membro do órgão de controle externo.')
) as v(institution_code, code, title, method, term_length, seats, elected, description)
join public.institutions i on i.code = v.institution_code
on conflict (code) do nothing;

insert into public.national_state (id, country_code, country_name, constitution_version)
values (1, 'BR', 'República Federativa Simulada', '1.0')
on conflict (id) do nothing;

insert into public.indicators (code, name, description, unit, category, min_value, max_value) values
('gdp', 'Produto Interno Bruto', 'Valor agregado da produção nacional no período de referência.', 'BRL', 'economy', 0, null),
('inflation', 'Inflação', 'Variação percentual do índice geral de preços no período.', '%', 'economy', null, null),
('unemployment', 'Desemprego', 'Taxa de desocupação da força de trabalho.', '%', 'society', 0, 100),
('public_debt_gdp', 'Dívida pública / PIB', 'Relação entre dívida pública e produto interno bruto.', '% do PIB', 'fiscal', 0, null),
('presidential_approval', 'Aprovação presidencial', 'Índice de aprovação do governo federal.', '%', 'politics', 0, 100),
('poverty', 'População em situação de pobreza', 'Percentual estimado da população em situação de pobreza.', '%', 'society', 0, 100),
('education_quality', 'Índice de educação', 'Indicador sintético de qualidade educacional.', 'índice', 'society', 0, 100),
('health_quality', 'Índice de saúde', 'Indicador sintético de qualidade dos serviços de saúde.', 'índice', 'society', 0, 100),
('security_index', 'Índice de segurança', 'Indicador sintético de segurança pública.', 'índice', 'society', 0, 100)
on conflict (code) do nothing;

commit;

-- IMPORTANTE:
-- 1. O primeiro usuário administrador deve ser promovido manualmente, após cadastro:
--    update public.profiles set platform_role = 'admin' where id = '<UUID>';
-- 2. Não crie políticas permissivas para anon.
-- 3. SERVICE_ROLE ignora RLS; use apenas no servidor, nunca no frontend.
-- 4. Antes de produção, implementar RPCs transacionais para votar, processar turnos,
--    criar mandatos, registrar nomeações e atualizar saldos/indicadores.
-- 5. A política de leitura de profiles expõe display_name/avatar/biography a usuários
--    autenticados; não armazene dados pessoais sensíveis nessa tabela.
