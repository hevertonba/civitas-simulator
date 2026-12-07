type SupabaseQueryError = {
  code?: string;
  message: string;
};

export function explainSupabaseQueryError(
  table: string,
  error: SupabaseQueryError
) {
  if (error.code === "42P01" || error.code === "PGRST205") {
    return `A tabela ${table} não foi encontrada no schema público do Supabase. Confira se as migrações do módulo foram aplicadas.`;
  }

  if (error.code === "42501") {
    return `A tabela ${table} existe, mas o papel authenticated não tem o privilégio SQL necessário. Aplique as migrações de privilégios do CIVITAS; as políticas RLS continuam protegendo os dados.`;
  }

  return `Falha ao consultar ${table} no Supabase (${error.code ?? "sem código"}): ${error.message}`;
}
