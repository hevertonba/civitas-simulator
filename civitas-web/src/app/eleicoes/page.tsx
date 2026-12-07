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
    .select("id, office_id, title, status, seats_available, rules, created_at")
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
          .select("id, election_id, profile_id, party_id, platform, votes_count, is_eligible")
          .in("election_id", electionIds)
          .order("registered_at")
      : Promise.resolve({ data: [] }),
  ]);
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
          .select("election_id")
          .eq("voter_profile_id", user.id)
          .in("election_id", electionIds)
      : { data: [] };

  const officeById = new Map((offices ?? []).map((office) => [office.id, office]));
  const institutionById = new Map(
    (institutions ?? []).map((institution) => [institution.id, institution])
  );
  const characterById = new Map(
    (characters ?? []).map((character) => [character.profile_id, character])
  );
  const votedIds = new Set((ballots ?? []).map((ballot) => ballot.election_id));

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

    const { data: character } = await client
      .from("characters")
      .select("profile_id")
      .eq("profile_id", currentAuth.user.id)
      .maybeSingle();
    if (!character) {
      redirect("/personagem?error=Crie+seu+personagem+antes+de+se+candidatar");
    }

    const { data: election } = await client
      .from("elections")
      .select("id, status")
      .eq("id", electionId)
      .maybeSingle();
    if (!election || election.status !== "registration") {
      redirect("/eleicoes?erro=O+registro+de+candidaturas+n%C3%A3o+est%C3%A1+aberto");
    }

    const { error: insertError } = await client.from("election_candidates").insert({
      election_id: electionId,
      profile_id: currentAuth.user.id,
      platform,
    });
    if (insertError) {
      redirect("/eleicoes?erro=N%C3%A3o+foi+poss%C3%ADvel+registrar+a+candidatura");
    }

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

    const { data: election } = await client
      .from("elections")
      .select("id, status")
      .eq("id", electionId)
      .maybeSingle();
    if (!election || election.status !== "voting") {
      redirect("/eleicoes?erro=A+vota%C3%A7%C3%A3o+n%C3%A3o+est%C3%A1+aberta");
    }

    const { error: ballotError } = await client.from("election_ballots").insert({
      election_id: electionId,
      candidate_id: candidateId,
      voter_profile_id: currentAuth.user.id,
    });
    if (ballotError) {
      redirect("/eleicoes?erro=Seu+voto+n%C3%A3o+foi+registrado.+Verifique+se+j%C3%A1+votou");
    }

    revalidatePath("/eleicoes");
    redirect("/eleicoes?enviado=voto");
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
            ? "Voto registrado. Cada personagem pode votar uma vez por pleito."
            : "Candidatura registrada para este pleito."}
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
            const hasVoted = votedIds.has(election.id);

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
                </div>

                {electionCandidates.length > 0 && (
                  <div className="election-candidates">
                    {electionCandidates.map((candidate) => {
                      const character = characterById.get(candidate.profile_id);
                      const name = character
                        ? `${character.given_name} ${character.surname}`
                        : "Personagem";
                      return (
                        <article key={candidate.id} className="election-candidate">
                          <div>
                            <strong>{name}</strong>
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
                    <button className="primary-button" type="submit">
                      Registrar candidatura
                    </button>
                  </form>
                )}

                {user && myCandidate && (
                  <p className="election-personal-status">
                    Sua candidatura está registrada neste pleito.
                  </p>
                )}

                {user && election.status === "voting" && !hasVoted && (
                  <form action={castBallot} className="election-action">
                    <input type="hidden" name="election_id" value={election.id} />
                    <label className="form-field">
                      <span>Escolha uma candidatura</span>
                      <select name="candidate_id" required defaultValue="">
                        <option value="" disabled>Selecione</option>
                        {electionCandidates
                          .filter((candidate) => candidate.is_eligible)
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
                      disabled={!electionCandidates.some((candidate) => candidate.is_eligible)}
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
