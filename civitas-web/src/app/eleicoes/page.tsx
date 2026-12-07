import Link from "next/link";
import { connection } from "next/server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/utils/supabase/server";
import { explainSupabaseQueryError } from "@/lib/supabase-query-error";

export const instant = false;

const electionStatusLabels: Record<string, string> = {
  scheduled: "Agendada",
  registration: "Registro de candidaturas",
  campaign: "Campanha",
  voting: "Votação aberta",
  counting: "Apuração",
  completed: "Concluída",
  cancelled: "Cancelada",
};

const candidateStatusLabels: Record<string, string> = {
  pending: "Aguardando análise do TSE",
  approved: "Candidatura deferida",
  denied: "Candidatura indeferida",
};

function redirectWithError(message: string): never {
  redirect(`/eleicoes?erro=${encodeURIComponent(message)}`);
}

export default async function ElectionsPage({
  searchParams,
}: {
  searchParams: Promise<{ erro?: string; enviado?: string }>;
}) {
  await connection();
  const params = await searchParams;
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  const user = auth.user;

  const { data: elections, error } = await supabase
    .from("elections")
    .select("id, office_id, title, status, seats_available, rules, current_round, created_at")
    .order("created_at", { ascending: false });

  const electionIds = (elections ?? []).map((election) => election.id);
  const officeIds = [...new Set((elections ?? []).map((item) => item.office_id))];
  const [{ data: offices }, { data: candidates }] = await Promise.all([
    officeIds.length
      ? supabase
          .from("offices")
          .select("id, title, institution_id")
          .in("id", officeIds)
      : Promise.resolve({ data: [] }),
    electionIds.length
      ? supabase
          .from("election_candidates")
          .select("id, election_id, profile_id, party_id, platform, votes_count, is_eligible, review_status")
          .in("election_id", electionIds)
          .order("registered_at")
      : Promise.resolve({ data: [] }),
  ]);
  const candidatePartyIds = [
    ...new Set((candidates ?? []).map((candidate) => candidate.party_id).filter(Boolean)),
  ];
  const { data: parties } = candidatePartyIds.length
    ? await supabase
        .from("parties")
        .select("id, acronym, name")
        .in("id", candidatePartyIds)
    : { data: [] };
  const institutionIds = [
    ...new Set((offices ?? []).map((office) => office.institution_id)),
  ];
  const { data: institutions } = institutionIds.length
    ? await supabase
        .from("institutions")
        .select("id, name")
        .in("id", institutionIds)
    : { data: [] };
  const candidateProfileIds = [
    ...new Set((candidates ?? []).map((candidate) => candidate.profile_id)),
  ];
  const { data: characters } = candidateProfileIds.length
    ? await supabase
        .from("public_characters")
        .select("profile_id, given_name, surname, portrait_url")
        .in("profile_id", candidateProfileIds)
    : { data: [] };
  const { data: ballots } =
    user && electionIds.length
      ? await supabase
          .from("election_ballots")
          .select("election_id, round_number")
          .eq("voter_profile_id", user.id)
          .in("election_id", electionIds)
      : { data: [] };
  const { data: membership } = user
    ? await supabase
        .from("party_memberships")
        .select("party_id")
        .eq("profile_id", user.id)
        .is("left_at", null)
        .maybeSingle()
    : { data: null };
  const { data: tseAuthority } = user
    ? await supabase.rpc("has_current_mandate", {
        p_institution_code: "electoral_court",
        p_office_code: "electoral_judge",
      })
    : { data: false };

  const officeById = new Map((offices ?? []).map((office) => [office.id, office]));
  const partyById = new Map((parties ?? []).map((party) => [party.id, party]));
  const institutionById = new Map(
    (institutions ?? []).map((institution) => [institution.id, institution])
  );
  const characterById = new Map(
    (characters ?? []).map((character) => [character.profile_id, character])
  );
  const votedKeys = new Set(
    (ballots ?? []).map((ballot) => `${ballot.election_id}:${ballot.round_number}`)
  );
  const hasTseAuthority = tseAuthority === true;

  async function registerCandidate(formData: FormData) {
    "use server";
    const client = await createClient();
    const { data: currentAuth } = await client.auth.getUser();
    if (!currentAuth.user) redirect("/login");

    const electionId = String(formData.get("election_id") ?? "");
    const platform = String(formData.get("platform") ?? "").trim();
    if (!electionId || !platform || platform.length > 2000) {
      redirect("/eleicoes?erro=Informe+uma+plataforma+com+at%C3%A9+2.000+caracteres");
    }

    const { error: rpcError } = await client.rpc("register_election_candidate", {
      p_election_id: electionId,
      p_platform: platform,
    });
    if (rpcError) redirectWithError(rpcError.message);

    revalidatePath("/eleicoes");
    redirect("/eleicoes?enviado=candidatura");
  }

  async function castBallot(formData: FormData) {
    "use server";
    const client = await createClient();
    const { data: currentAuth } = await client.auth.getUser();
    if (!currentAuth.user) redirect("/login");

    const electionId = String(formData.get("election_id") ?? "");
    const candidateId = String(formData.get("candidate_id") ?? "");
    if (!electionId || !candidateId) {
      redirect("/eleicoes?erro=Selecione+uma+candidatura");
    }

    const { error: rpcError } = await client.rpc("cast_election_ballot", {
      p_election_id: electionId,
      p_candidate_id: candidateId,
    });
    if (rpcError) redirectWithError(rpcError.message);

    revalidatePath("/eleicoes");
    redirect("/eleicoes?enviado=voto");
  }

  async function reviewCandidate(formData: FormData) {
    "use server";
    const client = await createClient();
    const { data: currentAuth } = await client.auth.getUser();
    if (!currentAuth.user) redirect("/login");

    const { error: rpcError } = await client.rpc("review_election_candidate", {
      p_candidate_id: String(formData.get("candidate_id") ?? ""),
      p_decision: String(formData.get("decision") ?? ""),
      p_reason: String(formData.get("reason") ?? ""),
      p_legal_basis: String(formData.get("legal_basis") ?? ""),
    });
    if (rpcError) redirectWithError(rpcError.message);

    revalidatePath("/eleicoes");
    redirect("/eleicoes?enviado=analise");
  }

  return (
    <div>
      <section className="mb-9 border-b border-white/10 pb-8">
        <p className="page-eyebrow">PROCESSO DEMOCRÁTICO · CIVITAS</p>
        <h1 className="page-title">Eleições.</h1>
        <p className="page-description">
          Acompanhe pleitos, registre candidaturas e vote quando a urna estiver aberta.
          Os resultados dependem do estado cadastrado na simulação.
        </p>
      </section>

      {params.erro && (
        <div className="form-feedback form-feedback-error" role="alert">
          {params.erro}
        </div>
      )}
      {params.enviado && (
        <div className="form-feedback form-feedback-success" role="status">
          {params.enviado === "voto"
          ? "Voto registrado. Cada eleitor pode votar uma vez por turno eleitoral."
          : params.enviado === "analise"
            ? "Decisão eleitoral registrada e auditada."
            : "Candidatura protocolada e encaminhada para análise do TSE."}
        </div>
      )}

      {error ? (
        <section className="power-empty">
          {explainSupabaseQueryError("elections", error)}
        </section>
      ) : (elections ?? []).length ? (
        <section className="election-list">
          {elections?.map((election) => {
            const office = officeById.get(election.office_id);
            const institution = office
              ? institutionById.get(office.institution_id)
              : null;
            const electionCandidates = (candidates ?? []).filter(
              (candidate) => candidate.election_id === election.id
            );
            const myCandidate = electionCandidates.find(
              (candidate) => candidate.profile_id === user?.id
            );
            const hasVoted = votedKeys.has(`${election.id}:${election.current_round}`);

            return (
              <article key={election.id} className="election-card">
                <header className="election-card-header">
                  <div>
                    <p className="page-eyebrow">
                      {institution?.name ?? "REPÚBLICA"} ·{" "}
                      {office?.title ?? "CARGO ELETIVO"}
                    </p>
                    <h2>{election.title}</h2>
                  </div>
                  <span className={`election-status election-status-${election.status}`}>
                    {electionStatusLabels[election.status] ?? election.status}
                  </span>
                </header>

                <div className="election-card-meta">
                  <span>{election.seats_available} vaga(s)</span>
                  <span>{electionCandidates.length} candidatura(s)</span>
                  <span>{election.current_round === 2 ? "2º turno" : "1º turno"}</span>
                </div>

                {electionCandidates.length > 0 && (
                  <div className="election-candidates">
                    {electionCandidates.map((candidate) => {
                      const character = characterById.get(candidate.profile_id);
                      const name = character
                        ? `${character.given_name} ${character.surname}`
                        : "Personagem";
                      const party = candidate.party_id
                        ? partyById.get(candidate.party_id)
                        : null;
                      return (
                        <article key={candidate.id} className="election-candidate">
                          <div>
                            <strong>{name}</strong>
                            <span className="candidate-party">
                              {party?.acronym ?? "Sem partido"}
                            </span>
                            <span className={`candidate-review-status candidate-review-${candidate.review_status}`}>
                              {candidateStatusLabels[candidate.review_status] ?? candidate.review_status}
                            </span>
                            {candidate.platform && <p>{candidate.platform}</p>}
                          </div>
                          {election.status === "completed" && (
                            <span>{candidate.votes_count.toLocaleString("pt-BR")} votos</span>
                          )}
                        </article>
                      );
                    })}
                  </div>
                )}

                {user && election.status === "registration" && !myCandidate && (
                  membership?.party_id ? (
                    <form action={registerCandidate} className="election-action">
                      <input type="hidden" name="election_id" value={election.id} />
                      <label className="form-field">
                        <span>Plataforma da candidatura</span>
                        <textarea
                          name="platform"
                          required
                          maxLength={2000}
                          rows={3}
                          placeholder="Apresente suas propostas aos eleitores."
                        />
                      </label>
                      <p className="election-personal-status">
                        O protocolo será encaminhado para análise de elegibilidade pelo TSE.
                      </p>
                      <button className="primary-button" type="submit">
                        Protocolar candidatura
                      </button>
                    </form>
                  ) : (
                    <p className="election-personal-status">
                      Candidaturas exigem filiação ativa a partido registrado.{" "}
                      <Link href="/partidos">Ver partidos →</Link>
                    </p>
                  )
                )}

                {user && myCandidate && (
                  <p className="election-personal-status">
                    Sua candidatura está {candidateStatusLabels[myCandidate.review_status]?.toLowerCase() ?? "em análise"}.
                  </p>
                )}

                {user && hasTseAuthority && election.status === "registration" && (
                  <div className="election-review-list">
                    {electionCandidates
                      .filter((candidate) => candidate.review_status === "pending")
                      .map((candidate) => (
                        <form
                          key={candidate.id}
                          action={reviewCandidate}
                          className="election-review-form"
                        >
                          <input type="hidden" name="candidate_id" value={candidate.id} />
                          <p className="page-eyebrow">ANÁLISE DA JUSTIÇA ELEITORAL</p>
                          <label className="form-field">
                            <span>Decisão</span>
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
                          <button className="secondary-button" type="submit">
                            Registrar decisão
                          </button>
                        </form>
                      ))}
                  </div>
                )}

                {user && election.status === "voting" && !hasVoted && (
                  <form action={castBallot} className="election-action">
                    <input type="hidden" name="election_id" value={election.id} />
                    <label className="form-field">
                      <span>Escolha uma candidatura</span>
                      <select name="candidate_id" required defaultValue="">
                        <option value="" disabled>Selecione</option>
                        {electionCandidates
                          .filter((candidate) => candidate.is_eligible && candidate.review_status === "approved")
                          .map((candidate) => {
                            const character = characterById.get(candidate.profile_id);
                            return (
                              <option key={candidate.id} value={candidate.id}>
                                {character
                                  ? `${character.given_name} ${character.surname}`
                                  : "Personagem"}
                              </option>
                            );
                          })}
                      </select>
                    </label>
                    <button
                      className="primary-button"
                      type="submit"
                      disabled={!electionCandidates.some((candidate) => candidate.is_eligible && candidate.review_status === "approved")}
                    >
                      Confirmar voto
                    </button>
                  </form>
                )}

                {hasVoted && (
                  <p className="election-personal-status">
                    Seu voto neste pleito foi registrado.
                  </p>
                )}

                {!user && (
                  <Link className="power-text-link" href="/login">
                    Entre para participar →
                  </Link>
                )}
              </article>
            );
          })}
        </section>
      ) : (
        <section className="election-empty">
          <span>VOTO</span>
          <h2>Nenhum pleito cadastrado</h2>
          <p>
            Esta área mostrará eleições quando forem abertas no estado da
            simulação. Nenhum resultado ou calendário foi presumido.
          </p>
        </section>
      )}
    </div>
  );
}
