"use client";

import Link from "next/link";
import { Disc3, Globe, PlusCircle, Settings } from "lucide-react";

interface AppHeaderProps {
  activeNav?: "home" | "setup" | "online" | "play" | "settings" | "results";
  rightSlot?: React.ReactNode;
}

export function AppHeader({ activeNav = "home", rightSlot }: AppHeaderProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-white/[0.07] bg-[#090b0e]/85 backdrop-blur-md">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3.5 sm:px-6">
        <Link
          href="/"
          id="nav-brand-logo"
          className="group flex items-center gap-2.5 text-white transition-opacity hover:opacity-90"
        >
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#1ED760] text-[#07160C] shadow-md shadow-[#1ED760]/15 transition-transform group-hover:rotate-12">
            <Disc3 className="h-5 w-5" strokeWidth={2.4} />
          </span>
          <div className="leading-tight">
            <span className="font-display block text-lg font-bold tracking-tight">
              CRONOBEAT
            </span>
            <span className="block text-[10px] font-semibold uppercase tracking-[0.18em] text-[#8e9bad]">
              Timeline Musical
            </span>
          </div>
        </Link>

        <nav className="flex shrink-0 items-center gap-2" aria-label="Navegación principal">
          {rightSlot}

          {activeNav !== "online" && (
            <Link
              href="/online"
              id="nav-online"
              className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-[#38BDF8]/35 bg-[#38BDF8]/12 px-3 py-2 text-xs font-bold text-[#38BDF8] transition-colors hover:bg-[#38BDF8]/20 sm:px-3.5 sm:text-sm"
            >
              <Globe className="h-4 w-4 shrink-0" />
              <span>Online</span>
            </Link>
          )}

          {activeNav !== "setup" && (
            <Link
              href="/setup"
              id="nav-new-match"
              className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-[#1ED760] px-3.5 py-2 text-xs font-bold text-[#07160C] transition-all hover:bg-[#2ee870] active:scale-[0.98] sm:px-4 sm:text-sm"
            >
              <PlusCircle className="h-4 w-4 shrink-0" />
              <span className="hidden xs:inline sm:inline">Nueva partida</span>
              <span className="inline sm:hidden">Jugar</span>
            </Link>
          )}

          {activeNav !== "settings" && (
            <Link
              href="/settings"
              id="nav-settings"
              aria-label="Configuración"
              className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-white/10 bg-white/[0.04] text-[#b4c0cf] transition-colors hover:border-white/20 hover:bg-white/[0.08] hover:text-white"
            >
              <Settings className="h-4 w-4" />
            </Link>
          )}
        </nav>
      </div>
    </header>
  );
}
