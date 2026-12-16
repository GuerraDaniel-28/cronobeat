"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  ArrowRight,
  Clock,
  Disc3,
  History,
  Play,
  PlayCircle,
  Settings,
  ShieldCheck,
  Trash2,
  Trophy,
  Users,
} from "lucide-react";
import { AppHeader } from "./AppHeader";
import type { MatchSummaryRow } from "@/db/types";
import { getLastActiveMatchId } from "@/lib/clientSettings";

interface MatchesApiResponse {
  backend: "postgresql" | "sqlite";
  hasServerYouTubeApiKey: boolean;
  matches: MatchSummaryRow[];
}

const DEMO_TIMELINE_YEARS = [1988, 1990, 1992, 1995];
const DEMO_INTERVALS = [
  "Antes de 1988",
  "1988 – 1990",
  "1990 – 1992",
  "1992 – 1995",
  "Después de 1995",
];

export function HomeClient() {
  const [matches, setMatches] = useState<MatchSummaryRow[]>([]);
  const [loadingMatches, setLoadingMatches] = useState(true);
  const [backendName, setBackendName] = useState<string>("sqlite");
  const [selectedDemoSlot, setSelectedDemoSlot] = useState<number>(2);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const res = await fetch("/api/matches", { cache: "no-store" });
        if (!res.ok) return;
        const data = (await res.json()) as MatchesApiResponse;
        if (!active) return;
        setMatches(data.matches ?? []);
        setBackendName(data.backend ?? "sqlite");
      } finally {
        if (active) setLoadingMatches(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, []);

  const lastLocalId = typeof window !== "undefined" ? getLastActiveMatchId() : null;
  const activeMatches = matches.filter((m) => m.status !== "finished");
  const resumeMatch =
    activeMatches.find((m) => m.id === lastLocalId) ?? activeMatches[0] ?? null;

  async function handleDeleteMatch(id: string) {
    await fetch(`/api/matches/${encodeURIComponent(id)}`, { method: "DELETE" });
    setMatches((prev) => prev.filter((m) => m.id !== id));
  }

  return (
    <div className="min-h-screen flex flex-col overflow-x-clip">
      <AppHeader activeNav="home" />

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-6 sm:py-10 lg:py-16">
        {/* Hero Grid */}
        <section className="grid items-center gap-10 lg:grid-cols-12 lg:gap-12">
          <div className="min-w-0 lg:col-span-6 space-y-6">
            <div className="space-y-4">
              <p className="font-mono-num text-xs font-semibold uppercase tracking-[0.22em] text-[#1ED760]">
                YouTube Music · Años originales verificados
              </p>
              <h1 className="font-display text-3xl font-bold tracking-tight text-white sm:text-5xl lg:text-6xl leading-[1.06]">
                Adivina el año. Construye tu línea del tiempo musical.
              </h1>
              <p className="max-w-xl text-base leading-relaxed text-[#9aa6b6] sm:text-lg">
                Cada jugador arranca con un único año de referencia entre 1960 y 2025.
                Escucha canciones reales sin spoilers, colócalas en el intervalo correcto y
                observa cómo cada acierto divide tu línea del tiempo en retos cada vez más
                precisos.
              </p>
            </div>

            {/* Primary Actions (Section 11) */}
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Link
                href="/setup"
                id="home-new-match-btn"
                className="inline-flex items-center gap-2.5 rounded-full bg-[#1ED760] px-6 py-3 text-sm font-bold text-[#07160C] shadow-lg shadow-[#1ED760]/15 transition-all hover:bg-[#2ee870] active:scale-[0.98] sm:px-7 sm:py-3.5 sm:text-base"
              >
                <Play className="h-4 w-4 fill-current" />
                <span>Nueva partida</span>
              </Link>

              <Link
                href="/online"
                id="home-online-btn"
                className="inline-flex items-center gap-2 rounded-full border border-[#38BDF8]/40 bg-[#38BDF8]/12 px-5 py-3 text-sm font-bold text-[#38BDF8] transition-all hover:bg-[#38BDF8]/20 active:scale-[0.98] sm:px-6 sm:py-3.5 sm:text-base"
              >
                <Users className="h-4 w-4 shrink-0" />
                <span>Jugar Online</span>
              </Link>

              {resumeMatch ? (
                <Link
                  href={`/play/${resumeMatch.id}`}
                  id="home-continue-match-btn"
                  className="inline-flex items-center gap-2 rounded-full border border-[#F5A623]/40 bg-[#F5A623]/12 px-5 py-3 text-sm font-bold text-[#F5A623] transition-all hover:bg-[#F5A623]/20 active:scale-[0.98] sm:px-6 sm:py-3.5 sm:text-base"
                >
                  <PlayCircle className="h-4 w-4 shrink-0" />
                  <span>Continuar (Ronda {resumeMatch.roundNumber})</span>
                </Link>
              ) : (
                <button
                  type="button"
                  disabled
                  id="home-continue-disabled-btn"
                  className="inline-flex cursor-not-allowed items-center gap-2 rounded-full border border-white/10 bg-white/[0.03] px-5 py-3 text-sm font-semibold text-[#687587] sm:px-6 sm:py-3.5 sm:text-base"
                >
                  <PlayCircle className="h-4 w-4 shrink-0" />
                  <span>Continuar partida</span>
                </button>
              )}

              <Link
                href="/settings"
                id="home-settings-btn"
                className="inline-flex items-center gap-2 rounded-full border border-white/12 bg-white/[0.04] px-5 py-3 text-sm font-semibold text-[#d2dbe6] transition-colors hover:border-white/25 hover:bg-white/[0.08] hover:text-white sm:py-3.5"
              >
                <Settings className="h-4 w-4 shrink-0" />
                <span>Configuración</span>
              </Link>
            </div>

            {/* Key Capabilities Strip */}
            <div className="grid grid-cols-3 gap-3 pt-4 border-t border-white/[0.08]">
              <div className="min-w-0">
                <p className="tabular-years text-lg font-bold text-white sm:text-2xl">1960–2025</p>
                <p className="text-[11px] sm:text-xs text-[#8e9bad]">Un año inicial por jugador</p>
              </div>
              <div className="min-w-0">
                <p className="tabular-years text-lg font-bold text-[#1ED760] sm:text-2xl">2 a 12</p>
                <p className="text-[11px] sm:text-xs text-[#8e9bad]">Jugadores + robo en cascada</p>
              </div>
              <div className="min-w-0">
                <p className="tabular-years text-lg font-bold text-[#F5A623] sm:text-2xl">100%</p>
                <p className="text-[11px] sm:text-xs text-[#8e9bad]">Años reales verificados</p>
              </div>
            </div>
          </div>

          {/* Right Visual Showcase — Vinyl Deck + Live Interactive Timeline Preview */}
          <div className="min-w-0 lg:col-span-6">
            <div className="studio-panel relative overflow-hidden rounded-3xl p-5 sm:p-7">
              <div className="flex flex-col sm:flex-row items-center gap-5 pb-6 border-b border-white/[0.07]">
                <div className="relative h-32 w-32 shrink-0 overflow-hidden rounded-2xl border border-white/10 shadow-2xl">
                  <img
                    src="/images/mystery-vinyl.jpg"
                    alt="Disco de vinilo CronoBeat"
                    className="h-full w-full object-cover"
                  />
                </div>
                <div className="text-center sm:text-left space-y-2">
                  <span className="font-mono-num inline-block rounded-md bg-white/[0.06] px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider text-[#F5A623]">
                    Mecánica Cronológica Real
                  </span>
                  <h2 className="font-display text-xl font-bold text-white">
                    Cada acierto divide el intervalo
                  </h2>
                  <p className="text-xs leading-relaxed text-[#9aa6b6]">
                    Con 3 canciones acertadas sobre tu año base, ya tienes{" "}
                    <strong className="text-white">5 posibles posiciones</strong>. Prueba a
                    seleccionar un intervalo abajo:
                  </p>
                </div>
              </div>

              {/* Interactive Timeline Demonstration */}
              <div className="pt-5 space-y-4">
                <div className="flex items-center justify-between text-xs text-[#8e9bad]">
                  <span>Ejemplo de línea del tiempo (3 aciertos + año inicial)</span>
                  <span className="font-mono-num text-[#1ED760]">
                    {DEMO_INTERVALS[selectedDemoSlot]}
                  </span>
                </div>

                <div className="flex items-center gap-1.5 overflow-x-auto pb-2 timeline-scroll">
                  {DEMO_INTERVALS.map((slotLabel, idx) => (
                    <div key={slotLabel} className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => setSelectedDemoSlot(idx)}
                        className={`rounded-xl px-2.5 py-2 text-[11px] font-semibold transition-all cursor-pointer ${
                          selectedDemoSlot === idx
                            ? "bg-[#1ED760] text-[#07160C] shadow-md shadow-[#1ED760]/25 scale-[1.03]"
                            : "bg-white/[0.05] text-[#9aa6b6] hover:bg-white/[0.1] hover:text-white"
                        }`}
                      >
                        {idx === 0
                          ? "< 1988"
                          : idx === DEMO_INTERVALS.length - 1
                            ? "> 1995"
                            : `${DEMO_TIMELINE_YEARS[idx - 1]}–${DEMO_TIMELINE_YEARS[idx]}`}
                      </button>

                      {idx < DEMO_TIMELINE_YEARS.length && (
                        <div
                          className={`flex flex-col items-center justify-center rounded-xl px-3 py-2.5 border ${
                            idx === DEMO_TIMELINE_YEARS.length - 1
                              ? "border-[#F5A623]/35 bg-[#F5A623]/10 text-[#F5A623]"
                              : "border-white/10 bg-[#171d26] text-white"
                          }`}
                        >
                          <span className="tabular-years text-sm font-bold leading-none">
                            {DEMO_TIMELINE_YEARS[idx]}
                          </span>
                          <span className="mt-1 text-[9px] uppercase tracking-wider opacity-75">
                            {idx === DEMO_TIMELINE_YEARS.length - 1 ? "Inicial" : "Canción"}
                          </span>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* How It Works — 3 Focused Pillars */}
        <section className="mt-14 grid gap-4 md:grid-cols-3">
          <article className="studio-card rounded-2xl p-6 space-y-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#F5A623]/15 text-[#F5A623]">
              <Disc3 className="h-5 w-5" />
            </div>
            <h2 className="font-display text-lg font-bold text-white">
              Un solo año de referencia
            </h2>
            <p className="text-sm leading-relaxed text-[#9aa6b6]">
              Nadie empieza con rangos ni pistas extra. Cada jugador recibe un único año
              aleatorio (por ejemplo, 1995) y decide si cada nueva canción salió antes o
              después.
            </p>
          </article>

          <article className="studio-card rounded-2xl p-6 space-y-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#1ED760]/15 text-[#1ED760]">
              <Users className="h-5 w-5" />
            </div>
            <h2 className="font-display text-lg font-bold text-white">
              Turnos rotativos y robo en cascada
            </h2>
            <p className="text-sm leading-relaxed text-[#9aa6b6]">
              Si el jugador activo falla, la misma canción pasa sin spoilers al jugador 2,
              luego al 3 y así sucesivamente hasta que alguien la robe o todos fallen.
            </p>
          </article>

          <article className="studio-card rounded-2xl p-6 space-y-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#38BDF8]/15 text-[#38BDF8]">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <h2 className="font-display text-lg font-bold text-white">
              YouTube Music + Años reales
            </h2>
            <p className="text-sm leading-relaxed text-[#9aa6b6]">
              Importa enlaces reales de playlists de YouTube Music. Verificamos el año
              original en MusicBrainz e iTunes, ignorando remasterizaciones y fechas de
              videoclip.
            </p>
          </article>
        </section>

        {/* Saved Matches / Continue History */}
        <section className="mt-14 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <History className="h-5 w-5 text-[#1ED760]" />
              <h2 className="font-display text-xl font-bold text-white">
                Partidas guardadas
              </h2>
            </div>
            <span className="font-mono-num text-xs text-[#687587]">
              Base de datos: {backendName === "postgresql" ? "PostgreSQL / Supabase" : "SQLite local"}
            </span>
          </div>

          {loadingMatches ? (
            <div className="studio-panel rounded-2xl p-8 text-center text-sm text-[#8e9bad]">
              Cargando partidas guardadas...
            </div>
          ) : matches.length === 0 ? (
            <div className="studio-panel rounded-2xl p-8 flex flex-col sm:flex-row items-center justify-between gap-4">
              <div>
                <p className="font-semibold text-white">Aún no hay partidas guardadas</p>
                <p className="text-sm text-[#8e9bad]">
                  Crea tu primera partida con amigos: el progreso se guarda automáticamente en
                  cada turno.
                </p>
              </div>
              <Link
                href="/setup"
                className="inline-flex items-center gap-2 rounded-full bg-white/10 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-white/15"
              >
                <span>Configurar partida</span>
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {matches.map((match) => {
                const isFinished = match.status === "finished";
                const winner = match.players.find((p) => p.id === match.winnerPlayerId);
                return (
                  <div
                    key={match.id}
                    className="studio-card flex flex-col justify-between gap-4 rounded-2xl p-5"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <span
                            className={`rounded-md px-2 py-0.5 text-[11px] font-bold uppercase tracking-wider ${
                              isFinished
                                ? "bg-[#F5A623]/15 text-[#F5A623]"
                                : "bg-[#1ED760]/15 text-[#1ED760]"
                            }`}
                          >
                            {isFinished ? "Finalizada" : `En curso · Ronda ${match.roundNumber}`}
                          </span>
                          <span className="font-mono-num text-xs text-[#687587]">
                            Sala {match.roomCode}
                          </span>
                        </div>
                        <h3 className="font-display text-base font-bold text-white">
                          {match.playlistTitle}
                        </h3>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleDeleteMatch(match.id)}
                        aria-label="Eliminar partida"
                        className="rounded-lg p-1.5 text-[#687587] transition-colors hover:bg-white/[0.06] hover:text-[#FF525E]"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      {match.players.map((p) => (
                        <span
                          key={p.id}
                          className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.05] px-3 py-1 text-xs text-[#d2dbe6]"
                        >
                          <span
                            className="h-2 w-2 rounded-full"
                            style={{ backgroundColor: p.accentColor }}
                          />
                          <span className="font-medium">{p.name}</span>
                          <span className="font-mono-num font-bold text-white">
                            {p.score}/{match.targetSongs}
                          </span>
                        </span>
                      ))}
                    </div>

                    <div className="flex items-center justify-between pt-2 border-t border-white/[0.07]">
                      <div className="flex items-center gap-3 text-xs text-[#8e9bad]">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="h-3.5 w-3.5" />
                          {match.songsHeardCount} escuchadas
                        </span>
                        {winner && (
                          <span className="inline-flex items-center gap-1 text-[#F5A623] font-semibold">
                            <Trophy className="h-3.5 w-3.5" />
                            Ganó {winner.name}
                          </span>
                        )}
                      </div>

                      <Link
                        href={isFinished ? `/results/${match.id}` : `/play/${match.id}`}
                        className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-4 py-1.5 text-xs font-bold text-white transition-colors hover:bg-[#1ED760] hover:text-[#07160C]"
                      >
                        <span>{isFinished ? "Ver resultados" : "Reanudar"}</span>
                        <ArrowRight className="h-3.5 w-3.5" />
                      </Link>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
