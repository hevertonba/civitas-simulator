import Link from "next/link";
import { connection } from "next/server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/utils/supabase/server";
import { explainSupabaseQueryError } from "@/lib/supabase-query-error";

export const instant = false;

const statusLabels: Record<string, string> = {
  organizing: "Organização provisória",
  collecting_support: "Coleta de apoiamentos",
  awaiting_review: "Aguardando análise",
  registered: "Registrado",
  denied: "Registro indeferido",
  suspended: "Suspenso",
};

function redirectWithMessage(key: "erro" | "enviado", message: string): never {
  redirect(`/partidos?${key}=${encodeURIComponent(message)}`);
}

export default async function PartiesPage({
  searchParams,
}: {
  searchParams: Promise<{ erro?: string; enviado?: string }>;
}) {
  await connection();
  const params = await searchParams;
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  const user = auth.user;

  const [
    { data: parties, error },
    { data: rules },
    { data: totals },
    { data: memberships },
    { data: commissionSeats },
    { data: tseAuthority },
    { data: electoralSeats },
  ] = await Promise.all([
    supabase
      .from("parties")
      .select(
        "id, name, acronym, ideology, description, founder_id, registration_status, is_active, civil_registration_number, civil_registration_source, statute_source, constitutional_compliance_attestation, created_at"
      )
      .order("created_at", { ascending: false }),
    supabase
      .from("party_registration_rules")
      .select(
        "minimum_organizers, minimum_support_signatures, minimum_supported_states, legal_basis, source_url, effective_from"
      )
      .eq("id", true)
      .maybeSingle(),
    supabase.from("party_support_totals").select("party_id, signature_count, supported_state_count"),
    user
      ? supabase
          .from("party_memberships")
          .select("party_id")
          .eq("profile_id", user.id)
          .is("left_at", null)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    user
      ? supabase
          .from("party_provisional_commission_members")
          .select("party_id")
          .eq("profile_id", user.id)
          .eq("commission_role", "chair")
          .eq("active", true)
      : Promise.resolve({ data: [] }),
    user
      ? supabase.rpc("has_current_mandate", {
          p_institution_code: "electoral_court",
          p_office_code: "electoral_judge",
        })
      : Promise.resolve({ data: false }),
    supabase
      .from("electoral_tribunal_seats")
      .select("seat_code, seat_category, seat_number, selection_method, constitutional_basis, profile_id")
      .order("seat_category")
      .order("seat_number"),
  ]);

  const tribunalProfileIds = [
    ...new Set((electoralSeats ?? []).map((seat) => seat.profile_id).filter(Boolean)),
  ];
  const { data: tribunalCharacters } = tribunalProfileIds.length
    ? await supabase
        .from("public_characters")
        .select("profile_id, given_name, surname")
        .in("profile_id", tribunalProfileIds)
    : { data: [] };
  const tribunalCharacterById = new Map(
    (tribunalCharacters ?? []).map((character) => [character.profile_id, character])
  );
  const currentPartyId = memberships?.party_id ?? null;
  const chairPartyIds = new Set((commissionSeats ?? []).map((seat) => seat.party_id));
  const supportByParty = new Map(
    (totals ?? []).map((item) => [item.party_id, item])
  );
  const hasTseAuthority = tseAuthority === true;
  const requirementsConfigured = Boolean(
    rules?.minimum_organizers &&
      rules.minimum_support_signatures &&
      rules.minimum_supported_states &&
      rules.legal_basis &&
      rules.source_url
  );

  async function createParty(formData: FormData) {
    "use server";
    const client = await createClient();
    const { data: currentAuth } = await client.auth.getUser();
    if (!currentAuth.user) redirect("/login");

    const { error: rpcError } = await client.rpc("create_party", {
      p_name: String(formData.get("name") ?? ""),
      p_acronym: String(formData.get("acronym") ?? ""),
      p_ideology: String(formData.get("ideology") ?? ""),
      p_description: String(formData.get("description") ?? ""),
    });
    if (rpcError) redirectWithMessage("erro", rpcError.message);

    revalidatePath("/partidos");
    redirectWithMessage("enviado", "Organização partidária criada.");
  }

  async function signSupport(formData: FormData) {
    "use server";
    const client = await createClient();
    const { data: currentAuth } = await client.auth.getUser();
    if (!currentAuth.user) redirect("/login");

    const { error: rpcError } = await client.rpc("sign_party_support", {
      p_party_id: String(formData.get("party_id") ?? ""),
    });
    if (rpcError) redirectWithMessage("erro", rpcError.message);

    revalidatePath("/partidos");
    redirectWithMessage("enviado", "Apoiamento registrado.");
  }

  async function addCommissionMember(formData: FormData) {
    "use server";
    const client = await createClient();
    const { data: currentAuth } = await client.auth.getUser();
    if (!currentAuth.user) redirect("/login");

    const { error: rpcError } = await client.rpc("add_party_commission_member", {
      p_party_id: String(formData.get("party_id") ?? ""),
      p_profile_id: String(formData.get("profile_id") ?? ""),
    });
    if (rpcError) redirectWithMessage("erro", rpcError.message);

    revalidatePath("/partidos");
    redirectWithMessage("enviado", "Integrante incluído na comissão provisória.");
  }

  async function joinParty(formData: FormData) {
    "use server";
    const client = await createClient();
    const { data: currentAuth } = await client.auth.getUser();
    if (!currentAuth.user) redirect("/login");

    const { error: rpcError } = await client.rpc("join_registered_party", {
      p_party_id: String(formData.get("party_id") ?? ""),
    });
    if (rpcError) redirectWithMessage("erro", rpcError.message);

    revalidatePath("/partidos");
    redirectWithMessage("enviado", "Filiação partidária registrada.");
  }

  async function leaveParty() {
    "use server";
    const client = await createClient();
    const { data: currentAuth } = await client.auth.getUser();
    if (!currentAuth.user) redirect("/login");

    const { error: rpcError } = await client.rpc("leave_party");
    if (rpcError) redirectWithMessage("erro", rpcError.message);

    revalidatePath("/partidos");
    redirectWithMessage("enviado", "Desfiliação registrada.");
  }

  async function reviewRegistration(formData: FormData) {
    "use server";
    const client = await createClient();
    const { data: currentAuth } = await client.auth.getUser();
    if (!currentAuth.user) redirect("/login");

    const { error: rpcError } = await client.rpc("review_party_registration", {
      p_party_id: String(formData.get("party_id") ?? ""),
      p_decision: String(formData.get("decision") ?? ""),
      p_reason: String(formData.get("reason") ?? ""),
      p_legal_basis: String(formData.get("legal_basis") ?? ""),
    });
    if (rpcError) redirectWithMessage("erro", rpcError.message);

    revalidatePath("/partidos");
    redirectWithMessage("enviado", "Decisão de registro publicada.");
  }

  async function submitRegistrationDocuments(formData: FormData) {
    "use server";
    const client = await createClient();
    const { data: currentAuth } = await client.auth.getUser();
    if (!currentAuth.user) redirect("/login");

    const { error: rpcError } = await client.rpc("submit_party_registration_documents", {
      p_party_id: String(formData.get("party_id") ?? ""),
      p_civil_registration_number: String(formData.get("civil_registration_number") ?? ""),
      p_civil_registration_source: String(formData.get("civil_registration_source") ?? ""),
      p_statute_source: String(formData.get("statute_source") ?? ""),
      p_compliance_attestation: String(formData.get("compliance_attestation") ?? ""),
    });
    if (rpcError) redirectWithMessage("erro", rpcError.message);

    revalidatePath("/partidos");
    redirectWithMessage("enviado", "Documentos e declaração protocolados.");
  }

  return (
    <div>
      <section className="mb-9 border-b border-white/10 pb-8">
        <p className="page-eyebrow">ORGANIZAÇÃO POLÍTICA · JUSTIÇA ELEITORAL</p>
        <h1 className="page-title">Partidos.</h1>
        <p className="page-description">
          Organize uma comissão provisória, reúna apoiamentos e acompanhe o
          registro partidário. Filiações e decisões ficam vinculadas ao mesmo
          cadastro eleitoral.
        </p>
      </section>

      {params.erro && (
        <div className="form-feedback form-feedback-error" role="alert">
          {params.erro}
        </div>
      )}
      {params.enviado && (
        <div className="form-feedback form-feedback-success" role="status">
          {params.enviado}
        </div>
      )}

      <section className="tse-composition-panel">
        <div className="tse-composition-heading">
          <div>
            <p className="page-eyebrow">JUSTIÇA ELEITORAL · CONSTITUIÇÃO, ART. 119</p>
            <h2>Tribunal Superior Eleitoral</h2>
            <p>
              Três ministros do STF, dois do STJ e dois juristas nomeados pelo
              Presidente dentre seis indicados pelo STF.
            </p>
          </div>
          <a
            href="https://www2.camara.leg.br/legin/fed/consti/1988/constituicao-1988-5-outubro-1988-322142-publicacaooriginal-1-pl.html"
            target="_blank"
            rel="noreferrer"
          >
            Constituição original ↗
          </a>
        </div>
        <div className="tse-seat-grid">
          {(electoralSeats ?? []).map((seat) => {
            const member = seat.profile_id
              ? tribunalCharacterById.get(seat.profile_id)
              : null;
            const categoryLabel = seat.seat_category === "supreme_court"
              ? "Indicado pelo STF"
              : seat.seat_category === "superior_court"
                ? "Indicado pelo STJ"
                : "Jurista";
            return (
              <div key={seat.seat_code} className="tse-seat">
                <span>{categoryLabel} · {seat.seat_number}</span>
                <strong>
                  {member ? `${member.given_name} ${member.surname}` : "Assento ainda não preenchido"}
                </strong>
                <small>
                  {seat.selection_method === "secret_court_election"
                    ? "Eleição secreta no tribunal de origem"
                    : "Nomeação presidencial a partir de lista do STF"}
                </small>
              </div>
            );
          })}
        </div>
      </section>

      <section className="party-rules-panel">
        <div>
          <p className="page-eyebrow">REQUISITOS LEGAIS DO PERÍODO SIMULADO</p>
          <h2>
            {requirementsConfigured
              ? "Parâmetros de registro configurados"
              : "Validação histórica pendente"}
          </h2>
          <p>
            {requirementsConfigured
              ? `A regra cadastrada exige ${rules?.minimum_organizers} organizadores, ${rules?.minimum_support_signatures} apoiamentos e presença em ${rules?.minimum_supported_states} unidades da Federação.`
              : "O CIVITAS não presume números de apoiamentos ou distribuição geográfica. O deferimento permanecerá bloqueado até que a regra vigente em 1990 seja cadastrada com fonte legal verificável."}
          </p>
        </div>
        {rules?.source_url && (
          <a href={rules.source_url} target="_blank" rel="noreferrer">
            Consultar fonte legal ↗
          </a>
        )}
      </section>

      {user ? (
        <section className="party-create-panel">
          <div>
            <p className="page-eyebrow">NOVA ORGANIZAÇÃO</p>
            <h2>Iniciar partido</h2>
            <p>
              A organização começa provisoriamente, sob responsabilidade da
              pessoa fundadora. Isso não equivale ao registro definitivo.
            </p>
          </div>
          <form action={createParty} className="party-form">
            <label className="form-field">
              <span>Nome do partido</span>
              <input name="name" required minLength={3} maxLength={100} />
            </label>
            <label className="form-field">
              <span>Sigla</span>
              <input name="acronym" required minLength={2} maxLength={12} />
            </label>
            <label className="form-field">
              <span>Ideologia / orientação</span>
              <input name="ideology" required minLength={2} maxLength={80} />
            </label>
            <label className="form-field">
              <span>Descrição e programa inicial</span>
              <textarea
                name="description"
                required
                minLength={10}
                maxLength={1000}
                rows={4}
              />
            </label>
            <button className="primary-button" type="submit">
              Criar organização provisória
            </button>
          </form>
        </section>
      ) : (
        <section className="party-create-panel party-login-panel">
          <p>Entre para organizar, apoiar ou se filiar a um partido.</p>
          <Link className="primary-button" href="/login">Entrar na conta</Link>
        </section>
      )}

      {error ? (
        <section className="power-empty">
          {explainSupabaseQueryError("parties", error)}
        </section>
      ) : (parties ?? []).length ? (
        <section className="party-list">
          {(parties ?? []).map((party) => {
            const support = supportByParty.get(party.id);
            return (
              <article key={party.id} className="party-card">
                <header className="party-card-header">
                  <div>
                    <p className="page-eyebrow">{party.ideology ?? "ORGANIZAÇÃO POLÍTICA"}</p>
                    <h2>{party.name}</h2>
                    <span className="party-acronym">{party.acronym}</span>
                  </div>
                  <span className={`party-status party-status-${party.registration_status}`}>
                    {statusLabels[party.registration_status] ?? party.registration_status}
                  </span>
                </header>
                <p className="party-description">{party.description}</p>
                <div className="party-metrics">
                  <span>{support?.signature_count ?? 0} apoiamento(s)</span>
                  <span>{support?.supported_state_count ?? 0} UF(s) representada(s)</span>
                </div>

                {party.civil_registration_number && (
                  <div className="party-document-links">
                    <span>Registro civil: {party.civil_registration_number}</span>
                    <a href={party.civil_registration_source} target="_blank" rel="noreferrer">
                      Consultar registro ↗
                    </a>
                    <a href={party.statute_source} target="_blank" rel="noreferrer">
                      Estatuto ↗
                    </a>
                  </div>
                )}

                {user && chairPartyIds.has(party.id) && ["organizing", "collecting_support", "awaiting_review"].includes(party.registration_status) && (
                  <form action={submitRegistrationDocuments} className="party-review-form">
                    <input type="hidden" name="party_id" value={party.id} />
                    <p className="page-eyebrow">PERSONALIDADE CIVIL · ART. 17, § 2º</p>
                    <label className="form-field">
                      <span>Número do registro civil da organização</span>
                      <input
                        name="civil_registration_number"
                        required
                        minLength={2}
                        maxLength={120}
                        defaultValue={party.civil_registration_number ?? ""}
                      />
                    </label>
                    <label className="form-field">
                      <span>Fonte do registro civil (URL HTTPS)</span>
                      <input
                        name="civil_registration_source"
                        type="url"
                        required
                        defaultValue={party.civil_registration_source ?? ""}
                      />
                    </label>
                    <label className="form-field">
                      <span>Estatuto partidário (URL HTTPS)</span>
                      <input
                        name="statute_source"
                        type="url"
                        required
                        defaultValue={party.statute_source ?? ""}
                      />
                    </label>
                    <label className="form-field">
                      <span>Declaração de conformidade constitucional (50–2.000 caracteres)</span>
                      <textarea
                        name="compliance_attestation"
                        required
                        minLength={50}
                        maxLength={2000}
                        rows={3}
                        defaultValue={party.constitutional_compliance_attestation ?? ""}
                      />
                    </label>
                    <button className="secondary-button" type="submit">
                      Protocolar documentos
                    </button>
                  </form>
                )}

                {user && chairPartyIds.has(party.id) && (
                  <form action={addCommissionMember} className="party-inline-form">
                    <input type="hidden" name="party_id" value={party.id} />
                    <label className="form-field">
                      <span>Adicionar à comissão provisória (UUID do perfil)</span>
                      <input name="profile_id" required placeholder="UUID do perfil" />
                    </label>
                    <button className="secondary-button" type="submit">Incluir integrante</button>
                  </form>
                )}

                {user && ["organizing", "collecting_support"].includes(party.registration_status) && (
                  <div className="party-actions">
                    <form action={signSupport}>
                      <input type="hidden" name="party_id" value={party.id} />
                      <button className="secondary-button" type="submit">Assinar apoiamento</button>
                    </form>
                  </div>
                )}

                {user && party.registration_status === "registered" && !currentPartyId && (
                  <form action={joinParty} className="party-actions">
                    <input type="hidden" name="party_id" value={party.id} />
                    <button className="secondary-button" type="submit">Filiar-se</button>
                  </form>
                )}

                {user && currentPartyId === party.id && (
                  <form action={leaveParty} className="party-actions">
                    <span className="party-personal-status">Você está filiado a este partido.</span>
                    <button className="secondary-button" type="submit">Registrar desfiliação</button>
                  </form>
                )}

                {user && hasTseAuthority && ["organizing", "collecting_support", "awaiting_review"].includes(party.registration_status) && (
                  <form action={reviewRegistration} className="party-review-form">
                    <input type="hidden" name="party_id" value={party.id} />
                    <label className="form-field">
                      <span>Decisão da Justiça Eleitoral</span>
                      <select name="decision" defaultValue="approved">
                        <option value="approved">Deferir</option>
                        <option value="denied">Indeferir</option>
                      </select>
                    </label>
                    <label className="form-field">
                      <span>Fundamentação (10–2.000 caracteres)</span>
                      <textarea name="reason" required minLength={10} maxLength={2000} rows={2} />
                    </label>
                    <label className="form-field">
                      <span>Base legal (8–1.000 caracteres)</span>
                      <textarea name="legal_basis" required minLength={8} maxLength={1000} rows={2} />
                    </label>
                    <button className="primary-button" type="submit">Registrar decisão</button>
                  </form>
                )}
              </article>
            );
          })}
        </section>
      ) : (
        <section className="election-empty">
          <span>PL</span>
          <h2>Nenhuma organização partidária</h2>
          <p>Quando criados, os partidos e suas etapas de registro aparecerão aqui.</p>
        </section>
      )}
    </div>
  );
}
