import Link from "next/link";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { connection } from "next/server";
import { createClient } from "@/utils/supabase/server";
import { explainSupabaseQueryError } from "@/lib/supabase-query-error";

export const instant = false;

type Post = {
  id: string;
  author_id: string;
  body: string;
  created_at: string;
  simulated_at: string | null;
};

function formatSimulatedDate(value: string | null) {
  if (!value) return "Data RPG não registrada";
  return new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: "UTC",
  }).format(new Date(value));
}

function getTopics(posts: Post[]) {
  const counts = new Map<string, number>();
  for (const post of posts) {
    for (const match of post.body.matchAll(/#[\p{L}\d_]+/gu)) {
      const topic = match[0];
      counts.set(topic, (counts.get(topic) ?? 0) + 1);
    }
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5);
}

export default async function BluePage({
  searchParams,
}: {
  searchParams: Promise<{ busca?: string; assunto?: string; erro?: string }>;
}) {
  await connection();
  const params = await searchParams;
  const supabase = await createClient();
  const { data: userData } = await supabase.auth.getUser();
  const user = userData.user;

  const { error: clockSyncError } = await supabase.rpc(
    "sync_simulation_clock"
  );
  const { data: clockState, error: clockStateError } = await supabase
    .from("simulation_clock_public")
    .select("turn_number, simulated_year, simulated_month, simulated_at, is_running")
    .maybeSingle();

  async function publishPost(formData: FormData) {
    "use server";
    const client = await createClient();
    const { data: auth } = await client.auth.getUser();
    if (!auth.user) redirect("/login");

    const body = String(formData.get("body") ?? "").trim();
    if (!body || body.length > 280) {
      redirect("/social?erro=Escreva+uma+publica%C3%A7%C3%A3o+de+at%C3%A9+280+caracteres");
    }

    const { data: character, error: characterError } = await client
      .from("characters")
      .select("profile_id")
      .eq("profile_id", auth.user.id)
      .maybeSingle();

    if (characterError || !character) {
      redirect("/personagem?error=Crie+seu+personagem+antes+de+publicar");
    }

    const { error: clockError } = await client.rpc("sync_simulation_clock");
    if (clockError) {
      redirect(
        `/social?erro=${encodeURIComponent(
          "Não foi possível sincronizar o calendário RPG. Confira a migração do relógio."
        )}`
      );
    }

    const { error } = await client.from("social_posts").insert({
      author_id: auth.user.id,
      body,
    });

    if (error) {
      redirect("/social?erro=N%C3%A3o+foi+poss%C3%ADvel+publicar.+Confira+as+migra%C3%A7%C3%B5es+do+Supabase");
    }

    revalidatePath("/social");
    redirect("/social");
  }

  async function toggleLike(formData: FormData) {
    "use server";
    const client = await createClient();
    const { data: auth } = await client.auth.getUser();
    if (!auth.user) redirect("/login");

    const postId = String(formData.get("post_id") ?? "");
    const { data: existing, error: readError } = await client
      .from("social_likes")
      .select("post_id")
      .eq("post_id", postId)
      .eq("profile_id", auth.user.id)
      .maybeSingle();

    if (readError) {
      redirect("/social?erro=N%C3%A3o+foi+poss%C3%ADvel+atualizar+a+curtida");
    }

    const { error } = existing
      ? await client
          .from("social_likes")
          .delete()
          .eq("post_id", postId)
          .eq("profile_id", auth.user.id)
      : await client.from("social_likes").insert({
          post_id: postId,
          profile_id: auth.user.id,
        });

    if (error) {
      redirect("/social?erro=N%C3%A3o+foi+poss%C3%ADvel+atualizar+a+curtida");
    }

    revalidatePath("/social");
  }

  let postsQuery = supabase
    .from("social_posts")
    .select("id, author_id, body, created_at, simulated_at")
    .order("created_at", { ascending: false })
    .limit(50);

  const search = params.busca?.trim();
  if (search) postsQuery = postsQuery.ilike("body", `%${search}%`);
  if (params.assunto) {
    postsQuery = postsQuery.ilike("body", `%${params.assunto}%`);
  }

  const { data: postsData, error: postsError } = await postsQuery;
  const posts = (postsData ?? []) as Post[];
  const postIds = posts.map((post) => post.id);
  const authorIds = [...new Set(posts.map((post) => post.author_id))];

  const [{ data: characters }, { data: likeCounts }, { data: myLikes }] =
    await Promise.all([
    authorIds.length
      ? supabase
          .from("public_characters")
          .select("profile_id, given_name, surname, portrait_url")
          .in("profile_id", authorIds)
      : Promise.resolve({ data: [] }),
    postIds.length
      ? supabase
          .from("social_post_like_counts")
          .select("post_id, like_count")
          .in("post_id", postIds)
      : Promise.resolve({ data: [] }),
    user && postIds.length
      ? supabase
          .from("social_likes")
          .select("post_id")
          .eq("profile_id", user.id)
          .in("post_id", postIds)
      : Promise.resolve({ data: [] }),
    ]);

  const characterById = new Map(
    (characters ?? []).map((character) => [character.profile_id, character])
  );
  const topics = getTopics(posts);

  const { data: bills } = await supabase
    .from("bills")
    .select("id, title, status, created_at")
    .order("created_at", { ascending: false })
    .limit(4);

  const { data: elections } = await supabase
    .from("elections")
    .select("id, title, status")
    .not("status", "in", "(completed,cancelled)")
    .limit(4);

  return (
    <div className="blue-layout">
      <aside className="blue-left-rail">
        <div className="blue-brand"><span>B</span> Blue</div>
        <nav className="blue-local-nav" aria-label="Navegação do Blue">
          <Link className="blue-local-active" href="/social"><span>⌂</span> Para você</Link>
          <Link href="/governo"><span>◉</span> Política nacional</Link>
          <Link href="/governo/legislativo"><span>▤</span> Legislação</Link>
          <Link href="/eleicoes"><span>◈</span> Eleições</Link>
          <Link href="/vida"><span>◌</span> Meu perfil</Link>
        </nav>
        {user ? (
          <Link className="blue-compose-link" href="#composer">Publicar</Link>
        ) : (
          <Link className="blue-compose-link" href="/login">Entrar para publicar</Link>
        )}
        <div className="blue-left-note">
          <span className="blue-live-dot" />
          REPÚBLICA ·{" "}
          {clockState
            ? `${String(clockState.simulated_month).padStart(2, "0")}/${clockState.simulated_year}`
            : "1990"}
        </div>
      </aside>

      <section className="blue-main-column">
        <header className="blue-feed-tabs">
          <Link href="/social" className={!params.assunto ? "selected" : ""}>
            Para você
          </Link>
          <Link href="/social?assunto=%23pol%C3%ADtica">
            Política
          </Link>
          <span>PUBLICAÇÕES DA SIMULAÇÃO</span>
        </header>

        {clockSyncError || clockStateError ? (
          <div className="blue-error" role="alert">
            O relógio RPG não está disponível. Aplique a migração{" "}
            <code>20261207200000_simulation_clock_and_uap_profiles.sql</code>.
          </div>
        ) : clockState ? (
          <div className="blue-rpg-clock">
            <span>DATA E HORA RPG</span>
            <strong>{formatSimulatedDate(clockState.simulated_at)}</strong>
            <small>
              Turno {String(clockState.turn_number).padStart(2, "0")} ·{" "}
              {clockState.is_running ? "calendário ativo" : "aguardando início"}
            </small>
          </div>
        ) : null}

        {user ? (
          <form id="composer" action={publishPost} className="blue-composer">
            <div className="blue-avatar blue-avatar-own">
              {user.email?.[0]?.toUpperCase() ?? "C"}
            </div>
            <div className="blue-composer-content">
              <textarea
                name="body"
                required
                maxLength={280}
                rows={3}
                placeholder="O que está acontecendo na República?"
              />
              <div className="blue-composer-footer">
                <span>Compartilhe uma ideia ou acontecimento · 280 caracteres</span>
                <button type="submit" className="blue-post-button">Publicar</button>
              </div>
            </div>
          </form>
        ) : (
          <div className="blue-signin-prompt">
            <p>Entre na conversa pública da República.</p>
            <Link href="/login">Entrar</Link>
          </div>
        )}

        {params.erro && (
          <div className="blue-error" role="alert">{params.erro}</div>
        )}

        {postsError ? (
          <div className="blue-empty-state">
            <span className="blue-empty-symbol">!</span>
            <h2>O feed ainda não está conectado</h2>
            <p>
              {explainSupabaseQueryError("social_posts", postsError)}
            </p>
          </div>
        ) : posts.length ? (
          <div className="blue-feed">
            {posts.map((post) => {
              const character = characterById.get(post.author_id);
              const displayName = character
                ? `${character.given_name} ${character.surname}`
                : "Personagem";
              const likeCount = Number(
                likeCounts?.find((item) => item.post_id === post.id)?.like_count ??
                  0
              );
              const liked = (myLikes ?? []).some(
                (like) => like.post_id === post.id
              );

              return (
                <article key={post.id} className="blue-post">
                  {character?.portrait_url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={character.portrait_url}
                      alt=""
                      className="blue-avatar blue-avatar-image"
                    />
                  ) : (
                    <div className="blue-avatar">
                      {displayName.split(" ").slice(0, 2).map((part) => part[0]).join("").toUpperCase()}
                    </div>
                  )}
                  <div className="blue-post-content">
                    <header>
                      <strong>{displayName}</strong>
                      <span>@personagem</span>
                      <i>·</i>
                      <time dateTime={post.simulated_at ?? undefined}>
                        {formatSimulatedDate(post.simulated_at)}
                      </time>
                    </header>
                    <p className="blue-post-text">{post.body}</p>
                    <footer>
                      <span aria-label="Respostas">◌ <small>—</small></span>
                      <span aria-label="Compartilhamentos">↗ <small>—</small></span>
                      {user ? (
                        <form action={toggleLike}>
                          <input type="hidden" name="post_id" value={post.id} />
                          <button
                            type="submit"
                            className={liked ? "blue-liked" : ""}
                            aria-label={liked ? "Remover curtida" : "Curtir"}
                          >
                            {liked ? "♥" : "♡"} <small>{likeCount}</small>
                          </button>
                        </form>
                      ) : (
                        <span>♡ <small>{likeCount}</small></span>
                      )}
                      <Link
                        href={`/social?busca=${encodeURIComponent(
                          post.body.slice(0, 40)
                        )}`}
                      >
                        ⌕ <small>Semelhantes</small>
                      </Link>
                    </footer>
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <div className="blue-empty-state">
            <span className="blue-empty-symbol">B</span>
            <h2>O debate começa com você</h2>
            <p>
              Ainda não há publicações. Compartilhe uma proposta ou acompanhe
              a atividade política para iniciar a conversa.
            </p>
          </div>
        )}
      </section>

      <aside className="blue-right-rail">
        <form action="/social" className="blue-search">
          <span>⌕</span>
          <input
            name="busca"
            defaultValue={search}
            placeholder="Buscar no Blue"
            aria-label="Buscar publicações"
          />
        </form>

        <section className="blue-side-card">
          <h2>Assuntos em pauta</h2>
          {topics.length ? (
            topics.map(([topic, count]) => (
              <Link
                key={topic}
                href={`/social?assunto=${encodeURIComponent(topic)}`}
                className="blue-topic"
              >
                <span>Discussão na comunidade</span>
                <strong>{topic}</strong>
                <small>{count} publicações</small>
              </Link>
            ))
          ) : (
            <p className="blue-side-empty">
              Os assuntos aparecem aqui conforme os jogadores publicam hashtags.
            </p>
          )}
        </section>

        <section className="blue-side-card">
          <h2>Congresso em movimento</h2>
          {(bills ?? []).length ? (
            bills?.map((bill) => (
              <Link key={bill.id} href="/governo/legislativo" className="blue-activity">
                <span>Proposição · {bill.status}</span>
                <strong>{bill.title}</strong>
              </Link>
            ))
          ) : (
            <p className="blue-side-empty">
              Nenhuma proposição legislativa cadastrada.
            </p>
          )}
        </section>

        <section className="blue-side-card">
          <h2>Eleições</h2>
          {(elections ?? []).length ? (
            elections?.map((election) => (
              <Link key={election.id} href="/eleicoes" className="blue-activity">
                <span>Processo eleitoral · {election.status}</span>
                <strong>{election.title}</strong>
              </Link>
            ))
          ) : (
            <p className="blue-side-empty">
              Não há processos eleitorais em andamento.
            </p>
          )}
        </section>

        <p className="blue-disclaimer">
          Blue é uma rede social fictícia do CIVITAS. As discussões não
          representam comunicação oficial do governo.
        </p>
      </aside>
    </div>
  );
}
