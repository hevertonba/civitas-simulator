import Link from "next/link";
import { connection } from "next/server";
import { createClient } from "@/utils/supabase/server";
import { explainSupabaseQueryError } from "@/lib/supabase-query-error";

export const instant = false;

const documentNames: Record<string, string> = {
  national_identity: "Carteira de Identidade Nacional",
  voter_registration: "Título eleitoral",
};

const documentShortNames: Record<string, string> = {
  national_identity: "CIN",
  voter_registration: "TÍTULO ELEITORAL",
};

export default async function LifePage() {
  await connection();
  const supabase = await createClient();
  const { data: userData } = await supabase.auth.getUser();
  const user = userData.user;

  if (!user) {
    return (
      <div>
        <section className="mb-9 border-b border-white/10 pb-8">
          <p className="page-eyebrow">VIDA · IDENTIDADE CIVIL</p>
          <h1 className="page-title">Seus documentos.</h1>
          <p className="page-description">
            Área privada para consultar a identidade e os documentos emitidos
            para seu personagem.
          </p>
        </section>
        <section className="panel-card max-w-2xl p-8">
          <p className="panel-label">Área pessoal</p>
          <h2 className="mt-3 text-xl font-bold text-[#263449]">
            Entre para consultar sua documentação
          </h2>
          <Link className="primary-button mt-5 inline-grid place-items-center" href="/login">
            Entrar
          </Link>
        </section>
      </div>
    );
  }

  const { data: character, error: characterError } = await supabase
    .from("characters")
    .select("given_name, surname, birth_date, municipality, state_code, portrait_url")
    .eq("profile_id", user.id)
    .maybeSingle();

  if (characterError) {
    return (
      <div>
        <section className="mb-9 border-b border-white/10 pb-8">
          <p className="page-eyebrow">VIDA · IDENTIDADE CIVIL</p>
          <h1 className="page-title">Seus documentos.</h1>
          <p className="page-description">
            Consulte os documentos simulados vinculados ao seu personagem.
          </p>
        </section>
        <div className="form-feedback form-feedback-error" role="alert">
          <strong>Módulo de personagens indisponível</strong>
          <p>
            {explainSupabaseQueryError("characters", characterError)}
          </p>
        </div>
      </div>
    );
  }

  const { data: documents, error } = await supabase
    .from("character_documents")
    .select("id, document_type, document_number, issued_at")
    .eq("profile_id", user.id)
    .order("document_type");

  if (!character) {
    return (
      <div>
        <section className="mb-9 border-b border-white/10 pb-8">
          <p className="page-eyebrow">VIDA · IDENTIDADE CIVIL</p>
          <h1 className="page-title">Seus documentos.</h1>
          <p className="page-description">
            Os documentos são emitidos após a criação do personagem.
          </p>
        </section>
        <section className="panel-card max-w-2xl p-8">
          <h2 className="text-xl font-bold text-[#263449]">
            Crie seu personagem para começar
          </h2>
          <p className="mt-2 text-sm leading-6 text-[#697485]">
            A identidade civil da simulação será vinculada ao personagem e
            consultável somente pela sua conta.
          </p>
          <Link className="primary-button mt-5 inline-grid place-items-center" href="/personagem">
            Registrar personagem
          </Link>
        </section>
      </div>
    );
  }

  const fullName = `${character.given_name} ${character.surname}`;

  return (
    <div>
      <section className="mb-9 border-b border-white/10 pb-8">
        <p className="page-eyebrow">VIDA · IDENTIDADE CIVIL</p>
        <h1 className="page-title">Seus documentos.</h1>
        <p className="page-description">
          Documentos pessoais de {fullName}, emitidos dentro do universo CIVITAS.
        </p>
      </section>

      <div className="mb-6 flex items-start gap-3 border border-[#786538] bg-[#241f13] p-4 text-xs leading-6 text-[#dfd0a4]">
        <span className="font-bold">SIMULAÇÃO</span>
        <p>
          Estes registros são fictícios e servem somente à experiência do jogo.
          Não são documentos oficiais nem válidos fora do CIVITAS.
        </p>
      </div>

      {error ? (
        <section className="panel-card p-6">
          <h2 className="font-bold text-[#263449]">
            Documentos ainda não disponíveis
          </h2>
          <p className="mt-2 text-sm leading-6 text-[#697485]">
            {explainSupabaseQueryError("character_documents", error)}
          </p>
        </section>
      ) : (
        <section className="grid gap-5 xl:grid-cols-2">
          {(documents ?? []).map((document) => (
            <article key={document.id} className="document-card min-h-[280px] p-6 md:p-8">
              <header className="flex items-start justify-between gap-4 border-b border-white/10 pb-5">
                <div>
                  <p className="document-label">República Federativa do Brasil · CIVITAS</p>
                  <h2 className="mt-2 text-lg font-bold tracking-tight">
                    {documentNames[document.document_type] ?? "Documento simulado"}
                  </h2>
                </div>
                <span className="grid h-11 min-w-11 place-items-center rounded-lg border border-[#75ddbd]/25 bg-[#75ddbd]/10 px-2 text-xs font-black text-[#8de6ca]">
                  {documentShortNames[document.document_type] ?? "SIM"}
                </span>
              </header>

              <div className="mt-6 grid grid-cols-[1fr_auto] gap-5">
                <div className="space-y-4">
                  <div>
                    <p className="document-label">Nome</p>
                    <p className="mt-1 text-sm font-semibold">{fullName}</p>
                  </div>
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <p className="document-label">Nascimento</p>
                      <p className="mt-1 text-xs">
                        {new Intl.DateTimeFormat("pt-BR").format(
                          new Date(`${character.birth_date}T12:00:00`)
                        )}
                      </p>
                    </div>
                    <div>
                      <p className="document-label">Naturalidade</p>
                      <p className="mt-1 text-xs">
                        {character.municipality} · {character.state_code}
                      </p>
                    </div>
                  </div>
                  <div>
                    <p className="document-label">Identificador de simulação</p>
                    <p className="mt-1 font-mono text-sm tracking-wider">
                      {document.document_number}
                    </p>
                  </div>
                </div>

                {character.portrait_url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={character.portrait_url}
                    alt={`Retrato simulado de ${fullName}`}
                    className="h-24 w-20 rounded-md border border-white/15 object-cover"
                  />
                ) : (
                  <div className="grid h-24 w-20 place-items-center rounded-md border border-white/15 bg-white/5 font-serif text-2xl text-[#8de6ca]">
                    {character.given_name[0]}{character.surname[0]}
                  </div>
                )}
              </div>

              <footer className="mt-5 border-t border-white/10 pt-3">
                <p className="text-[9px] uppercase tracking-[0.12em] text-[#9caaa4]">
                  Documento fictício · sem validade oficial
                </p>
              </footer>
            </article>
          ))}
          {(documents ?? []).length === 0 && !error && (
            <section className="panel-card p-6">
              <h2 className="font-bold text-[#263449]">
                Nenhum documento emitido
              </h2>
              <p className="mt-2 text-sm text-[#697485]">
                Os documentos serão gerados após a ativação do módulo no banco.
              </p>
            </section>
          )}
        </section>
      )}
    </div>
  );
}
