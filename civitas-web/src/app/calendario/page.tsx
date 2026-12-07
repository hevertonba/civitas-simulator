import Link from "next/link";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/utils/supabase/server";
import SimulationClockCountdown from "@/components/simulation-clock-countdown";

export const instant = false;

type ClockState = {
  is_running: boolean;
  turn_number: number;
  simulated_year: number;
  simulated_month: number;
  opens_at: string | null;
  closes_at: string | null;
  remaining_seconds: number | null;
  simulated_at: string;
};

type ElectionCalendarEntry = {
  id: string;
  title: string;
  status: string;
  seats_available: number;
  office_title: string;
  registration_turn: number | null;
  registration_year: number | null;
  registration_month: number | null;
  voting_turn: number | null;
  voting_year: number | null;
  voting_month: number | null;
  result_turn: number | null;
  result_year: number | null;
  result_month: number | null;
};

function formatRpgMonth(year: number | null, month: number | null) {
  if (!year || !month) return "Turno não configurado";
  return new Intl.DateTimeFormat("pt-BR", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, month - 1, 15)));
}

const electionStatusLabels: Record<string, string> = {
  scheduled: "Agendada",
  registration: "Registro de candidaturas",
  campaign: "Campanha",
  voting: "Votação",
  counting: "Apuração",
  completed: "Concluída",
  cancelled: "Cancelada",
};

