import Link from "next/link";
import { connection } from "next/server";
import { createClient } from "@/utils/supabase/server";

export const instant = false;

type Publication = {
  id: string;
  edition_number: number;
  section: "executive" | "legislative" | "judiciary";
  document_type: string;
  issuer_name: string;
  title: string;
  summary: string;
  full_text: string;
  published_at_rpg: string;
};

const sectionLabels: Record<Publication["section"], string> = {
  executive: "Poder Executivo",
  legislative: "Poder Legislativo",
  judiciary: "Poder Judiciário",
};

const documentTypeLabels: Record<string, string> = {
  decree: "Decreto presidencial",
  ministerial_order: "Portaria ministerial",
  administrative_act: "Ato administrativo",
  law: "Lei",
  veto: "Veto presidencial",
  judicial_decision: "Decisão judicial",
  constitutional_amendment: "Emenda constitucional",
  legislative_decree: "Decreto legislativo",
  chamber_resolution: "Resolução da Câmara",
  senate_resolution: "Resolução do Senado",
  house_president_election: "Resultado de eleição interna",
};

function formatRpgDate(value: string) {
  return new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "long",
    timeStyle: "short",
    timeZone: "UTC",
  }).format(new Date(value));
}

export default async function DiarioOficialPage({
  searchParams,
}: {
  searchParams: Promise<{ busca?: string; secao?: string }>;
}) {
  await connection();
  const params = await searchParams;
  const search = (params.busca ?? "").trim().slice(0, 100);
  const section = params.secao;
  const supabase = await createClient();

  let publicationQuery = supabase
    .from("official_publications")
    .select("id, edition_number, section, document_type, issuer_name, title, summary, full_text, published_at_rpg")
    .order("edition_number", { ascending: false })
    .limit(50);

  if (
    section === "executive" ||
    section === "legislative" ||
    section === "judiciary"
  ) {
    publicationQuery = publicationQuery.eq("section", section);
  }
  if (search) {
    publicationQuery = publicationQuery.ilike("title", `%${search}%`);
  }

  const { data, error } = await publicationQuery;
  const publications = (data ?? []) as Publication[];

  return (
    <div className="official-journal-page">
      <section className="official-journal-hero">
        <div>
          <p className="page-eyebrow">PUBLICAÇÕES · REPÚBLICA FEDERATIVA SIMULADA</p>
          <h1 className="page-title">Diário Oficial</h1>
          <p className="page-description">
            Atos, leis e decisões emitidos por autoridades competentes dentro da
            simulação. Consulta pública e gratuita.
          </p>
        </div>
        <a
          className="primary-button"
          href="https://www.in.gov.br/"
          target="_blank"
          rel="noreferrer"
        >
          Consultar DOU oficial ↗
        </a>
      </section>

      <div className="official-journal-notice">
        Este diário pertence ao CIVITAS: publicações fictícias, sem validade
        jurídica ou publicação oficial no Diário da União real. Para atos oficiais
        brasileiros, use o portal do{" "}
        <a href="https://www.in.gov.br/" target="_blank" rel="noreferrer">
          Diário Oficial da União
        </a>
        .
      </div>

      <section className="official-journal-panel">
        <form className="official-journal-filters" method="get">
          <label className="form-field">
            <span>Buscar por título</span>
            <input
              type="search"
              name="busca"
              maxLength={100}
              defaultValue={search}
              placeholder="Ex.: decreto, projeto, decisão..."
            />
          </label>
          <label className="form-field">
            <span>Filtrar por poder</span>
            <select name="secao" defaultValue={section ?? "all"}>
              <option value="all">Todos os poderes</option>
              <option value="executive">Executivo</option>
              <option value="legislative">Legislativo</option>
              <option value="judiciary">Judiciário</option>
            </select>
          </label>
          <button className="primary-button" type="submit">Consultar publicações</button>
          {(search || section) && <Link className="power-text-link" href="/diario-oficial">Limpar filtros</Link>}
        </form>

        <div className="official-journal-heading">
          <div>
            <p className="page-eyebrow">EDIÇÕES DA SIMULAÇÃO</p>
            <h2>{publications.length ? `${publications.length} publicações recentes` : "Publicações oficiais do CIVITAS"}</h2>
          </div>
          <Link className="power-text-link" href="/governo">Painéis dos poderes →</Link>
        </div>

        {error ? (
          <div className="form-feedback form-feedback-error" role="alert">
            Não foi possível consultar o Diário Oficial simulado. Confira se a
            migração 20261207210000 foi aplicada e se o papel de leitura pública
            tem o privilégio SQL correspondente.
          </div>
        ) : publications.length ? (
          <div className="official-journal-list">
            {publications.map((publication) => (
              <article className="official-journal-entry" key={publication.id}>
                <div className="official-journal-entry-top">
                  <span className="official-journal-edition">
                    EDIÇÃO SIMULADA Nº {String(publication.edition_number).padStart(6, "0")}
                  </span>
                  <time dateTime={publication.published_at_rpg}>
                    {formatRpgDate(publication.published_at_rpg)} · horário RPG
                  </time>
                </div>
                <p className="official-journal-classification">
                  {sectionLabels[publication.section]} · {
                    documentTypeLabels[publication.document_type] ??
                    publication.document_type.replaceAll("_", " ")
                  }
                </p>
                <h3>{publication.title}</h3>
                <p className="official-journal-issuer">{publication.issuer_name}</p>
                <p className="official-journal-summary">{publication.summary}</p>
                <details className="power-record-details">
                  <summary>Texto integral</summary>
                  <p>{publication.full_text}</p>
                </details>
              </article>
            ))}
          </div>
        ) : (
          <div className="power-inline-notice">
            Ainda não há atos publicados com competência verificada. Minutas,
            projetos não promulgados e processos pendentes não aparecem como atos
            oficiais concluídos.
          </div>
        )}
      </section>
    </div>
  );
}
