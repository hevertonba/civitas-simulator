import Link from "next/link";
import { createClient } from "@/utils/supabase/server";
import { connection } from "next/server";

export const instant = false;

type GovernmentRow = {
  country_name: string;
  turn_number: number;
  simulated_year: number;
  simulated_month: number;
  institution_code: string;
  institution_name: string;
  government_branch: string;
  office_code: string;
  office_title: string;
  selection_method: string;
  is_elected: boolean;
  occupant_name: string | null;
  mandate_status: string | null;
  start_turn: number | null;
  end_turn: number | null;
};

const branchNames: Record<string, string> = {
  executive: "Poder Executivo",
  legislative: "Poder Legislativo",
  judiciary: "Poder Judiciário",
  oversight: "Órgãos de controle",
};

const branchOrder = [
  "executive",
  "legislative",
  "judiciary",
  "oversight",
];

const branchHref: Record<string, string> = {
  executive: "/governo/executivo",
  legislative: "/governo/legislativo",
  judiciary: "/governo/judiciario",
};

const institutionDescriptions: Record<string, string> = {
  presidency: "Chefia de Estado e de Governo da República.",
  federal_cabinet: "Coordenação das políticas públicas e execução da administração federal.",
  chamber: "Câmara baixa responsável pela representação do povo no Congresso Nacional.",
  senate: "Câmara alta responsável pela representação federativa dos estados.",
  supreme_court:
    "Corte constitucional responsável pela guarda da Constituição.",
  electoral_court:
    "Órgão especializado na organização e fiscalização das eleições.",
  audit_court:
    "Controle externo da execução financeira e orçamentária da União.",
};

function selectionLabel(row: GovernmentRow) {
  if (row.is_elected) return "Cargo eletivo";

  const labels: Record<string, string> = {
    appointment: "Nomeação",
    internal_selection: "Seleção interna",
    election: "Eleição",
  };

  return labels[row.selection_method] ?? "Forma de escolha não informada";
}

