"use client";

import Link from "next/link";
import { Disc3, Globe, PlusCircle, Settings } from "lucide-react";

interface AppHeaderProps {
  activeNav?: "home" | "setup" | "online" | "play" | "settings" | "results";
  rightSlot?: React.ReactNode;
}

export function AppHeader({ activeNav = "home", rightSlot }: AppHeaderProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-white/[0.08] bg-[#090b0e]/92 pt-[env(safe-area-inset-top)] backdrop-blur-md">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-2.5 px-3.5 py-3 sm:gap-4 sm:px-6 sm:py-3.5">
        <Link
          href="/"
          id="nav-brand-logo"
          className="group flex min-w-0 items-center gap-2 text-white transition-opacity hover:opacity-90 sm:gap-2.5"
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#1ED760] text-[#07160C] shadow-md shadow-[#1ED760]/15 transition-transform group-hover:rotate-12 sm:h-9 sm:w-9">
            <Disc3 className="h-5 w-5" strokeWidth={2.4} />
          </span>
          <div className="min-w-0 leading-tight">
            <span className="font-display block truncate text-base font-bold tracking-tight sm:text-lg">
              CRONOBEAT
            </span>
            <span className="hidden text-[10px] font-semibold uppercase tracking-[0.18em] text-[#9aa6b6] sm:block">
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
              className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-[#38BDF8]/45 bg-[#38BDF8]/15 px-3.5 py-2 text-xs font-extrabold text-[#5ccbfa] transition-colors hover:bg-[#38BDF8]/25 sm:text-sm"
            >
              <Globe className="h-4 w-4 shrink-0" />
              <span>Online</span>
            </Link>
          )}

          {activeNav !== "setup" && (
            <Link
              href="/setup"
              id="nav-new-match"
              className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-[#1ED760] px-3.5 py-2 text-xs font-extrabold text-[#07160C] transition-all hover:bg-[#2ee870] active:scale-[0.98] sm:px-4 sm:text-sm"
            >
              <PlusCircle className="h-4 w-4 shrink-0" />
              <span className="hidden sm:inline">Nueva partida</span>
              <span className="inline sm:hidden">Local</span>
            </Link>
          )}

          {activeNav !== "settings" && (
            <Link
              href="/settings"
              id="nav-settings"
              aria-label="Configuración"
              className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-white/20 bg-white/[0.08] text-white transition-colors hover:border-white/35 hover:bg-white/[0.15]"
            >
              <Settings className="h-4.5 w-4.5" />
            </Link>
          )}
        </nav>
      </div>
    </header>
  );
}
