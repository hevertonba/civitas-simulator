-- CIVITAS | Feed público, dados institucionais e integridade de conversas

begin;

create policy "social_posts_read_anon"
on public.social_posts for select to anon using (true);

grant select on public.social_posts to anon, authenticated;

create or replace view public.social_post_like_counts
with (security_invoker = false) as
select post_id, count(*)::bigint as like_count
from public.social_likes
group by post_id;

grant select on public.social_post_like_counts to anon, authenticated;

drop policy if exists "social_likes_read_authenticated"
on public.social_likes;
create policy "social_likes_read_own"
on public.social_likes for select to authenticated
using (profile_id = (select auth.uid()));

create policy "institutions_read_anon"
on public.institutions for select to anon using (true);
create policy "offices_read_anon"
on public.offices for select to anon using (true);
create policy "elections_read_anon"
on public.elections for select to anon using (true);
create policy "candidates_read_anon"
on public.election_candidates for select to anon using (true);
create policy "bills_read_anon"
on public.bills for select to anon using (true);
create policy "laws_read_anon"
on public.laws for select to anon using (true);

grant select on public.institutions, public.offices, public.elections,
  public.election_candidates, public.bills, public.laws
to anon, authenticated;

create or replace function public.touch_uap_thread_on_message()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.uap_threads
  set updated_at = now()
  where id = new.thread_id;

  return new;
end;
$$;

create trigger uap_message_updates_thread
after insert on public.uap_messages
for each row execute function public.touch_uap_thread_on_message();

drop policy if exists "uap_threads_create_participant"
on public.uap_threads;

create policy "uap_threads_create_between_characters"
on public.uap_threads for insert to authenticated
with check (
  (
    participant_a = (select auth.uid())
    or participant_b = (select auth.uid())
  )
  and exists (
    select 1
    from public.characters own_character
    where own_character.profile_id = (select auth.uid())
  )
  and exists (
    select 1
    from public.characters other_character
    where other_character.profile_id =
      case
        when participant_a = (select auth.uid()) then participant_b
        else participant_a
      end
  )
);

commit;
