-- CIVITAS | Personagens, temporada, UapApp e rede social

begin;

create type public.character_ideology as enum (
  'conservative',
  'center',
  'center_left',
  'center_right',
  'left',
  'right',
  'liberal',
  'progressive',
  'independent'
);

create table public.characters (
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  given_name text not null check (char_length(given_name) between 2 and 40),
  surname text not null check (char_length(surname) between 2 and 60),
  state_code char(2) not null,
  municipality text not null check (char_length(municipality) between 2 and 80),
  birth_date date not null,
  portrait_url text,
  ideology public.character_ideology not null,
  biography text not null default '' check (char_length(biography) <= 500),
  active_season integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (birth_date between date '1900-01-01' and current_date)
);

create trigger characters_updated_at
before update on public.characters
for each row execute function public.set_updated_at();

create table public.wallets (
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  balance numeric(12,2) not null default 5000.00 check (balance >= 0),
  currency_code char(3) not null default 'BRL',
  season integer not null default 1,
  updated_at timestamptz not null default now()
);

create trigger wallets_updated_at
before update on public.wallets
for each row execute function public.set_updated_at();

create table public.wallet_transactions (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id) on delete cascade,
  transaction_type text not null check (transaction_type in ('season_start', 'transfer', 'payment', 'refund', 'campaign')),
  amount numeric(12,2) not null check (amount <> 0),
  description text not null,
  created_at timestamptz not null default now()
);

create table public.uap_threads (
  id uuid primary key default gen_random_uuid(),
  participant_a uuid not null references public.profiles(id) on delete cascade,
  participant_b uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (participant_a <> participant_b),
  unique (participant_a, participant_b)
);

create table public.uap_messages (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references public.uap_threads(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 1000),
  created_at timestamptz not null default now()
);

create table public.social_posts (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references public.profiles(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 280),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger social_posts_updated_at
before update on public.social_posts
for each row execute function public.set_updated_at();

create table public.social_likes (
  post_id uuid not null references public.social_posts(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, profile_id)
);

create or replace function public.create_character(
  p_given_name text,
  p_surname text,
  p_state_code text,
  p_municipality text,
  p_birth_date date,
  p_portrait_url text,
  p_ideology public.character_ideology,
  p_biography text default ''
)
returns public.characters
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_profile_id uuid := auth.uid();
  v_character public.characters;
begin
  if v_profile_id is null then
    raise exception 'Usuário não autenticado';
  end if;

  if exists (
    select 1 from public.characters
    where profile_id = v_profile_id
  ) then
    raise exception 'Este usuário já possui um personagem';
  end if;

  insert into public.characters (
    profile_id,
    given_name,
    surname,
    state_code,
    municipality,
    birth_date,
    portrait_url,
    ideology,
    biography
  )
  values (
    v_profile_id,
    trim(p_given_name),
    trim(p_surname),
    upper(trim(p_state_code)),
    trim(p_municipality),
    p_birth_date,
    nullif(trim(p_portrait_url), ''),
    p_ideology,
    coalesce(trim(p_biography), '')
  )
  returning * into v_character;

  insert into public.wallets (profile_id, balance, currency_code, season)
  values (v_profile_id, 5000.00, 'BRL', 1)
  on conflict (profile_id) do nothing;

  insert into public.wallet_transactions (
    profile_id,
    transaction_type,
    amount,
    description
  )
  values (
    v_profile_id,
    'season_start',
    5000.00,
    'Saldo inicial da temporada'
  );

  return v_character;
end;
$$;

revoke all on function public.create_character(text, text, text, text, date, text, public.character_ideology, text)
from public;
grant execute on function public.create_character(text, text, text, text, date, text, public.character_ideology, text)
to authenticated;

create or replace view public.public_characters as
select
  c.profile_id,
  c.given_name,
  c.surname,
  c.state_code,
  c.municipality,
  c.portrait_url,
  c.ideology::text as ideology,
  c.biography,
  c.created_at
from public.characters c;

grant select on public.public_characters to anon, authenticated;

alter table public.characters enable row level security;
alter table public.wallets enable row level security;
alter table public.wallet_transactions enable row level security;
alter table public.uap_threads enable row level security;
alter table public.uap_messages enable row level security;
alter table public.social_posts enable row level security;
alter table public.social_likes enable row level security;

create policy "characters_read_authenticated"
on public.characters for select to authenticated using (true);

create policy "characters_update_own"
on public.characters for update to authenticated
using (profile_id = (select auth.uid()))
with check (profile_id = (select auth.uid()));

create policy "wallet_read_own"
on public.wallets for select to authenticated
using (profile_id = (select auth.uid()));

create policy "wallet_transactions_read_own"
on public.wallet_transactions for select to authenticated
using (profile_id = (select auth.uid()));

create policy "social_posts_read_authenticated"
on public.social_posts for select to authenticated using (true);

create policy "social_posts_insert_own"
on public.social_posts for insert to authenticated
with check (author_id = (select auth.uid()));

create policy "social_posts_update_own"
on public.social_posts for update to authenticated
using (author_id = (select auth.uid()))
with check (author_id = (select auth.uid()));

create policy "social_posts_delete_own"
on public.social_posts for delete to authenticated
using (author_id = (select auth.uid()));

create policy "social_likes_read_authenticated"
on public.social_likes for select to authenticated using (true);

create policy "social_likes_insert_own"
on public.social_likes for insert to authenticated
with check (profile_id = (select auth.uid()));

create policy "social_likes_delete_own"
on public.social_likes for delete to authenticated
using (profile_id = (select auth.uid()));

create policy "uap_threads_participants"
on public.uap_threads for select to authenticated
using (
  participant_a = (select auth.uid())
  or participant_b = (select auth.uid())
);

create policy "uap_threads_create_participant"
on public.uap_threads for insert to authenticated
with check (
  participant_a = (select auth.uid())
  or participant_b = (select auth.uid())
);

create policy "uap_messages_participants"
on public.uap_messages for select to authenticated
using (
  exists (
    select 1
    from public.uap_threads t
    where t.id = thread_id
      and (
        t.participant_a = (select auth.uid())
        or t.participant_b = (select auth.uid())
      )
  )
);

create policy "uap_messages_send_as_participant"
on public.uap_messages for insert to authenticated
with check (
  sender_id = (select auth.uid())
  and exists (
    select 1
    from public.uap_threads t
    where t.id = thread_id
      and (
        t.participant_a = (select auth.uid())
        or t.participant_b = (select auth.uid())
      )
  )
);

commit;
