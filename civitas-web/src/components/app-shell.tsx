"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const navigation = [
  { label: "Painel", href: "/" },
  { label: "Governo", href: "/governo" },
  { label: "Calendário", href: "/calendario" },
  { label: "Diário Oficial", href: "/diario-oficial" },
  { label: "Eleições", href: "/eleicoes" },
  { label: "Partidos", href: "/partidos" },
  { label: "Vida", href: "/vida" },
  { label: "UapApp", href: "/uapapp" },
  { label: "Blue", href: "/social" },
];

export default function AppShell({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();

  return (
    <div className="app-frame">
      <header className="site-header">
        <div className="site-header-inner">
          <Link href="/" className="brand-mark" aria-label="CIVITAS início">
            <span className="brand-symbol">C</span>
            <span className="brand-name">
              CIVITAS
              <small>REPÚBLICA · 1990</small>
            </span>
          </Link>

          <nav className="top-navigation" aria-label="Navegação principal">
            {navigation.map((item) => {
              const active =
                item.href === "/"
                  ? pathname === "/"
                  : pathname === item.href ||
                    pathname.startsWith(`${item.href}/`);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`top-nav-link ${active ? "top-nav-link-active" : ""}`}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>

          <div className="site-actions">
            <span className="season-status">
              <i />
              TEMPORADA 01
            </span>
            <Link className="account-link" href="/login">
              Minha conta
            </Link>
          </div>
        </div>
      </header>

      <main className="main-content">{children}</main>

      <footer className="app-footer">
        <span>CIVITAS</span>
        <span>Simulação política da República Federativa do Brasil</span>
        <span>15 MAR 1990 · HISTÓRIA ALTERNATIVA</span>
      </footer>
    </div>
  );
}
