-- CIVITAS | Privilégios SQL para as operações já protegidas por RLS

begin;

grant select on public.turns, public.characters, public.wallets,
  public.mandates to authenticated;

grant insert on public.player_actions to authenticated;

grant insert on public.social_posts to authenticated;
grant select, insert, delete on public.social_likes to authenticated;

grant select, insert on public.uap_threads, public.uap_messages
to authenticated;

grant insert on public.election_candidates, public.election_ballots,
  public.bills to authenticated;

commit;