export default async function GovernmentPage() {
  await connection();

  const supabase = await createClient();

  const { data, error } = await supabase
    .from("public_government")
    .select("*")
    .order("government_branch")
    .order("institution_name")
    .order("office_title");

  const rows = (data ?? []) as GovernmentRow[];
  const firstRow = rows[0];
  const occupiedCount = rows.filter((row) => row.occupant_name).length;
  const electedCount = rows.filter((row) => row.is_elected).length;
  const institutionCount = new Set(
    rows.map((row) => row.institution_code)
  ).size;

  const executiveRows = rows.filter(
    (row) => row.government_branch === "executive"
  );
  const legislativeRows = rows.filter(
    (row) => row.government_branch === "legislative"
  );

  const grouped = rows.reduce<Record<string, GovernmentRow[]>>(
    (groups, row) => {
      const key = row.government_branch;

      if (!groups[key]) groups[key] = [];
      groups[key].push(row);

      return groups;
    },
    {}
  );

  const branches = branchOrder
    .filter((branch) => grouped[branch]?.length)
    .map((branch) => ({
      code: branch,
      name: branchNames[branch] ?? branch,
      institutions: Object.values(
        grouped[branch]!.reduce<Record<string, GovernmentRow[]>>(
          (groups, row) => {
            if (!groups[row.institution_code]) {
              groups[row.institution_code] = [];
            }

            groups[row.institution_code].push(row);
            return groups;
          },
          {}
        )
      ),
    }));

  return (
    <div className="government-page">
      <section className="government-header">
        <div>
          <p className="page-eyebrow">ORGANIZAÇÃO DO ESTADO · BRASIL</p>
          <h1 className="page-title">Governo Federal</h1>
          <p className="page-description">
            Composição dos poderes, instituições e cargos da República
            Federativa do Brasil.
          </p>
        </div>
        <Link href="/calendario" className="government-calendar-link">
          <span>CALENDÁRIO RPG</span>
          <strong>Turnos e eleições <i>↗</i></strong>
        </Link>
      </section>

      {error ? (
        <section className="government-error">
          <h2 className="font-serif text-xl text-[#263449]">
            Não foi possível carregar a estrutura institucional.
          </h2>
          <p className="mt-2 text-sm leading-6 text-[#78818d]">
            Verifique a conexão com o Supabase e as permissões de leitura
            da view pública.
          </p>
        </section>
      ) : (
        <>
          {firstRow && (
            <section className="government-stat-grid">
              <article className="government-stat-card">
                <p className="panel-label">País</p>
                <p className="government-stat-value">
                  {firstRow.country_name}
                </p>
              </article>

              <article className="government-stat-card">
                <p className="panel-label">Data RPG</p>
                <p className="government-stat-value">
                  {String(firstRow.simulated_month).padStart(2, "0")}/
                  {firstRow.simulated_year}
                </p>
                <p className="panel-note">
                  Turno {String(firstRow.turn_number).padStart(2, "0")}
                </p>
              </article>

              <article className="government-stat-card">
                <p className="panel-label">Instituições ativas</p>
                <p className="government-stat-number">
                  {institutionCount}
                </p>
                <p className="panel-note">{occupiedCount} cargos ocupados</p>
              </article>

              <article className="government-stat-card">
                <p className="panel-label">Cargos eletivos</p>
                <p className="government-stat-number">
                  {electedCount}
                </p>
                <p className="panel-note">Na estrutura cadastrada</p>
              </article>
            </section>
          )}

          {firstRow && (
            <section className="government-overview-grid">
              <article className="government-hero">
                <p className="government-hero-eyebrow">
                  Chefia do Executivo
                </p>
                <div className="mt-6 grid gap-6 sm:grid-cols-2">
                  {[
                    {
                      role: "Presidente da República",
                      name:
                        executiveRows.find(
                          (row) => row.office_code === "president"
                        )?.occupant_name ?? "Aguardando composição",
                    },
                    {
                      role: "Vice-Presidente da República",
                      name:
                        executiveRows.find(
                          (row) => row.office_code === "vice_president"
                        )?.occupant_name ?? "Aguardando composição",
                    },
                  ].map((leader) => (
                    <div
                      key={leader.role}
                      className="government-leader"
                    >
                      <p>
                        {leader.role}
                      </p>
                      <strong>
                        {leader.name}
                      </strong>
                    </div>
                  ))}
                </div>
              </article>

              <article className="government-overview-card">
                <p className="panel-label">Composição dos poderes</p>
                <div className="mt-5 space-y-4">
                  {[
                    ["Executivo", executiveRows.length, "Poder Executivo"],
                    ["Legislativo", legislativeRows.length, "Poder Legislativo"],
                    [
                      "Judiciário",
                      grouped.judiciary?.length ?? 0,
                      "Poder Judiciário",
                    ],
                    [
                      "Controle",
                      grouped.oversight?.length ?? 0,
                      "Órgãos de controle",
                    ],
                  ].map(([label, count, fullLabel]) => (
                    <div
                      key={String(fullLabel)}
                      className="government-power-row"
                    >
                      <span className="text-xs text-[#697485]">{label}</span>
                      <strong>
                        {count}
                      </strong>
                    </div>
                  ))}
                </div>
              </article>
            </section>
          )}

          {rows.length === 0 ? (
            <section className="government-empty">
              <h2 className="font-serif text-xl text-[#263449]">
                Nenhuma instituição encontrada
              </h2>
              <p className="mt-2 text-sm text-[#78818d]">
                A consulta foi realizada, mas a view não retornou registros.
              </p>
            </section>
          ) : (
            <div className="government-branches">
              {branches.map((branch) => (
                <section key={branch.code}>
                  <div className="government-branch-heading">
                    <h2>{branch.name}</h2>
                    <Link
                      href={branchHref[branch.code] ?? "/governo"}
                      className="government-branch-link"
                    >
                      Abrir área →
                    </Link>
                  </div>

                  <div className="government-institutions">
                    {branch.institutions.map((offices) => {
                      const institution = offices[0];

                      return (
                        <article
                          key={institution.institution_code}
                          className="government-institution-card"
                        >
                          <header className="government-institution-heading">
                            <p className="panel-label">Instituição</p>
                            <h3>
                              {institution.institution_name}
                            </h3>
                            <p>
                              {institutionDescriptions[
                                institution.institution_code
                              ] ??
                                "Instituição integrante da estrutura federal da simulação."}
                            </p>
                          </header>

                          <div className="government-office-list">
                            {offices.map((office) => (
                              <div
                                key={office.office_code}
                                className="government-office-row"
                              >
                                <div>
                                  <p className="panel-label">Cargo</p>
                                  <h4>
                                    {office.office_title}
                                  </h4>
                                </div>

                                <div>
                                  <p className="panel-label">Ocupante</p>
                                  <p>
                                    {office.occupant_name ??
                                      "Aguardando composição"}
                                  </p>
                                </div>

                                <div className="flex flex-wrap gap-2 md:justify-end">
                                  <span className="government-badge">
                                    {selectionLabel(office)}
                                  </span>

                                  {office.mandate_status === "active" && (
                                    <span className="government-badge government-badge-active">
                                      Mandato ativo
                                    </span>
                                  )}
                                </div>
                              </div>
                            ))}
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </section>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}