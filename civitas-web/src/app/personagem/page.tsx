import { revalidatePath } from "next/cache";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { createClient } from "@/utils/supabase/server";
import { explainSupabaseQueryError } from "@/lib/supabase-query-error";

export const instant = false;

const brazilStates = [
  ["AC", "Acre"], ["AL", "Alagoas"], ["AP", "Amapá"], ["AM", "Amazonas"],
  ["BA", "Bahia"], ["CE", "Ceará"], ["DF", "Distrito Federal"],
  ["ES", "Espírito Santo"], ["GO", "Goiás"], ["MA", "Maranhão"],
  ["MT", "Mato Grosso"], ["MS", "Mato Grosso do Sul"], ["MG", "Minas Gerais"],
  ["PA", "Pará"], ["PB", "Paraíba"], ["PR", "Paraná"], ["PE", "Pernambuco"],
  ["PI", "Piauí"], ["RJ", "Rio de Janeiro"], ["RN", "Rio Grande do Norte"],
  ["RS", "Rio Grande do Sul"], ["RO", "Rondônia"], ["RR", "Roraima"],
  ["SC", "Santa Catarina"], ["SP", "São Paulo"], ["SE", "Sergipe"],
  ["TO", "Tocantins"],
];

const ideologies = [
  ["independent", "Independente"],
  ["center", "Centro"],
  ["center_left", "Centro-esquerda"],
  ["center_right", "Centro-direita"],
  ["left", "Esquerda"],
  ["right", "Direita"],
  ["liberal", "Liberal"],
  ["progressive", "Progressista"],
  ["conservative", "Conservador"],
];

function registrationErrorMessage(message: string) {
  if (
    message.includes("characters") ||
    message.includes("create_character") ||
    message.includes("schema cache")
  ) {
    return "O cadastro de personagens ainda não foi ativado no banco. A migração do CIVITAS precisa ser aplicada no Supabase.";
  }
  if (message.includes("já possui")) {
    return "Esta conta já possui um personagem. Atualize a página para abrir seu perfil.";
  }
  if (message.includes("row-level security")) {
    return "O banco recusou o cadastro pelas regras de segurança. Verifique a sessão da conta e tente novamente.";
  }
  return "Não foi possível registrar o personagem. Confira os dados e tente novamente.";
}

