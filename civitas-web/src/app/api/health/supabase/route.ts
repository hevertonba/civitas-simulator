
import { NextResponse } from "next/server";
import { createClient } from "@/utils/supabase/server";

export async function GET() {
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("public_profiles")
    .select("id, display_name, platform_role")
    .limit(10);

  if (error) {
    return NextResponse.json(
      {
        connected: false,
        message: "Erro ao consultar os perfis públicos.",
        error: error.message,
      },
      { status: 500 }
    );
  }

  return NextResponse.json({
    connected: true,
    message: "Conexão com o Supabase estabelecida.",
    publicProfiles: data,
    total: data.length,
  });
}
