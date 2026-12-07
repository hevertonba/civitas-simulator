import { redirect } from "next/navigation";
import { createClient } from "@/utils/supabase/server";

export const instant = false;

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const params = await searchParams;
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (data.user) redirect("/personagem");

  async function signIn(formData: FormData) {
    "use server";
    const client = await createClient();
    const { error } = await client.auth.signInWithPassword({
      email: String(formData.get("email")).trim(),
      password: String(formData.get("password")),
    });

    if (error) redirect(`/login?error=${encodeURIComponent(error.message)}`);
    redirect("/personagem");
  }

  return (
    <div className="auth-page">
      <section className="auth-intro">
        <p className="page-eyebrow">ACESSO AO SIMULADOR</p>
        <h1>Retorne à República.</h1>
        <p>Continue sua trajetória política e acompanhe os acontecimentos da temporada.</p>
      </section>

      <section className="auth-card">
        <p className="panel-label">Conta existente</p>
        <h2>Entrar</h2>

        {params.error && (
          <div className="auth-message auth-message-error">{params.error}</div>
        )}

        <form action={signIn} className="auth-form">
          <label className="form-field">
            <span>E-mail</span>
            <input name="email" type="email" required />
          </label>
          <label className="form-field">
            <span>Senha</span>
            <input name="password" type="password" required />
          </label>
          <button type="submit" className="primary-button">Entrar</button>
        </form>

        <p className="auth-switch">
          Ainda não possui conta? <a href="/cadastro">Criar personagem</a>
        </p>
      </section>
    </div>
  );
}
