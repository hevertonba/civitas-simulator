-- CIVITAS | Views públicas do Painel de Governo Federal
-- Mantém os dados institucionais legíveis pela aplicação, sem liberar tabelas internas.

begin;

insert into public.turns (
  turn_number,
  simulated_year,
  simulated_month,
  status,
  engine_version
)
values (
  1,
  1990,
  3,
  'open',
  '0.1'
)
on conflict (turn_number) do nothing;

update public.national_state
set current_turn_id = (
  select id
  from public.turns
  where turn_number = 1
)
where id = 1
  and current_turn_id is null;

do $$
begin
  if not exists (
    select 1
    from pg_views
    where schemaname = 'public'
      and viewname = 'public_profiles'
  ) then
    execute $view$
      create view public.public_profiles
      with (security_invoker = false) as
      select id, display_name, platform_role
      from public.profiles
    $view$;
  end if;

  if not exists (
    select 1
    from pg_views
    where schemaname = 'public'
      and viewname = 'public_government'
  ) then
    execute $view$
      create view public.public_government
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
        m.end_turn
      from public.institutions i
      join public.offices o on o.institution_id = i.id
      cross join current_context cc
      left join lateral (
        select m.*
        from public.mandates m
        where m.office_id = o.id
          and m.status = 'active'
        order by m.start_turn desc
        limit 1
      ) m on true
      left join public.profiles p on p.id = m.profile_id
      where i.is_active = true
        and o.is_active = true
    $view$;
  end if;
end;
$$;

grant select on public.public_profiles to anon, authenticated;
grant select on public.public_government to anon, authenticated;

commit;
