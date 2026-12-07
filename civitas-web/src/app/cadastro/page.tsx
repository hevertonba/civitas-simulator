import { redirect } from "next/navigation";
import { createClient } from "@/utils/supabase/server";

export const instant = false;

export default async function CadastroPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; created?: string }>;
}) {
  const params = await searchParams;
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();

  if (data.user) redirect("/personagem");

  async function signUp(formData: FormData) {
    "use server";
    const client = await createClient();
    const email = String(formData.get("email")).trim();
    const password = String(formData.get("password"));
    const displayName = String(formData.get("display_name")).trim();
    const origin = new URL(
      process.env.NEXT_PUBLIC_SITE_URL?.trim() ||
        "https://civitasbrasil.vercel.app"
    ).origin;

    const { error } = await client.auth.signUp({
      email,
      password,
      options: {
        data: { display_name: displayName },
        emailRedirectTo: `${origin}/auth/callback`,
      },
    });

    if (error) redirect(`/cadastro?error=${encodeURIComponent(error.message)}`);
    redirect("/cadastro?created=1");
  }

  return (
    <div className="auth-page">
      <section className="auth-intro">
        <p className="page-eyebrow">CIVITAS · TEMPORADA 1990</p>
        <h1>Construa seu personagem.</h1>
        <p>
          Entre na República, ocupe seu lugar e participe da política,
          da economia e das instituições da história alternativa.
        </p>
        <div className="auth-benefits">
          <span><b>1</b> personagem por conta</span>
          <span><b>R$ 5 mil</b> para começar</span>
          <span><b>0 cargos</b> no início</span>
        </div>
      </section>

      <section className="auth-card">
        <p className="panel-label">Nova conta</p>
        <h2>Cadastro</h2>

        {params.error && (
          <div className="auth-message auth-message-error">
            {params.error}
          </div>
        )}
        {params.created && (
          <div className="auth-message">
            Conta criada. Confira seu e-mail para confirmar o cadastro.
          </div>
        )}

        <form action={signUp} className="auth-form">
          <label className="form-field">
            <span>Nome público da conta</span>
            <input name="display_name" required minLength={2} maxLength={40} />
          </label>
          <label className="form-field">
            <span>E-mail</span>
            <input name="email" type="email" required />
          </label>
          <label className="form-field">
            <span>Senha</span>
            <input name="password" type="password" required minLength={8} />
          </label>
          <button type="submit" className="primary-button">Criar conta</button>
        </form>

        <p className="auth-switch">
          Já possui conta? <a href="/login">Entrar</a>
        </p>
      </section>
    </div>
  );
}