export default async function CharacterPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  await connection();
  const params = await searchParams;
  const supabase = await createClient();
  const { data: userData } = await supabase.auth.getUser();
  const user = userData.user;

  if (!user) {
    return (
      <div>
        <section className="mb-9 border-b border-[#dedbd2] pb-8">
          <p className="page-eyebrow">IDENTIDADE DA SIMULAÇÃO</p>
          <h1 className="page-title">Registro de personagem</h1>
          <p className="page-description">
            Entre na sua conta para criar o personagem que participará da República.
          </p>
        </section>

        <section className="panel-card max-w-2xl p-8">
          <p className="panel-label">Acesso necessário</p>
          <h2 className="mt-3 font-serif text-2xl text-[#263449]">
            O personagem será vinculado à sua conta
          </h2>
          <p className="mt-3 text-sm leading-7 text-[#78818d]">
            Entre com o e-mail cadastrado no Supabase. O login com Google ainda
            não está habilitado.
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <a className="primary-button grid place-items-center" href="/cadastro">
              Criar conta
            </a>
            <a className="secondary-button" href="/login">
              Entrar
            </a>
          </div>
        </section>
      </div>
    );
  }

  const { data: character, error: characterError } = await supabase
    .from("characters")
    .select("*")
    .eq("profile_id", user.id)
    .maybeSingle();

  if (characterError) {
    return (
      <div>
        <section className="mb-9 border-b border-white/10 pb-8">
          <p className="page-eyebrow">IDENTIDADE DA SIMULAÇÃO</p>
          <h1 className="page-title">Registro de personagem</h1>
          <p className="page-description">
            A criação de personagem precisa do módulo de temporada ativo.
          </p>
        </section>
        <div className="form-feedback form-feedback-error" role="alert">
          <strong>Cadastro temporariamente indisponível</strong>
          <p>
            {explainSupabaseQueryError("characters", characterError)}
          </p>
        </div>
      </div>
    );
  }

  const { data: wallet } = await supabase
    .from("wallets")
    .select("balance, currency_code, season")
    .eq("profile_id", user.id)
    .maybeSingle();

  async function createCharacter(formData: FormData) {
    "use server";
    const client = await createClient();
    const { data } = await client.auth.getUser();

    if (!data.user) redirect("/login");

    const ideology = String(formData.get("ideology"));
    const { error } = await client.rpc("create_character", {
      p_given_name: String(formData.get("given_name")),
      p_surname: String(formData.get("surname")),
      p_state_code: String(formData.get("state_code")),
      p_municipality: String(formData.get("municipality")),
      p_birth_date: String(formData.get("birth_date")),
      p_portrait_url: String(formData.get("portrait_url") ?? ""),
      p_ideology: ideology,
      p_biography: String(formData.get("biography") ?? ""),
    });

    if (error) {
      redirect(`/personagem?error=${encodeURIComponent(error.message)}`);
    }

    revalidatePath("/personagem");
    revalidatePath("/vida");
  }

  if (character) {
    const initials =
      `${character.given_name[0] ?? ""}${character.surname[0] ?? ""}`.toUpperCase();

    return (
      <div>
        <section className="mb-9 border-b border-[#dedbd2] pb-8">
          <p className="page-eyebrow">IDENTIDADE CIDADÃ</p>
          <h1 className="page-title">Meu personagem</h1>
          <p className="page-description">
            Perfil público usado na simulação política e nas redes do CIVITAS.
          </p>
        </section>

        <section className="grid gap-5 xl:grid-cols-[280px_1fr]">
          <article className="panel-card overflow-hidden">
            {character.portrait_url ? (
              // External player-provided portrait URLs are intentional and remain configurable.
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={character.portrait_url}
                alt={`Retrato de ${character.given_name} ${character.surname}`}
                className="h-64 w-full object-cover"
              />
            ) : (
              <div className="grid h-64 place-items-center bg-[#14243a] text-5xl font-semibold text-[#d8c99e]">
                {initials}
              </div>
            )}
            <div className="p-5">
              <p className="panel-label">Personagem</p>
              <h2 className="font-serif text-xl text-[#263449]">
                {character.given_name} {character.surname}
              </h2>
            </div>
          </article>

          <article className="panel-card p-6 md:p-8">
            <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
              <div>
                <p className="panel-label">Naturalidade</p>
                <p className="mt-2 text-sm font-semibold text-[#263449]">
                  {character.municipality} · {character.state_code}
                </p>
              </div>
              <div>
                <p className="panel-label">Nascimento</p>
                <p className="mt-2 text-sm font-semibold text-[#263449]">
                  {new Intl.DateTimeFormat("pt-BR").format(
                    new Date(`${character.birth_date}T12:00:00`)
                  )}
                </p>
              </div>
              <div>
                <p className="panel-label">Ideologia</p>
                <p className="mt-2 text-sm font-semibold text-[#263449]">
                  {ideologies.find(([code]) => code === character.ideology)?.[1] ??
                    character.ideology}
                </p>
              </div>
              <div>
                <p className="panel-label">Cargo atual</p>
                <p className="mt-2 text-sm font-semibold text-[#78818d]">
                  Nenhum cargo
                </p>
              </div>
              <div>
                <p className="panel-label">Temporada</p>
                <p className="mt-2 text-sm font-semibold text-[#263449]">
                  {character.active_season}
                </p>
              </div>
              <div>
                <p className="panel-label">Saldo</p>
                <p className="mt-2 font-serif text-2xl text-[#263449]">
                  {new Intl.NumberFormat("pt-BR", {
                    style: "currency",
                    currency: "BRL",
                  }).format(wallet?.balance ?? 5000)}
                </p>
              </div>
            </div>

            {character.biography && (
              <div className="mt-8 border-t border-[#e8e6df] pt-6">
                <p className="panel-label">Biografia</p>
                <p className="mt-3 text-sm leading-7 text-[#78818d]">
                  {character.biography}
                </p>
              </div>
            )}
          </article>
        </section>
      </div>
    );
  }

  return (
    <div>
      <section className="mb-9 border-b border-[#dedbd2] pb-8">
        <p className="page-eyebrow">IDENTIDADE DA SIMULAÇÃO</p>
        <h1 className="page-title">Registrar personagem</h1>
        <p className="page-description">
          Crie sua identidade política. Nenhum cargo é atribuído no início da temporada.
        </p>
      </section>

      {params.error && (
        <div className="form-feedback form-feedback-error" role="alert">
          <strong>Cadastro não concluído</strong>
          <p>{registrationErrorMessage(params.error)}</p>
        </div>
      )}

      <section className="grid gap-5 xl:grid-cols-[1fr_260px]">
        <form action={createCharacter} className="panel-card p-6 md:p-8">
          <div className="mb-7 border-b border-[#dfe5df] pb-5">
            <p className="panel-label">Identidade do personagem</p>
            <p className="mt-2 text-sm text-[#697485]">
              Campos obrigatórios marcados pelo formulário. Seus documentos
              serão emitidos apenas para uso dentro da simulação.
            </p>
          </div>
          <div className="grid gap-5 sm:grid-cols-2">
            <label className="form-field">
              <span>Nome</span>
              <input name="given_name" required minLength={2} maxLength={40} />
            </label>
            <label className="form-field">
              <span>Sobrenome</span>
              <input name="surname" required minLength={2} maxLength={60} />
            </label>
            <label className="form-field">
              <span>Estado de origem</span>
              <select name="state_code" required defaultValue="">
                <option value="" disabled>Selecione</option>
                {brazilStates.map(([code, name]) => (
                  <option key={code} value={code}>{name}</option>
                ))}
              </select>
            </label>
            <label className="form-field">
              <span>Município</span>
              <input name="municipality" required minLength={2} maxLength={80} />
            </label>
            <label className="form-field">
              <span>Data de nascimento</span>
              <input name="birth_date" type="date" required min="1900-01-01" />
            </label>
            <label className="form-field">
              <span>Ideologia</span>
              <select name="ideology" required defaultValue="">
                <option value="" disabled>Selecione</option>
                {ideologies.map(([code, name]) => (
                  <option key={code} value={code}>{name}</option>
                ))}
              </select>
            </label>
            <label className="form-field sm:col-span-2">
              <span>URL da imagem do personagem</span>
              <input name="portrait_url" type="url" placeholder="https://..." />
            </label>
            <label className="form-field sm:col-span-2">
              <span>Biografia</span>
              <textarea name="biography" rows={5} maxLength={500} />
            </label>
          </div>
          <button type="submit" className="primary-button mt-6">
            Confirmar registro
          </button>
        </form>

        <aside className="character-side-card p-6">
          <p className="panel-label">Bônus de entrada</p>
          <p className="mt-4 font-serif text-3xl text-[#263449]">
            R$ 5.000
          </p>
          <p className="mt-3 text-xs leading-6 text-[#78818d]">
            Valor inicial da temporada. O personagem começa sem cargos públicos.
          </p>
        </aside>
      </section>
    </div>
  );
}
