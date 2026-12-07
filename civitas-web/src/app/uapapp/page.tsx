import { createClient } from "@/utils/supabase/server";
import { connection } from "next/server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import Link from "next/link";
import { explainSupabaseQueryError } from "@/lib/supabase-query-error";

export const instant = false;

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function formatSimulatedTime(value: string | null, withDate = false) {
  if (!value) return "Data RPG não registrada";

  return new Intl.DateTimeFormat(
    "pt-BR",
    withDate
      ? { dateStyle: "short", timeStyle: "short", timeZone: "UTC" }
      : { hour: "2-digit", minute: "2-digit", timeZone: "UTC" }
  ).format(new Date(value));
}

export default async function UapAppPage({
  searchParams,
}: {
  searchParams: Promise<{
    thread?: string;
    busca?: string;
    erro?: string;
    salvo?: string;
  }>;
}) {
  await connection();
  const params = await searchParams;
  const supabase = await createClient();
  const { data: userData } = await supabase.auth.getUser();
  const user = userData.user;

  if (!user) {
    return (
      <div>
        <section className="mb-9 border-b border-white/10 pb-8">
          <p className="page-eyebrow">MENSAGENS PRIVADAS · CIVITAS</p>
          <h1 className="page-title">UapApp</h1>
          <p className="page-description">
            Conversas diretas entre os personagens da República.
          </p>
        </section>
        <section className="panel-card max-w-xl p-8">
          <h2 className="text-xl font-bold text-[#263449]">
            Entre para abrir suas conversas
          </h2>
          <Link className="primary-button mt-5 inline-grid place-items-center" href="/login">
            Entrar
          </Link>
        </section>
      </div>
    );
  }

  const { data: ownCharacter, error: ownCharacterError } = await supabase
    .from("characters")
    .select("given_name, surname, portrait_url")
    .eq("profile_id", user.id)
    .maybeSingle();

  const { data: ownUapProfile, error: ownUapProfileError } = await supabase
    .from("uap_profiles")
    .select("profile_id, rp_number, display_name, avatar_url, status_message")
    .eq("profile_id", user.id)
    .maybeSingle();

  async function saveUapProfile(formData: FormData) {
    "use server";
    const client = await createClient();
    const { data: auth } = await client.auth.getUser();
    if (!auth.user) redirect("/login");

    const displayName = String(formData.get("display_name") ?? "").trim();
    const avatarUrl = String(formData.get("avatar_url") ?? "").trim();
    const statusMessage = String(formData.get("status_message") ?? "").trim();
    let parsedAvatar: URL;
    try {
      parsedAvatar = new URL(avatarUrl);
    } catch {
      redirect("/uapapp?erro=Informe+um+link+de+imagem+valido");
    }

    if (
      displayName.length < 2 ||
      displayName.length > 60 ||
      avatarUrl.length > 2048 ||
      !["http:", "https:"].includes(parsedAvatar.protocol) ||
      statusMessage.length < 1 ||
      statusMessage.length > 120
    ) {
      redirect("/uapapp?erro=Preencha+nome,+foto+e+recado+nos+limites+indicados");
    }

    const { data: character, error: characterError } = await client
      .from("characters")
      .select("profile_id")
      .eq("profile_id", auth.user.id)
      .maybeSingle();
    if (characterError || !character) {
      redirect("/personagem?error=Crie+seu+personagem+antes+de+usar+o+UapApp");
    }

    const { error } = await client.from("uap_profiles").upsert(
      {
        profile_id: auth.user.id,
        display_name: displayName,
        avatar_url: avatarUrl,
        status_message: statusMessage,
      },
      { onConflict: "profile_id" }
    );

    if (error) {
      redirect(
        `/uapapp?erro=${encodeURIComponent(
          "Não foi possível salvar seu perfil. Confira se a migração do UapApp está aplicada."
        )}`
      );
    }

    revalidatePath("/uapapp");
    redirect("/uapapp?salvo=perfil");
  }

  if (ownCharacterError) {
    return (
      <div className="form-feedback form-feedback-error" role="alert">
        Não foi possível consultar seu personagem no Supabase.
      </div>
    );
  }

  if (!ownCharacter) {
    return (
      <section className="uap-onboarding">
        <p className="page-eyebrow">MENSAGENS PRIVADAS · CIVITAS</p>
        <h1 className="page-title">Prepare seu UapApp</h1>
        <p className="page-description">
          Crie um personagem antes de ativar o mensageiro da República.
        </p>
        <Link className="uap-onboarding-submit" href="/personagem">
          Criar personagem
        </Link>
      </section>
    );
  }

  if (ownUapProfileError) {
    return (
      <div className="form-feedback form-feedback-error" role="alert">
        <strong>Módulo UapApp indisponível</strong>
        <p>{explainSupabaseQueryError("uap_profiles", ownUapProfileError)}</p>
        <p>
          Aplique a migração{" "}
          <code>20261207200000_simulation_clock_and_uap_profiles.sql</code>.
        </p>
      </div>
    );
  }

  if (!ownUapProfile) {
    return (
      <section className="uap-onboarding">
        <p className="page-eyebrow">SEU PERFIL NO MENSAGEIRO</p>
        <h1 className="page-title">Ative seu UapApp</h1>
        <p className="page-description">
          Personalize sua identidade antes de abrir a caixa de entrada. Seu
          número RP será criado automaticamente e só funciona dentro do CIVITAS.
        </p>
        {params.erro && (
          <div className="form-feedback form-feedback-error" role="alert">
            {params.erro}
          </div>
        )}
        <form action={saveUapProfile} className="uap-profile-form">
          <label className="form-field">
            <span>Nome exibido</span>
            <input
              name="display_name"
              required
              minLength={2}
              maxLength={60}
              defaultValue={`${ownCharacter.given_name} ${ownCharacter.surname}`}
            />
          </label>
          <label className="form-field">
            <span>Foto de perfil · link de imagem</span>
            <input
              name="avatar_url"
              type="url"
              required
              maxLength={2048}
              defaultValue={ownCharacter.portrait_url ?? ""}
              placeholder="https://..."
            />
          </label>
          <label className="form-field">
            <span>Recado</span>
            <input
              name="status_message"
              required
              minLength={1}
              maxLength={120}
              placeholder="Escreva um recado para seus contatos"
            />
          </label>
          <p className="uap-profile-note">
            O número é fictício e não pode receber chamadas ou mensagens fora
            do UapApp.
          </p>
          <button type="submit" className="uap-onboarding-submit">
            Criar perfil e número UapApp
          </button>
        </form>
      </section>
    );
  }

  const { data: threads, error: threadsError } = await supabase
    .from("uap_threads")
    .select("id, participant_a, participant_b, updated_at")
    .or(`participant_a.eq.${user.id},participant_b.eq.${user.id}`)
    .order("updated_at", { ascending: false });

  const threadIds = (threads ?? []).map((thread) => thread.id);
  const participantIds = [
    ...new Set(
      (threads ?? []).flatMap((thread) => [
        thread.participant_a,
        thread.participant_b,
      ])
    ),
  ];

  const [{ data: contacts, error: contactsError }, { data: messages }] =
    await Promise.all([
      supabase
        .from("public_uap_profiles")
        .select("profile_id, rp_number, display_name, avatar_url, status_message")
        .neq("profile_id", user.id)
        .limit(100),
      threadIds.length
        ? supabase
            .from("uap_messages")
            .select("id, thread_id, sender_id, body, created_at, simulated_at")
            .in("thread_id", threadIds)
            .order("created_at", { ascending: false })
            .limit(500)
        : Promise.resolve({ data: [] }),
    ]);

  const contactIds = [
    ...new Set([
      ...participantIds,
      ...(contacts ?? []).map((contact) => contact.profile_id),
    ]),
  ];
  const { data: allCharacters } = contactIds.length
    ? await supabase
        .from("public_uap_profiles")
        .select("profile_id, rp_number, display_name, avatar_url, status_message")
        .in("profile_id", contactIds)
    : { data: [] };

  const characterById = new Map(
    (allCharacters ?? []).map((character) => [character.profile_id, character])
  );
  const lastMessageByThread = new Map<
    string,
    NonNullable<typeof messages>[number]
  >();
  for (const message of messages ?? []) {
    if (!lastMessageByThread.has(message.thread_id)) {
      lastMessageByThread.set(message.thread_id, message);
    }
  }

  async function startThread(formData: FormData) {
    "use server";
    const client = await createClient();
    const { data: auth } = await client.auth.getUser();
    if (!auth.user) redirect("/login");

    const { data: ownCharacter, error: ownCharacterError } = await client
      .from("characters")
      .select("profile_id")
      .eq("profile_id", auth.user.id)
      .maybeSingle();
    if (ownCharacterError || !ownCharacter) {
      redirect(
        "/personagem?error=Crie+seu+personagem+antes+de+iniciar+conversas"
      );
    }

    const { data: ownProfile, error: ownProfileError } = await client
      .from("uap_profiles")
      .select("profile_id")
      .eq("profile_id", auth.user.id)
      .maybeSingle();
    if (ownProfileError || !ownProfile) {
      redirect("/uapapp?erro=Configure+seu+perfil+antes+de+iniciar+conversas");
    }

    const recipient = String(formData.get("participant_b") ?? "");
    if (!uuidPattern.test(recipient) || recipient === auth.user.id) {
      redirect("/uapapp?erro=Selecione+um+personagem+v%C3%A1lido");
    }

    const { data: registered, error: characterError } = await client
      .from("public_uap_profiles")
      .select("profile_id")
      .eq("profile_id", recipient)
      .maybeSingle();

    if (characterError || !registered) {
      redirect("/uapapp?erro=Personagem+n%C3%A3o+encontrado");
    }

    const [participantA, participantB] =
      auth.user.id.localeCompare(recipient) < 0
        ? [auth.user.id, recipient]
        : [recipient, auth.user.id];

    const { data: existing, error: lookupError } = await client
      .from("uap_threads")
      .select("id")
      .eq("participant_a", participantA)
      .eq("participant_b", participantB)
      .maybeSingle();

    if (lookupError) {
      redirect("/uapapp?erro=N%C3%A3o+foi+poss%C3%ADvel+consultar+as+conversas");
    }

    let threadId = existing?.id;
    if (!threadId) {
      const { data: created, error } = await client
        .from("uap_threads")
        .insert({ participant_a: participantA, participant_b: participantB })
        .select("id")
        .single();

      if (error || !created) {
        redirect("/uapapp?erro=N%C3%A3o+foi+poss%C3%ADvel+iniciar+a+conversa");
      }
      threadId = created.id;
    }

    revalidatePath("/uapapp");
    redirect(`/uapapp?thread=${threadId}`);
  }

  async function sendMessage(formData: FormData) {
    "use server";
    const client = await createClient();
    const { data: auth } = await client.auth.getUser();
    if (!auth.user) redirect("/login");

    const threadId = String(formData.get("thread_id") ?? "");
    const body = String(formData.get("body") ?? "").trim();
    if (!uuidPattern.test(threadId) || !body || body.length > 1000) {
      redirect("/uapapp?erro=Confira+a+mensagem+e+tente+novamente");
    }

    const { error: clockError } = await client.rpc("sync_simulation_clock");
    if (clockError) {
      redirect(
        `/uapapp?thread=${threadId}&erro=${encodeURIComponent(
          "Não foi possível sincronizar o calendário RPG. Confira a migração do relógio."
        )}`
      );
    }

    const { error } = await client.from("uap_messages").insert({
      thread_id: threadId,
      sender_id: auth.user.id,
      body,
    });

    if (error) {
      redirect(
        `/uapapp?thread=${threadId}&erro=${encodeURIComponent("A mensagem não foi enviada. Verifique a conexão e as permissões.")}`
      );
    }

    revalidatePath("/uapapp");
    redirect(`/uapapp?thread=${threadId}`);
  }

  const selectedThread = (threads ?? []).find(
    (thread) => thread.id === params.thread
  );
  const selectedMessages = selectedThread
    ? (messages ?? [])
        .filter((message) => message.thread_id === selectedThread.id)
        .sort(
          (a, b) =>
            new Date(a.created_at).getTime() -
            new Date(b.created_at).getTime()
        )
    : [];
  const search = params.busca?.trim().toLocaleLowerCase("pt-BR");
  const visibleThreads = (threads ?? []).filter((thread) => {
    const otherId =
      thread.participant_a === user.id
        ? thread.participant_b
        : thread.participant_a;
    const contact = characterById.get(otherId);
    const lastMessage = lastMessageByThread.get(thread.id);
    const text = `${contact?.display_name ?? ""} ${
      lastMessage?.body ?? ""
    }`.toLocaleLowerCase("pt-BR");
    return !search || text.includes(search);
  });

  if (threadsError || contactsError) {
    return (
      <div>
        <section className="mb-9 border-b border-white/10 pb-8">
          <p className="page-eyebrow">MENSAGENS PRIVADAS · CIVITAS</p>
          <h1 className="page-title">UapApp</h1>
          <p className="page-description">
            Conversas diretas entre os personagens da República.
          </p>
        </section>
        <div className="form-feedback form-feedback-error" role="alert">
          <strong>Mensagens temporariamente indisponíveis</strong>
          <p>
            As tabelas de mensagens e personagens ainda precisam estar
            disponíveis no Supabase para abrir conversas.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div>
      <section className="uap-page-header">
        <div>
          <p className="page-eyebrow">MENSAGENS PRIVADAS · CIVITAS</p>
          <h1 className="page-title">UapApp</h1>
          <p className="page-description">
            Conversas diretas entre os personagens da República.
          </p>
        </div>
        <div className="uap-identity">
          <strong>{ownUapProfile.rp_number}</strong>
          <span>Número RP · fictício e não discável</span>
          <details className="uap-profile-settings">
            <summary>Editar perfil</summary>
            <form action={saveUapProfile} className="uap-profile-form">
              <label className="form-field">
                <span>Nome exibido</span>
                <input
                  name="display_name"
                  required
                  minLength={2}
                  maxLength={60}
                  defaultValue={ownUapProfile.display_name}
                />
              </label>
              <label className="form-field">
                <span>Foto de perfil · link de imagem</span>
                <input
                  name="avatar_url"
                  type="url"
                  required
                  maxLength={2048}
                  defaultValue={ownUapProfile.avatar_url}
                />
              </label>
              <label className="form-field">
                <span>Recado</span>
                <input
                  name="status_message"
                  required
                  minLength={1}
                  maxLength={120}
                  defaultValue={ownUapProfile.status_message}
                />
              </label>
              <button type="submit" className="uap-onboarding-submit">
                Salvar alterações
              </button>
            </form>
          </details>
        </div>
      </section>

      {params.erro && (
        <div className="form-feedback form-feedback-error" role="alert">
          {params.erro}
        </div>
      )}
      {params.salvo === "perfil" && (
        <div className="form-feedback form-feedback-success" role="status">
          Seu perfil e número UapApp estão prontos.
        </div>
      )}

      <section className="uap-shell" aria-label="Mensagens UapApp">
        <aside className="uap-sidebar">
          <header className="uap-sidebar-header">
            <h2>Conversas</h2>
            <div className="uap-header-actions">
              <span className="uap-conversation-count">
                {(threads ?? []).length}
              </span>
              <a className="uap-new-chat" href="#nova-conversa" aria-label="Iniciar conversa">
                +
              </a>
            </div>
          </header>

          <form action="/uapapp" className="uap-search">
            <input
              name="busca"
              defaultValue={params.busca}
              placeholder="Buscar conversa ou personagem"
              aria-label="Buscar conversa"
            />
          </form>

          <div className="uap-tabs">
            <span className="selected">Todas</span>
            <span>Mensagens diretas</span>
          </div>

          <div className="uap-conversation-list">
            {visibleThreads.map((thread) => {
              const otherId =
                thread.participant_a === user.id
                  ? thread.participant_b
                  : thread.participant_a;
              const contact = characterById.get(otherId);
              const lastMessage = lastMessageByThread.get(thread.id);
              return (
                <Link
                  key={thread.id}
                  href={`/uapapp?thread=${thread.id}`}
                  className={`uap-conversation ${
                    selectedThread?.id === thread.id
                      ? "uap-conversation-active"
                      : ""
                  }`}
                >
                  <span className="uap-avatar">
                    {contact?.avatar_url ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={contact.avatar_url} alt="" />
                    ) : (
                      `${contact?.display_name?.[0] ?? "?"}`.toUpperCase()
                    )}
                  </span>
                  <span className="uap-conversation-copy">
                    <span className="uap-conversation-title">
                      <strong>{contact?.display_name ?? "Personagem"}</strong>
                      {lastMessage && (
                        <time>
                          {formatSimulatedTime(lastMessage.simulated_at)}
                        </time>
                      )}
                    </span>
                    <p>
                      {lastMessage
                        ? `${lastMessage.sender_id === user.id ? "Você: " : ""}${lastMessage.body}`
                        : contact?.status_message ?? "Conversa iniciada"}
                    </p>
                  </span>
                </Link>
              );
            })}

            {visibleThreads.length === 0 && (
              <p className="uap-list-empty">
                {search
                  ? "Nenhuma conversa corresponde à busca."
                  : "Suas conversas aparecerão aqui."}
              </p>
            )}
          </div>

          <form id="nova-conversa" action={startThread} className="uap-new-form">
            <label htmlFor="participant_b" className="uap-new-label">
              Nova conversa
            </label>
            <select id="participant_b" name="participant_b" required defaultValue="">
              <option value="" disabled>
                Escolha um personagem
              </option>
              {(contacts ?? []).map((contact) => (
                <option key={contact.profile_id} value={contact.profile_id}>
                  {contact.display_name} · {contact.rp_number}
                </option>
              ))}
            </select>
            <button type="submit" className="uap-start-button">
              Começar conversa
            </button>
            {(contacts ?? []).length === 0 && (
              <p className="uap-register-hint">
                Não há outros perfis UapApp disponíveis para conversar.
              </p>
            )}
          </form>
        </aside>

        <div className="uap-chat">
          {selectedThread ? (
            <>
              <header className="uap-chat-header">
                <span className="uap-avatar">
                  {(() => {
                    const otherId =
                      selectedThread.participant_a === user.id
                        ? selectedThread.participant_b
                        : selectedThread.participant_a;
                    const contact = characterById.get(otherId);
                    return contact?.avatar_url ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={contact.avatar_url} alt="" />
                    ) : (
                      `${contact?.display_name?.[0] ?? "?"}`.toUpperCase()
                    );
                  })()}
                </span>
                <div>
                  <strong>
                    {(() => {
                      const otherId =
                        selectedThread.participant_a === user.id
                          ? selectedThread.participant_b
                          : selectedThread.participant_a;
                      const contact = characterById.get(otherId);
                      return contact?.display_name ?? "Personagem";
                    })()}
                  </strong>
                  <small>
                    {(() => {
                      const otherId =
                        selectedThread.participant_a === user.id
                          ? selectedThread.participant_b
                          : selectedThread.participant_a;
                      return characterById.get(otherId)?.rp_number ??
                        "Conversa privada no CIVITAS";
                    })()}
                  </small>
                </div>
              </header>

              <div className="uap-messages" aria-live="polite">
                {selectedMessages.map((message) => (
                  <article
                    key={message.id}
                    className={`uap-message ${
                      message.sender_id === user.id ? "uap-message-mine" : ""
                    }`}
                  >
                    <p>{message.body}</p>
                    <time dateTime={message.simulated_at ?? undefined}>
                      {formatSimulatedTime(message.simulated_at)}
                    </time>
                  </article>
                ))}
                {selectedMessages.length === 0 && (
                  <div className="uap-first-message">
                    <strong>Conversa iniciada</strong>
                    <span>Envie uma mensagem para começar.</span>
                  </div>
                )}
              </div>

              <form action={sendMessage} className="uap-send-form">
                <input
                  type="hidden"
                  name="thread_id"
                  value={selectedThread.id}
                />
                <input
                  name="body"
                  required
                  maxLength={1000}
                  placeholder="Escreva uma mensagem"
                  aria-label="Mensagem"
                />
                <button type="submit" aria-label="Enviar mensagem">
                  ↑
                </button>
              </form>
            </>
          ) : (
            <div className="uap-empty">
              <div className="uap-empty-icon">U</div>
              <h2>Suas conversas, em um só lugar</h2>
              <p>
                Escolha uma conversa na lista ou inicie uma nova para falar
                com outro personagem.
              </p>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
