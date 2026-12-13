"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import {
  Award,
  Flame,
  Home,
  Loader2,
  RotateCcw,
  Target,
  Trophy,
  Zap,
} from "lucide-react";
import { AppHeader } from "./AppHeader";
import { TimelineBoard } from "./TimelineBoard";
import type { ClientMatchView } from "@/domain/clientView";
import {
  computeLeaderboard,
  computeMatchSummaryStats,
} from "@/domain/gameEngine";
import type { MatchState } from "@/domain/types";
import { saveLastActiveMatchId } from "@/lib/clientSettings";

interface ResultsClientProps {
  matchId: string;
}

export function ResultsClient({ matchId }: ResultsClientProps) {
  const router = useRouter();
  const [match, setMatch] = useState<ClientMatchView | null>(null);
  const [loading, setLoading] = useState(true);
  const [rematching, setRematching] = useState(false);

  useEffect(() => {
    async function load() {
      try {
        const res = await fetch(`/api/matches/${encodeURIComponent(matchId)}`, {
          cache: "no-store",
        });
        if (!res.ok) return;
        const data = (await res.json()) as { match: ClientMatchView };
        setMatch(data.match);
      } finally {
        setLoading(false);
      }
    }
    load();
  }, [matchId]);

  const leaderboard = useMemo(
    () => (match ? computeLeaderboard(match.players) : []),
    [match]
  );

  const stats = useMemo(
    () =>
      match
        ? computeMatchSummaryStats({
            ...match,
            deck: [],
            currentSong: null,
          } as MatchState)
        : null,
    [match]
  );

  async function handleRematch() {
    if (!match) return;
    setRematching(true);
    try {
      const res = await fetch("/api/matches", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          playlistId: match.config.playlistId,
          players: match.players.map((p) => ({
            name: p.name,
            accentColor: p.accentColor,
          })),
          targetSongs: match.config.targetSongs,
          clipDurationSeconds: match.config.clipDurationSeconds,
          gameMode: match.config.gameMode,
          cascadeSteal: match.config.cascadeSteal,
          allowReplay: match.config.allowReplay,
          maxReplaysPerTurn: match.config.maxReplaysPerTurn,
          missPenalty: match.config.missPenalty,
          playbackPreference: match.config.playbackPreference,
        }),
      });
      const data = (await res.json()) as { match?: { id: string } };
      if (res.ok && data.match) {
        saveLastActiveMatchId(data.match.id);
        router.push(`/play/${data.match.id}`);
      }
    } finally {
      setRematching(false);
    }
  }

  if (loading) {
    return (
      <div className="min-h-screen flex flex-col">
        <AppHeader activeNav="results" />
        <div className="flex flex-1 items-center justify-center p-8 text-sm text-[#9aa6b6] gap-2">
          <Loader2 className="h-5 w-5 animate-spin text-[#1ED760]" />
          <span>Calculando clasificación y estadísticas...</span>
        </div>
      </div>
    );
  }

  if (!match || !stats) {
    return (
      <div className="min-h-screen flex flex-col">
        <AppHeader activeNav="results" />
        <div className="flex flex-1 flex-col items-center justify-center gap-4 p-8 text-center">
          <h1 className="font-display text-2xl font-bold text-white">
            Resultados no encontrados
          </h1>
          <Link
            href="/"
            className="rounded-full bg-[#1ED760] px-6 py-2.5 text-sm font-bold text-[#07160C]"
          >
            Volver al inicio
          </Link>
        </div>
      </div>
    );
  }

  const champion = leaderboard[0];

  return (
    <div className="min-h-screen flex flex-col overflow-x-clip">
      <AppHeader activeNav="results" />

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-6 space-y-8">
        {/* Winner Hero Banner */}
        <section className="studio-panel relative overflow-hidden rounded-3xl border-[#F5A623]/35 p-6 sm:p-10 text-center space-y-5">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-[#F5A623]/18 text-[#F5A623]">
            <Trophy className="h-9 w-9" />
          </div>

          <div className="space-y-2">
            <p className="font-mono-num text-xs font-bold uppercase tracking-[0.22em] text-[#F5A623]">
              {match.finishReason === "target_reached"
                ? "¡Meta alcanzada!"
                : match.finishReason === "deck_exhausted"
                  ? "Playlist completada"
                  : "Partida finalizada"}
            </p>
            <h1
              id="results-winner-heading"
              className="font-display text-3xl font-bold tracking-tight text-white sm:text-5xl"
            >
              ¡{champion?.player.name} gana la partida!
            </h1>
            <p className="text-sm text-[#9aa6b6]">
              {champion?.songsPlaced}{" "}
              {champion?.songsPlaced === 1
                ? "canción colocada correctamente"
                : "canciones colocadas correctamente"}{" "}
              · {champion?.player.score}{" "}
              {champion?.player.score === 1 ? "punto" : "puntos"} ·{" "}
              {champion?.accuracyPercent}% de precisión en{" "}
              <strong className="text-white">{match.config.playlistTitle}</strong>
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <button
              type="button"
              id="results-rematch-btn"
              onClick={handleRematch}
              disabled={rematching}
              className="inline-flex items-center gap-2 rounded-full bg-[#1ED760] px-7 py-3.5 text-sm font-bold text-[#07160C] shadow-lg shadow-[#1ED760]/20 hover:bg-[#2ee870] disabled:opacity-50 cursor-pointer"
            >
              {rematching ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <RotateCcw className="h-4 w-4" />
              )}
              <span>Volver a jugar</span>
            </button>

            <Link
              href="/setup"
              className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/[0.05] px-6 py-3.5 text-sm font-bold text-white hover:bg-white/[0.1]"
            >
              <span>Nueva configuración</span>
            </Link>

            <Link
              href="/"
              className="inline-flex items-center gap-2 rounded-full border border-white/10 px-5 py-3.5 text-sm font-semibold text-[#9aa6b6] hover:text-white"
            >
              <Home className="h-4 w-4" />
              <span>Inicio</span>
            </Link>
          </div>
        </section>

        {/* Global Match Statistics */}
        <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="studio-card rounded-2xl p-5 space-y-1">
            <p className="text-xs text-[#8e9bad]">Canciones escuchadas</p>
            <p className="tabular-years text-3xl font-bold text-white">
              {stats.songsHeardCount}
            </p>
            <p className="text-[11px] text-[#1ED760]">
              {stats.totalCorrectPlacements} colocadas · {stats.overallAccuracyPercent}% acierto global
            </p>
          </div>

          <div className="studio-card rounded-2xl p-5 space-y-1">
            <p className="flex items-center gap-1.5 text-xs text-[#8e9bad]">
              <Zap className="h-3.5 w-3.5 text-[#38BDF8]" />
              Robos exitosos
            </p>
            <p className="tabular-years text-3xl font-bold text-[#38BDF8]">
              {stats.totalSteals}
            </p>
            <p className="text-[11px] text-[#8e9bad]">
              En {stats.totalRounds} rondas jugadas
            </p>
          </div>

          <div className="studio-card rounded-2xl p-5 space-y-1">
            <p className="flex items-center gap-1.5 text-xs text-[#8e9bad]">
              <Flame className="h-3.5 w-3.5 text-[#F5A623]" />
              Mejor racha
            </p>
            <p className="tabular-years text-3xl font-bold text-[#F5A623]">
              {stats.longestStreak ? `${stats.longestStreak.streak}` : "0"}
            </p>
            <p className="text-[11px] text-[#8e9bad]">
              {stats.longestStreak
                ? `Lograda por ${stats.longestStreak.playerName}`
                : "Sin racha destacada"}
            </p>
          </div>

          <div className="studio-card rounded-2xl p-5 space-y-1">
            <p className="flex items-center gap-1.5 text-xs text-[#8e9bad]">
              <Target className="h-3.5 w-3.5 text-[#1ED760]" />
              Intervalo más estrecho
            </p>
            <p className="tabular-years text-3xl font-bold text-[#1ED760]">
              {stats.narrowestHit ? `${stats.narrowestHit.spanYears} años` : "—"}
            </p>
            <p className="text-[11px] text-[#8e9bad]">
              {stats.narrowestHit
                ? `Precisión de ${stats.narrowestHit.playerName}`
                : `${stats.decadesCovered.length} décadas recorridas`}
            </p>
          </div>
        </section>

        {/* Ranked Classification Table */}
        <section className="studio-panel rounded-2xl p-5 sm:p-6 space-y-4">
          <div className="flex items-center gap-2">
            <Award className="h-5 w-5 text-[#F5A623]" />
            <h2 className="font-display text-xl font-bold text-white">
              Clasificación final
            </h2>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-white/[0.08] text-xs uppercase tracking-wider text-[#8e9bad]">
                  <th className="pb-3 pr-4">#</th>
                  <th className="pb-3 pr-4">Jugador</th>
                  <th className="pb-3 pr-4">Año inicial</th>
                  <th className="pb-3 pr-4">Puntos</th>
                  <th className="pb-3 pr-4">Acertadas</th>
                  <th className="pb-3 pr-4">Precisión</th>
                  <th className="pb-3 pr-4">Robos</th>
                  <th className="pb-3">Mejor racha</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {leaderboard.map((row) => (
                  <tr key={row.player.id} className="text-[#d2dbe6]">
                    <td className="py-3.5 pr-4 font-mono-num font-bold text-white">
                      {row.rank === 1 ? "1º 🏆" : `${row.rank}º`}
                    </td>
                    <td className="py-3.5 pr-4">
                      <div className="flex items-center gap-2.5">
                        <span
                          className="h-3 w-3 rounded-full shrink-0"
                          style={{ backgroundColor: row.player.accentColor }}
                        />
                        <span className="font-bold text-white">{row.player.name}</span>
                      </div>
                    </td>
                    <td className="py-3.5 pr-4 font-mono-num text-[#F5A623]">
                      {row.player.initialYear}
                    </td>
                    <td className="py-3.5 pr-4 font-mono-num font-bold text-[#1ED760]">
                      {row.player.score}
                    </td>
                    <td className="py-3.5 pr-4 font-mono-num">
                      {row.songsPlaced} / {match.config.targetSongs}
                    </td>
                    <td className="py-3.5 pr-4 font-mono-num">{row.accuracyPercent}%</td>
                    <td className="py-3.5 pr-4 font-mono-num text-[#38BDF8]">
                      {row.player.stealsWon}
                    </td>
                    <td className="py-3.5 font-mono-num">{row.player.bestStreak}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Complete Timelines of Every Player */}
        <section className="space-y-4">
          <h2 className="font-display text-2xl font-bold text-white">
            Líneas del tiempo completas
          </h2>

          <div className="space-y-4">
            {leaderboard.map((row) => (
              <div
                key={row.player.id}
                className="studio-panel rounded-2xl p-5 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span
                      className="h-3.5 w-3.5 rounded-full"
                      style={{ backgroundColor: row.player.accentColor }}
                    />
                    <h3 className="font-display text-lg font-bold text-white">
                      {row.rank}º · {row.player.name}
                    </h3>
                    <span className="font-mono-num rounded bg-white/[0.06] px-2 py-0.5 text-xs text-[#F5A623]">
                      Inicio: {row.player.initialYear}
                    </span>
                  </div>
                  <span className="font-mono-num text-xs text-[#9aa6b6]">
                    {row.songsPlaced}{" "}
                    {row.songsPlaced === 1 ? "canción acertada" : "canciones acertadas"} ·{" "}
                    {row.player.score} {row.player.score === 1 ? "punto" : "puntos"}
                  </span>
                </div>

                <TimelineBoard
                  entries={row.player.timeline}
                  playerAccentColor={row.player.accentColor}
                  interactive={false}
                  compact
                />
              </div>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}