export default async function CalendarPage({
  searchParams,
}: {
  searchParams: Promise<{ erro?: string; salvo?: string }>;
}) {
  await connection();
  const params = await searchParams;
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  const user = auth.user;

  const { error: syncError } = await supabase.rpc("sync_simulation_clock");
  const [
    { data: clockData, error: clockError },
    { data: elections, error: electionsError },
    { data: adminResult },
  ] = await Promise.all([
    supabase
      .from("simulation_clock_public")
      .select(
        "is_running, turn_number, simulated_year, simulated_month, opens_at, closes_at, remaining_seconds, simulated_at"
      )
      .maybeSingle(),
    supabase
      .from("public_election_calendar")
      .select("*")
      .order("registration_year")
      .order("registration_month"),
    user
      ? supabase.rpc("is_simulation_clock_admin")
      : Promise.resolve({ data: false }),
  ]);
  const clock = clockData as ClockState | null;
  const electionsList = (elections ?? []) as ElectionCalendarEntry[];
  const isClockAdmin = Boolean(adminResult);

  const { data: offices } = isClockAdmin
    ? await supabase
        .from("offices")
        .select("id, title")
        .eq("is_active", true)
        .eq("is_elected", true)
        .order("title")
    : { data: [] };

  async function manageClock(formData: FormData) {
    "use server";
    const client = await createClient();
    const { data: currentAuth } = await client.auth.getUser();
    if (!currentAuth.user) redirect("/login");

    const operation = String(formData.get("operation") ?? "");
    const rpcByOperation: Record<string, string> = {
      start: "start_simulation_clock",
      reset: "reset_simulation_turn_deadline",
      advance: "advance_simulation_turn",
      rewind: "rewind_simulation_turn",
    };
    const rpc = rpcByOperation[operation];
    if (!rpc) redirect("/calendario?erro=Operacao+de+calendario+invalida");

    const { error } = await client.rpc(rpc);
    if (error) {
      redirect(
        `/calendario?erro=${encodeURIComponent(
          "A operação não foi concluída. Confirme sua permissão de calendário e o estado do turno."
        )}`
      );
    }

    revalidatePath("/");
    revalidatePath("/calendario");
    revalidatePath("/governo");
    revalidatePath("/social");
    revalidatePath("/uapapp");
    redirect("/calendario?salvo=turno");
  }

  async function scheduleElection(formData: FormData) {
    "use server";
    const client = await createClient();
    const { data: currentAuth } = await client.auth.getUser();
    if (!currentAuth.user) redirect("/login");

    const title = String(formData.get("title") ?? "").trim();
    const officeId = String(formData.get("office_id") ?? "");
    const registrationTurn = Number(formData.get("registration_turn"));
    const votingTurn = Number(formData.get("voting_turn"));
    const resultTurn = Number(formData.get("result_turn"));
    const seats = Number(formData.get("seats_available"));

    if (
      title.length < 3 ||
      title.length > 120 ||
      !officeId ||
      !Number.isInteger(registrationTurn) ||
      !Number.isInteger(votingTurn) ||
      !Number.isInteger(resultTurn) ||
      !Number.isInteger(seats)
    ) {
      redirect("/calendario?erro=Confira+os+dados+do+pleito");
    }

    const { error } = await client.rpc("schedule_simulation_election", {
      p_title: title,
      p_office_id: officeId,
      p_registration_turn: registrationTurn,
      p_voting_turn: votingTurn,
      p_result_turn: resultTurn,
      p_seats_available: seats,
    });

    if (error) {
      redirect(
        `/calendario?erro=${encodeURIComponent(
          "Não foi possível agendar o pleito. Verifique o cargo, a permissão e a ordem dos turnos."
        )}`
      );
    }

    revalidatePath("/calendario");
    revalidatePath("/eleicoes");
    redirect("/calendario?salvo=eleicao");
  }

  return (
    <div className="calendar-page">
      <header className="calendar-hero">
        <div>
          <p className="page-eyebrow">TEMPO E DEMOCRACIA · CIVITAS</p>
          <h1 className="page-title">Calendário da República</h1>
          <p className="page-description">
            Um dia fora do jogo equivale a um turno de quatro meses no RPG.
            Três turnos completam um ano simulado.
          </p>
        </div>
        <Link className="calendar-secondary-link" href="/eleicoes">
          Acompanhar eleições <span>→</span>
        </Link>
      </header>

      {params.erro && (
        <div className="form-feedback form-feedback-error" role="alert">
          {params.erro}
        </div>
      )}
      {params.salvo && (
        <div className="form-feedback form-feedback-success" role="status">
          {params.salvo === "eleicao"
            ? "Pleito registrado no calendário."
            : "Relógio e turno atualizados."}
        </div>
      )}

      {syncError || clockError ? (
        <section className="calendar-warning" role="alert">
          <h2>Relógio RPG indisponível</h2>
          <p>
            Aplique a migração{" "}
            <code>20261207200000_simulation_clock_and_uap_profiles.sql</code>.
            Ela exige que a extensão pg_cron esteja habilitada no Supabase.
          </p>
        </section>
      ) : clock ? (
        <>
          <section className="calendar-current">
            <div className="calendar-date-card">
              <span>DATA SIMULADA</span>
              <strong>{formatRpgMonth(clock.simulated_year, clock.simulated_month)}</strong>
              <small>15 · turno {String(clock.turn_number).padStart(2, "0")}</small>
            </div>
            <div className="calendar-turn-card">
              <div>
                <span>ESTADO DO RELÓGIO</span>
                <strong>{clock.is_running ? "Em andamento" : "Aguardando ativação"}</strong>
              </div>
              <div>
                <span>TEMPO ATÉ O PRÓXIMO TURNO</span>
                <strong className="calendar-countdown">
                  <SimulationClockCountdown
                    closesAt={clock.closes_at}
                    initialSeconds={clock.remaining_seconds}
                    isRunning={clock.is_running}
                  />
                </strong>
              </div>
            </div>
            <div className="calendar-rules-card">
              <span>RITMO DA TEMPORADA</span>
              <strong>4 meses RPG</strong>
              <small>por turno de 24 horas</small>
              <small>3 turnos · 1 ano RPG</small>
            </div>
          </section>

          <section className="calendar-section">
            <div className="calendar-section-heading">
              <div>
                <p className="page-eyebrow">GESTÃO DO TEMPO</p>
                <h2>Controle de turnos</h2>
              </div>
              <p>As ações administrativas não apagam registros nem conteúdo.</p>
            </div>

            {isClockAdmin ? (
              <div className="calendar-admin-panel">
                {!clock.is_running && (
                  <form action={manageClock}>
                    <input type="hidden" name="operation" value="start" />
                    <button className="calendar-action-primary" type="submit">
                      Iniciar calendário · 24 horas por turno
                    </button>
                  </form>
                )}
                <form action={manageClock}>
                  <input type="hidden" name="operation" value="advance" />
                  <button className="calendar-action" type="submit">
                    Avançar turno
                  </button>
                </form>
                <form action={manageClock}>
                  <input type="hidden" name="operation" value="rewind" />
                  <button
                    className="calendar-action"
                    type="submit"
                    disabled={clock.turn_number <= 1}
                  >
                    Voltar um turno
                  </button>
                </form>
                <form action={manageClock}>
                  <input type="hidden" name="operation" value="reset" />
                  <button className="calendar-action" type="submit">
                    Reiniciar prazo de 24 horas
                  </button>
                </form>
              </div>
            ) : (
              <p className="calendar-admin-note">
                Os controles são restritos a membros de{" "}
                <code>simulation_clock_admins</code> e administradores gerais.
                Nenhuma conta é promovida automaticamente.
              </p>
            )}
          </section>

          <section className="calendar-section">
            <div className="calendar-section-heading">
              <div>
                <p className="page-eyebrow">PLEITOS CADASTRADOS</p>
                <h2>Agenda eleitoral</h2>
              </div>
              <Link href="/eleicoes" className="calendar-secondary-link">
                Abrir eleições <span>→</span>
              </Link>
            </div>

            {electionsError ? (
              <div className="calendar-warning" role="alert">
                Não foi possível consultar os pleitos no Supabase.
              </div>
            ) : electionsList.length ? (
              <div className="calendar-election-list">
                {electionsList.map((election) => (
                  <article className="calendar-election-card" key={election.id}>
                    <div className="calendar-election-title">
                      <span>
                        {electionStatusLabels[election.status] ?? election.status}
                      </span>
                      <h3>{election.title}</h3>
                      <p>{election.office_title}</p>
                    </div>
                    <div className="calendar-election-step">
                      <span>Registro</span>
                      <strong>
                        T{election.registration_turn ?? "—"} ·{" "}
                        {formatRpgMonth(
                          election.registration_year,
                          election.registration_month
                        )}
                      </strong>
                    </div>
                    <div className="calendar-election-step">
                      <span>Votação</span>
                      <strong>
                        T{election.voting_turn ?? "—"} ·{" "}
                        {formatRpgMonth(election.voting_year, election.voting_month)}
                      </strong>
                    </div>
                    <div className="calendar-election-step">
                      <span>Resultado</span>
                      <strong>
                        T{election.result_turn ?? "—"} ·{" "}
                        {formatRpgMonth(election.result_year, election.result_month)}
                      </strong>
                    </div>
                  </article>
                ))}
              </div>
            ) : (
              <div className="calendar-empty">
                <h3>Nenhum pleito agendado</h3>
                <p>
                  A agenda começa quando a administração registrar os cargos e
                  turnos. Nenhum ciclo eleitoral foi presumido.
                </p>
              </div>
            )}
          </section>

          {isClockAdmin && (
            <section className="calendar-election-admin">
              <div>
                <p className="page-eyebrow">CONFIGURAÇÃO ADMINISTRATIVA</p>
                <h2>Adicionar pleito ao calendário</h2>
                <p>
                  Os turnos escolhidos geram datas conforme o ritmo da simulação;
                  o cargo e as etapas ficam registrados no banco.
                </p>
              </div>
              <form action={scheduleElection} className="calendar-election-form">
                <label className="form-field">
                  <span>Nome do pleito</span>
                  <input name="title" required minLength={3} maxLength={120} />
                </label>
                <label className="form-field">
                  <span>Cargo eletivo</span>
                  <select name="office_id" required defaultValue="">
                    <option value="" disabled>
                      Selecione um cargo
                    </option>
                    {(offices ?? []).map((office) => (
                      <option key={office.id} value={office.id}>
                        {office.title}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="calendar-turn-inputs">
                  <label className="form-field">
                    <span>Turno de registro</span>
                    <input
                      name="registration_turn"
                      type="number"
                      min={clock.turn_number}
                      defaultValue={clock.turn_number}
                      required
                    />
                  </label>
                  <label className="form-field">
                    <span>Turno de votação</span>
                    <input
                      name="voting_turn"
                      type="number"
                      min={clock.turn_number}
                      defaultValue={clock.turn_number + 1}
                      required
                    />
                  </label>
                  <label className="form-field">
                    <span>Turno de resultado</span>
                    <input
                      name="result_turn"
                      type="number"
                      min={clock.turn_number}
                      defaultValue={clock.turn_number + 2}
                      required
                    />
                  </label>
                  <label className="form-field">
                    <span>Vagas</span>
                    <input
                      name="seats_available"
                      type="number"
                      min={1}
                      max={1000}
                      defaultValue={1}
                      required
                    />
                  </label>
                </div>
                <button className="calendar-action-primary" type="submit">
                  Registrar pleito
                </button>
              </form>
              {(offices ?? []).length === 0 && (
                <p className="calendar-admin-note">
                  Não há cargos eletivos ativos cadastrados. Configure os cargos
                  antes de agendar uma eleição.
                </p>
              )}
            </section>
          )}
        </>
      ) : (
        <section className="calendar-warning" role="alert">
          O estado do relógio não foi encontrado no banco de dados.
        </section>
      )}
    </div>
  );
}
