import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/utils/supabase/server";

export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("code");
  const requestedNext = request.nextUrl.searchParams.get("next");
  const requestedDestination = new URL(
    requestedNext?.startsWith("/") ? requestedNext : "/personagem",
    request.url
  );
  const next =
    requestedDestination.origin === request.nextUrl.origin
      ? requestedDestination
      : new URL("/personagem", request.url);

  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) {
      return NextResponse.redirect(
        new URL(`/login?error=${encodeURIComponent("Não foi possível confirmar o e-mail. Solicite um novo link.")}`, request.url)
      );
    }
  } else {
    return NextResponse.redirect(
      new URL("/login?error=Link+de+confirma%C3%A7%C3%A3o+inv%C3%A1lido", request.url)
    );
  }

  return NextResponse.redirect(new URL(next, request.url));
}
