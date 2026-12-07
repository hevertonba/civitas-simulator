import Link from "next/link";
import { connection } from "next/server";
import { createClient } from "@/utils/supabase/server";

export const instant = false;

type SummaryRow = {
  country_name: string;
  turn_number: number;
  simulated_year: number;
  simulated_month: number;
  government_branch: string;
  institution_code: string;
  institution_name: string;
  office_code: string;
  office_title: string;
  occupant_name: string | null;
};

const powers = [
  {
    code: "01",
    title: "Poder Executivo",
    description:
      "Acompanhe a chefia do governo e encaminhe propostas para a agenda nacional.",
    href: "/governo/executivo",
    label: "Agenda do governo",
  },
  {
    code: "02",
    title: "Poder Legislativo",
    description:
      "Consulte projetos, acompanhe a tramitação e participe com mandato.",
    href: "/governo/legislativo",
    label: "Congresso Nacional",
  },
  {
    code: "03",
    title: "Poder Judiciário",
    description:
      "Consulte a estrutura judicial e as leis vigentes na simulação.",
    href: "/governo/judiciario",
    label: "Justiça e legislação",
  },
];

export default async function Home() {
  await connection();
  const supabase = await createClient();
  const { data } = await supabase
    .from("public_government")
    .select(
      "country_name, turn_number, simulated_year, simulated_month, government_branch, institution_code, institution_name, office_code, office_title, occupant_name"
    )
    .limit(100);

  const rows = (data ?? []) as SummaryRow[];
  const firstRow = rows[0];
  const leader = (officeCode: string) =>
    rows.find((row) => row.office_code === officeCode)?.occupant_name ??
    "Ocupante não cadastrado";
  const institutionCount = new Set(
    rows.map((row) => row.institution_code)
  ).size;

  return (
    <div className="home-page">
      <section className="home-hero">
        <div className="home-hero-copy">
          <p className="page-eyebrow">SIMULAÇÃO POLÍTICA · BRASIL</p>
          <h1>
            Uma República.
            <br />
            <span>Muitas decisões.</span>
          </h1>
          <p>
            A política acontece a cada turno. Acompanhe os poderes, entre no
            debate e registre sua participação na história alternativa.
          </p>
          <div className="home-hero-actions">
            <Link href="/personagem" className="home-primary-link">
              Criar meu personagem <span>→</span>
            </Link>
            <Link href="/governo" className="home-secondary-link">
              Explorar o governo
            </Link>
          </div>
        </div>

        <div className="home-simulation-card">
          <div className="home-simulation-top">
            <span className="blue-live-dot" />
            ESTADO DA SIMULAÇÃO
          </div>
          <p className="home-country">
            {firstRow?.country_name ?? "República Federativa do Brasil"}
          </p>
          <div className="home-simulation-date">
            <strong>
              {String(firstRow?.simulated_month ?? 3).padStart(2, "0")}
              <span>/</span>
              {firstRow?.simulated_year ?? 1990}
            </strong>
            <small>
              TURNO {String(firstRow?.turn_number ?? 1).padStart(2, "0")}
            </small>
          </div>
          <div className="home-leadership">
            <div>
              <span>PRESIDENTE</span>
              <strong>{leader("president")}</strong>
            </div>
            <div>
              <span>VICE-PRESIDENTE</span>
              <strong>{leader("vice_president")}</strong>
            </div>
          </div>
          <div className="home-stat-line">
            <span>Instituições na base</span>
            <strong>{institutionCount || "—"}</strong>
          </div>
        </div>
      </section>

      <section className="home-data-section">
        <div className="home-section-heading">
          <div>
            <p className="page-eyebrow">INFORMAÇÃO, SEM ESTIMATIVAS</p>
            <h2>Indicadores do país</h2>
          </div>
          <span>Dados só aparecem quando cadastrados na simulação</span>
        </div>
        <div className="home-indicator-grid">
          {[
            ["PIB", "Produto Interno Bruto"],
            ["Inflação", "Índice geral de preços"],
            ["Desemprego", "Mercado de trabalho"],
            ["Dívida", "Dívida pública"],
          ].map(([label, description]) => (
            <article key={label} className="home-indicator">
              <span>{label}</span>
              <strong>Sem dado</strong>
              <small>{description} · não cadastrado</small>
            </article>
          ))}
        </div>
      </section>

      <section className="home-powers-section">
        <div className="home-section-heading">
          <div>
            <p className="page-eyebrow">CENTROS DE DECISÃO</p>
            <h2>Os poderes da República</h2>
          </div>
          <Link href="/governo" className="power-text-link">
            Ver composição completa →
          </Link>
        </div>
        <div className="home-power-grid">
          {powers.map((power) => (
            <Link key={power.code} href={power.href} className="home-power-card">
              <div className="home-power-card-top">
                <span>{power.code}</span>
                <span>↗</span>
              </div>
              <p>{power.label}</p>
              <h3>{power.title}</h3>
              <p className="home-power-description">{power.description}</p>
            </Link>
          ))}
        </div>
      </section>

      <section className="home-network-grid">
        <Link href="/social" className="home-network-card">
          <span className="network-mark network-mark-blue">B</span>
          <div>
            <p className="page-eyebrow">DEBATE PÚBLICO</p>
            <h2>Blue</h2>
            <p>Ideias, propostas e acontecimentos dos personagens.</p>
          </div>
          <span className="network-arrow">↗</span>
        </Link>
        <Link href="/uapapp" className="home-network-card">
          <span className="network-mark network-mark-uap">U</span>
          <div>
            <p className="page-eyebrow">MENSAGENS PRIVADAS</p>
            <h2>UapApp</h2>
            <p>Conversas diretas entre participantes da simulação.</p>
          </div>
          <span className="network-arrow">↗</span>
        </Link>
      </section>

      <section className="home-activity-note">
        <span className="blue-live-dot" />
        <p>
          As propostas são registradas por turno. O motor só altera os
          indicadores quando houver uma regra e dados cadastrados para
          processá-las.
        </p>
      </section>
    </div>
  );
}
