-- CIVITAS | Reconcile the current turn left in draft by an earlier seed.
-- Only opens the referenced current turn when no other turn is already open.

begin;

do $$
declare
  v_current_turn_id uuid;
  v_current_status public.turn_status;
begin
  select ns.current_turn_id
  into v_current_turn_id
  from public.national_state ns
  where ns.id = 1
  for update;

  if v_current_turn_id is null then
    raise exception 'O turno atual da simulacao nao esta configurado';
  end if;

  select t.status
  into v_current_status
  from public.turns t
  where t.id = v_current_turn_id
  for update;

  if not found then
    raise exception 'O turno referenciado pelo estado nacional nao existe';
  end if;

  if exists (
    select 1
    from public.turns t
    where t.status = 'open'
      and t.id <> v_current_turn_id
  ) then
    raise exception 'Outro turno ja esta aberto; revise o calendario antes de continuar';
  end if;

  if v_current_status = 'draft' then
    update public.turns
    set status = 'open'
    where id = v_current_turn_id;
  elsif v_current_status <> 'open' then
    raise exception 'O turno atual esta em estado %, nao sera alterado automaticamente',
      v_current_status;
  end if;
end;
$$;

commit;
