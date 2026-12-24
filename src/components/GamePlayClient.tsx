"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  Check,
  Clock,
  Disc3,
  Eye,
  Flag,
  Globe,
  History,
  Loader2,
  Music,
  ShieldAlert,
  ShieldCheck,
  Trophy,
  X,
  Zap,
} from "lucide-react";
import { AppHeader } from "./AppHeader";
import { BlindMusicPlayer } from "./BlindMusicPlayer";
import { RevealModal } from "./RevealModal";
import { TimelineBoard } from "./TimelineBoard";
import type { ClientMatchView } from "@/domain/clientView";
import { computeLeaderboard } from "@/domain/gameEngine";
import { countPlacedSongs, getAvailableIntervals } from "@/domain/timeline";
import type { TimelineInterval } from "@/domain/types";
import {
  getMatchSnapshot,
  getOrCreateDeviceSessionId,
  saveLastActiveMatchId,
  saveMatchSnapshot,
} from "@/lib/clientSettings";

interface GamePlayClientProps {
  matchId: string;
}

export function GamePlayClient({ matchId }: GamePlayClientProps) {
  const router = useRouter();
  const [match, setMatch] = useState<ClientMatchView | null>(null);
  const [loading, setLoading] = useState(true);
  const [actionBusy, setActionBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deviceSessionId, setDeviceSessionId] = useState<string>("");

  const [selectedInterval, setSelectedInterval] = useState<TimelineInterval | null>(null);
  const [showHistoryDrawer, setShowHistoryDrawer] = useState(false);
  const [inspectPlayerId, setInspectPlayerId] = useState<string | null>(null);
  const [confirmEndEarly, setConfirmEndEarly] = useState(false);

  const actionBusyRef = useRef(false);
  const pollAbortRef = useRef<AbortController | null>(null);
  const latestUpdatedAtRef = useRef<string>("");

  useEffect(() => {
    setDeviceSessionId(getOrCreateDeviceSessionId());
  }, []);

  const fetchMatch = useCallback(
    async (options?: { isPoll?: boolean }) => {
      const isPoll = options?.isPoll === true;
      if (isPoll && actionBusyRef.current) return;

      let controller: AbortController | null = null;
      if (isPoll) {
        pollAbortRef.current?.abort();
        controller = new AbortController();
        pollAbortRef.current = controller;
      }

      try {
        let res = await fetch(`/api/matches/${encodeURIComponent(matchId)}`, {
          cache: "no-store",
          signal: controller?.signal,
        });

        // Serverless cold-start recovery: if another Vercel instance returns 404, rehydrate it transparently!
        if (res.status === 404) {
          const snapshot = getMatchSnapshot(matchId);
          if (snapshot) {
            res = await fetch(`/api/matches/${encodeURIComponent(matchId)}`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ matchSnapshot: snapshot }),
              signal: controller?.signal,
            });
          }
        }

        if (!res.ok) {
          if (!isPoll) {
            setError("No se encontró esta partida o fue eliminada.");
          }
          return;
        }
        const data = (await res.json()) as {
          match: ClientMatchView;
          matchSnapshot?: string;
        };
        // Discard stale poll responses so clicks never get overwritten or reverted
        if (isPoll && actionBusyRef.current) return;
        if (
          isPoll &&
          latestUpdatedAtRef.current &&
          data.match.updatedAt < latestUpdatedAtRef.current
        ) {
          return;
        }

        latestUpdatedAtRef.current = data.match.updatedAt;
        if (data.matchSnapshot) {
          saveMatchSnapshot(data.match.id, data.matchSnapshot);
        }
        setMatch((prev) => {
          if (
            isPoll &&
            prev &&
            prev.updatedAt === data.match.updatedAt &&
            prev.status === data.match.status &&
            prev.roundNumber === data.match.roundNumber &&
            prev.activePlayerIndex === data.match.activePlayerIndex
          ) {
            return prev;
          }
          return data.match;
        });

        if (!isPoll) {
          saveLastActiveMatchId(data.match.id);
        }
        if (data.match.status === "finished") {
          router.replace(`/results/${data.match.id}`);
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        if (!isPoll) {
          setError("Error de conexión al cargar la partida.");
        }
      } finally {
        if (!isPoll) {
          setLoading(false);
        }
      }
    },
    [matchId, router]
  );

  useEffect(() => {
    fetchMatch({ isPoll: false });
  }, [fetchMatch]);

  const isOnlineMatch = match?.multiplayerMode === "online_realtime";
  const isFinished = match?.status === "finished";

  // Stable live multi-device synchronization every 2s for online rooms
  useEffect(() => {
    if (!isOnlineMatch || isFinished) return;
    const timer = setInterval(() => {
      fetchMatch({ isPoll: true });
    }, 2000);
    return () => {
      clearInterval(timer);
      pollAbortRef.current?.abort();
    };
  }, [matchId, isOnlineMatch, isFinished, fetchMatch]);

  const dispatchAction = useCallback(
    async (
      payload: Record<string, unknown>
    ): Promise<{ match: ClientMatchView; replayAllowed?: boolean } | null> => {
      if (actionBusyRef.current) return null;
      actionBusyRef.current = true;
      pollAbortRef.current?.abort();
      setActionBusy(true);
      setError(null);
      try {
        const res = await fetch(
          `/api/matches/${encodeURIComponent(matchId)}/action`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              ...payload,
              deviceSessionId: deviceSessionId || getOrCreateDeviceSessionId(),
              matchSnapshot: getMatchSnapshot(matchId) || undefined,
            }),
          }
        );
        const data = (await res.json()) as {
          match?: ClientMatchView;
          matchSnapshot?: string;
          replayAllowed?: boolean;
          error?: string;
        };
        if (!res.ok || !data.match) {
          setError(data.error || "No se pudo ejecutar la acción.");
          return null;
        }
        latestUpdatedAtRef.current = data.match.updatedAt;
        if (data.matchSnapshot) {
          saveMatchSnapshot(data.match.id, data.matchSnapshot);
        }
        setMatch(data.match);
        setSelectedInterval(null);
        setInspectPlayerId(null);

        if (data.match.status === "finished") {
          router.push(`/results/${data.match.id}`);
        }
        return { match: data.match, replayAllowed: data.replayAllowed };
      } catch {
        setError("Error de red al guardar el turno.");
        return null;
      } finally {
        actionBusyRef.current = false;
        setActionBusy(false);
      }
    },
    [matchId, router, deviceSessionId]
  );

  const activePlayer = match ? match.players[match.activePlayerIndex] : null;
  const ownerPlayer = match ? match.players[match.ownerPlayerIndex] : null;
  const isStealTurn =
    match !== null && match.activePlayerIndex !== match.ownerPlayerIndex;
  const canControlActiveTurn =
    !isOnlineMatch ||
    !activePlayer?.deviceSessionId ||
    activePlayer.deviceSessionId === deviceSessionId;

  const activeIntervals = useMemo(
    () => (activePlayer ? getAvailableIntervals(activePlayer.timeline) : []),
    [activePlayer]
  );

  const leaderboard = useMemo(
    () => (match ? computeLeaderboard(match.players) : []),
    [match]
  );

  const handleConfirmPlacement = useCallback(async () => {
    if (!selectedInterval || !activePlayer || actionBusy) return;
    await dispatchAction({
      type: "SUBMIT_PLACEMENT",
      intervalIndex: selectedInterval.index,
      playerId: activePlayer.id,
    });
  }, [selectedInterval, activePlayer, actionBusy, dispatchAction]);

  // Keyboard shortcuts for snappy desktop play (Left/Right select interval, Enter confirms)
  useEffect(() => {
    if (!match || match.status !== "playing" || activeIntervals.length === 0) return;

    function onKeyDown(e: KeyboardEvent) {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
        return;
      }
      if (e.key === "ArrowRight") {
        e.preventDefault();
        setSelectedInterval((prev) => {
          const nextIdx =
            prev === null ? 0 : Math.min(activeIntervals.length - 1, prev.index + 1);
          return activeIntervals[nextIdx];
        });
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        setSelectedInterval((prev) => {
          const nextIdx =
            prev === null
              ? activeIntervals.length - 1
              : Math.max(0, prev.index - 1);
          return activeIntervals[nextIdx];
        });
      } else if (e.key === "Enter" && selectedInterval && !actionBusy) {
        e.preventDefault();
        handleConfirmPlacement();
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [match, activeIntervals, selectedInterval, actionBusy, handleConfirmPlacement]);

  const handleReplayTriggered = useCallback(async (): Promise<boolean> => {
    const res = await dispatchAction({
      type: "REGISTER_REPLAY",
      playerId: activePlayer?.id,
    });
    return res?.replayAllowed !== false;
  }, [dispatchAction, activePlayer]);

  const handleSkipUnplayable = useCallback(
    async (reason?: string) => {
      await dispatchAction({ type: "SKIP_UNPLAYABLE_SONG", reason });
    },
    [dispatchAction]
  );

  if (loading) {
    return (
      <div className="min-h-screen flex flex-col">
        <AppHeader activeNav="play" />
        <div className="flex flex-1 items-center justify-center p-8 text-sm text-[#9aa6b6] gap-2.5">
          <Loader2 className="h-5 w-5 animate-spin text-[#1ED760]" />
          <span>Verificando pista con IA y cargando partida...</span>
        </div>
      </div>
    );
  }

  if (!match || !activePlayer || !ownerPlayer) {
    return (
      <div className="min-h-screen flex flex-col">
        <AppHeader activeNav="play" />
        <div className="mx-auto max-w-lg flex-1 flex flex-col items-center justify-center p-6 text-center space-y-4">
          <ShieldAlert className="h-10 w-10 text-[#FF525E]" />
          <h1 className="font-display text-2xl font-bold text-white">
            Partida no disponible
          </h1>
          <p className="text-sm text-[#9aa6b6]">
            {error || "No pudimos cargar los datos de esta partida."}
          </p>
          <Link
            href="/setup"
            className="rounded-full bg-[#1ED760] px-6 py-2.5 text-sm font-bold text-[#07160C]"
          >
            Crear nueva partida
          </Link>
        </div>
      </div>
    );
  }

  const winnerPlayer = match.winnerPlayerId
    ? match.players.find((p) => p.id === match.winnerPlayerId)
    : undefined;

  const inspectedPlayer = inspectPlayerId
    ? match.players.find((p) => p.id === inspectPlayerId) ?? null
    : null;

  const respondingRevealPlayer = match.lastReveal
    ? match.players.find((p) => p.id === match.lastReveal!.respondingPlayerId) ??
      activePlayer
    : activePlayer;

  return (
    <div className="min-h-screen flex flex-col overflow-x-clip">
      <AppHeader
        activeNav="play"
        rightSlot={
          <div className="flex items-center gap-2">
            <button
              type="button"
              id="play-history-toggle-btn"
              onClick={() => setShowHistoryDrawer((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-full border border-white/12 bg-white/[0.04] px-3.5 py-2 text-xs font-semibold text-[#d2dbe6] hover:bg-white/[0.1] hover:text-white cursor-pointer"
            >
              <History className="h-3.5 w-3.5 text-[#1ED760]" />
              <span className="hidden sm:inline">Historial</span>
              <span className="font-mono-num rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-bold">
                {match.discoveredHistory.length}
              </span>
            </button>
            <button
              type="button"
              id="play-end-early-btn"
              onClick={() => setConfirmEndEarly(true)}
              className="inline-flex items-center gap-1.5 rounded-full border border-white/12 bg-white/[0.04] px-3 py-2 text-xs font-semibold text-[#9aa6b6] hover:border-[#FF525E]/40 hover:text-[#FF525E] cursor-pointer"
            >
              <Flag className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Finalizar</span>
            </button>
          </div>
        }
      />

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-5 pb-28 sm:px-6 sm:pb-6 space-y-5">
        {/* Top Match Metadata Strip */}
        <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/[0.07] bg-[#10141b]/90 px-4 py-3 text-xs">
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-1.5 font-semibold text-white">
              <Music className="h-4 w-4 text-[#1ED760]" />
              {match.config.playlistTitle}
            </span>
            <span className="text-[#4a5568]">|</span>
            <span className="font-mono-num text-[#9aa6b6]">
              Ronda <strong className="text-white">{match.roundNumber}</strong>
            </span>
            <span className="text-[#4a5568]">|</span>
            <span
              id="songs-heard-counter"
              className="inline-flex items-center gap-1 font-mono-num text-[#9aa6b6]"
            >
              <Clock className="h-3.5 w-3.5 text-[#F5A623]" />
              Canciones escuchadas:{" "}
              <strong className="text-white">{match.songsHeardCount}</strong>
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-3 font-mono-num text-[11px] text-[#8e9bad]">
            <span className="inline-flex items-center gap-1 text-[#1ED760]">
              <ShieldCheck className="h-3.5 w-3.5" />
              Filtro IA activo
            </span>
            {match.totalDiscardedCount > 0 && (
              <>
                <span>·</span>
                <span id="ai-discarded-counter" className="text-[#38BDF8]">
                  Descartadas por IA: {match.totalDiscardedCount}
                </span>
              </>
            )}
            <span>·</span>
            <span>Meta: {match.config.targetSongs} canciones</span>
            <span>·</span>
            <span>Restantes: {match.remainingDeckCount}</span>
            <span>·</span>
            <span className="rounded bg-white/[0.06] px-2 py-0.5 text-white">
              Sala {match.roomCode}
            </span>
          </div>
        </section>

        {error && (
          <div className="rounded-xl border border-[#FF525E]/35 bg-[#FF525E]/10 px-4 py-3 text-xs font-medium text-[#ff9ca3]">
            {error}
          </div>
        )}

        {/* Active Turn Banner + Compact Scoreboard Strip */}
        <section className="grid gap-4 lg:grid-cols-12">
          {/* Active Player Card */}
          <div
            className={`studio-panel min-w-0 rounded-2xl p-4 sm:p-5 lg:col-span-5 flex items-center justify-between gap-4 ${
              isStealTurn ? "border-[#38BDF8]/45" : ""
            }`}
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <div
                className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl font-display text-lg font-bold text-[#07160C] shadow-lg"
                style={{ backgroundColor: activePlayer.accentColor }}
              >
                {activePlayer.name.slice(0, 2).toUpperCase()}
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  {isStealTurn ? (
                    <span className="inline-flex items-center gap-1 rounded-md bg-[#38BDF8]/18 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#38BDF8]">
                      <Zap className="h-3 w-3" />
                      Oportunidad de robo
                    </span>
                  ) : (
                    <span className="text-[11px] font-bold uppercase tracking-wider text-[#1ED760]">
                      Turno activo
                    </span>
                  )}
                </div>
                <h1
                  id="active-player-name"
                  className="font-display truncate text-2xl font-bold text-white leading-tight"
                >
                  {activePlayer.name}
                </h1>
                <p className="text-xs text-[#9aa6b6]">
                  Año inicial:{" "}
                  <strong className="font-mono-num text-[#F5A623]">
                    {activePlayer.initialYear}
                  </strong>{" "}
                  · {countPlacedSongs(activePlayer.timeline)} de{" "}
                  {match.config.targetSongs} acertadas
                </p>
              </div>
            </div>

            <div className="text-right shrink-0">
              <p className="tabular-years text-3xl font-bold text-white leading-none">
                {activePlayer.score}
              </p>
              <p className="mt-1 text-[10px] font-semibold uppercase tracking-wider text-[#8e9bad]">
                {activePlayer.score === 1 ? "Punto" : "Puntos"}
              </p>
            </div>
          </div>

          {/* Live Scoreboard & Turn Order Strip */}
          <div className="studio-panel min-w-0 rounded-2xl p-4 lg:col-span-7 flex flex-col justify-center">
            <div className="mb-2 flex items-center justify-between text-[11px] text-[#8e9bad]">
              <span className="font-semibold uppercase tracking-wider flex items-center gap-1.5">
                <Trophy className="h-3.5 w-3.5 text-[#F5A623]" />
                Marcador en vivo (toca un jugador para ver su línea)
              </span>
              <span className="font-mono-num">
                Turno base: {ownerPlayer.name}
              </span>
            </div>

            <div className="flex gap-2 overflow-x-auto pb-1 timeline-scroll">
              {match.players.map((p, idx) => {
                const isActive = idx === match.activePlayerIndex;
                const isInspected = inspectPlayerId === p.id;
                const placed = countPlacedSongs(p.timeline);
                const rank = leaderboard.find((l) => l.player.id === p.id)?.rank ?? idx + 1;

                return (
                  <button
                    key={p.id}
                    type="button"
                    id={`scoreboard-player-${idx + 1}`}
                    onClick={() =>
                      setInspectPlayerId((cur) => (cur === p.id ? null : p.id))
                    }
                    className={`flex shrink-0 items-center gap-2.5 rounded-xl border px-3 py-2 text-left transition-all cursor-pointer ${
                      isActive
                        ? "border-[#1ED760]/60 bg-[#1ED760]/12"
                        : isInspected
                          ? "border-[#F5A623]/60 bg-[#F5A623]/10"
                          : "border-white/10 bg-[#10141a] hover:border-white/25"
                    }`}
                  >
                    <span
                      className="h-2.5 w-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: p.accentColor }}
                    />
                    <div>
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-bold text-white">{p.name}</span>
                        {rank === 1 && placed > 0 && (
                          <span className="text-[10px] text-[#F5A623]">★</span>
                        )}
                      </div>
                      <p className="font-mono-num text-[11px] text-[#9aa6b6]">
                        <strong className="text-white">{p.score}</strong>{" "}
                        {p.score === 1 ? "pt" : "pts"} · {placed}/{match.config.targetSongs}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* Optional Other-Player Timeline Inspector */}
        {inspectedPlayer && inspectedPlayer.id !== activePlayer.id && (
          <section className="studio-card rounded-2xl p-4 space-y-3 border-[#F5A623]/30">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-bold text-[#F5A623]">
                <Eye className="h-4 w-4" />
                <span>
                  Vista de la línea del tiempo de {inspectedPlayer.name} (solo lectura)
                </span>
              </div>
              <button
                type="button"
                onClick={() => setInspectPlayerId(null)}
                className="rounded-lg p-1 text-[#9aa6b6] hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <TimelineBoard
              entries={inspectedPlayer.timeline}
              playerAccentColor={inspectedPlayer.accentColor}
              interactive={false}
              compact
            />
          </section>
        )}

        {/* STATE 1: SPOILER-FREE CASCADE STEAL HANDOFF */}
        {match.status === "awaiting_steal" && match.pendingSteal && (
          <section
            id="steal-handoff-banner"
            className="studio-panel animate-modal-enter rounded-3xl border-[#38BDF8]/40 p-6 sm:p-8 text-center space-y-5"
          >
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#38BDF8]/18 text-[#38BDF8]">
              <Zap className="h-7 w-7" />
            </div>

            <div className="space-y-2 max-w-xl mx-auto">
              <p className="font-mono-num text-xs font-bold uppercase tracking-[0.2em] text-[#38BDF8]">
                Robo en cascada · Intento {match.pendingSteal.attemptNumber} de{" "}
                {match.pendingSteal.totalPlayers}
              </p>
              <h2 className="font-display text-2xl font-bold text-white sm:text-3xl">
                ¡{match.pendingSteal.failedPlayerName} falló! Turno de robo para{" "}
                <span className="text-[#38BDF8]">{match.pendingSteal.nextPlayerName}</span>
              </h2>
              <p className="text-sm text-[#9aa6b6]">
                {match.pendingSteal.failedPlayerName} colocó la pista en{" "}
                <strong className="text-white">
                  &ldquo;{match.pendingSteal.failedIntervalLabel}&rdquo;
                </strong>{" "}
                y no era correcto. Mantenemos la canción oculta para que{" "}
                <strong className="text-white">{match.pendingSteal.nextPlayerName}</strong>{" "}
                intente ubicarla en su propia línea del tiempo.
              </p>
            </div>

            <button
              type="button"
              id="steal-begin-turn-btn"
              disabled={actionBusy}
              onClick={() => dispatchAction({ type: "BEGIN_STEAL_TURN" })}
              className="inline-flex items-center gap-2 rounded-full bg-[#38BDF8] px-8 py-4 text-sm font-bold text-[#051824] shadow-lg shadow-[#38BDF8]/20 transition-all hover:bg-[#5ccbfd] active:scale-[0.98] disabled:opacity-50 cursor-pointer"
            >
              <span>Listo, pasar a {match.pendingSteal.nextPlayerName}</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </section>
        )}

        {/* STATE 2: REVEAL SCREEN (After Correct Hit or All Missed) */}
        {match.status === "revealing" && match.lastReveal && (
          <div className="space-y-5">
            <RevealModal
              reveal={match.lastReveal}
              hasWinner={Boolean(match.winnerPlayerId)}
              winnerName={winnerPlayer?.name}
              loading={actionBusy}
              onContinue={() => dispatchAction({ type: "ADVANCE_AFTER_REVEAL" })}
            />

            {/* Updated Timeline Preview Showing Landed Card or Correct Slot */}
            <section className="studio-panel rounded-2xl p-4 sm:p-5 space-y-3">
              <p className="text-xs font-bold uppercase tracking-wider text-[#9aa6b6]">
                Línea del tiempo de {respondingRevealPlayer.name}
                {match.lastReveal.insertedEntryId
                  ? " (actualizada)"
                  : " (posición donde correspondía)"}
              </p>
              <TimelineBoard
                entries={respondingRevealPlayer.timeline}
                playerAccentColor={respondingRevealPlayer.accentColor}
                interactive={false}
                highlightEntryId={match.lastReveal.insertedEntryId ?? null}
                correctIntervalIndex={
                  match.lastReveal.insertedEntryId
                    ? null
                    : match.lastReveal.correctInterval.index
                }
                wrongIntervalIndex={
                  match.lastReveal.insertedEntryId
                    ? null
                    : match.lastReveal.selectedInterval.index
                }
              />
            </section>
          </div>
        )}

        {/* STATE 3: ACTIVE PLAYING TURN */}
        {match.status === "playing" && match.blindTrack && (
          <div className="space-y-5">
            {/* Blind Mystery Audio / YouTube Player */}
            <BlindMusicPlayer
              track={match.blindTrack}
              clipDurationSeconds={match.config.clipDurationSeconds}
              allowReplay={match.config.allowReplay}
              maxReplaysPerTurn={match.config.maxReplaysPerTurn}
              replaysUsed={match.replaysUsedThisTurn}
              playbackPreference={match.config.playbackPreference}
              onReplayTriggered={handleReplayTriggered}
              onSkipUnplayable={handleSkipUnplayable}
              disabled={actionBusy}
            />

            {/* Main Interactive Timeline Workspace */}
            <section className="studio-panel rounded-3xl p-4 sm:p-6 space-y-4">
              <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="font-display text-lg font-bold text-white sm:text-xl">
                    ¿Dónde crees que debe ir esta canción?
                  </h2>
                  <p className="text-xs text-[#9aa6b6]">
                    Elige uno de los{" "}
                    <strong className="text-white">{activeIntervals.length} intervalos</strong>{" "}
                    disponibles en la línea del tiempo de {activePlayer.name} y confirma tu
                    respuesta.
                  </p>
                </div>
                <span className="hidden md:inline-flex items-center gap-1.5 text-[11px] font-mono-num text-[#687587]">
                  Atajos: ← → seleccionar · Enter confirmar
                </span>
              </div>

              {isOnlineMatch && (
                <div
                  id="online-turn-status-banner"
                  className={`flex items-center justify-between gap-2 rounded-xl border px-4 py-3 text-sm font-bold ${
                    canControlActiveTurn
                      ? "border-[#1ED760]/50 bg-[#1ED760]/15 text-[#1ED760]"
                      : "border-[#38BDF8]/45 bg-[#38BDF8]/12 text-[#5ccbfa]"
                  }`}
                >
                  <span className="inline-flex items-center gap-2">
                    <Globe className="h-4.5 w-4.5 shrink-0" />
                    {canControlActiveTurn
                      ? "¡Es tu turno! Toca un espacio en tu línea del tiempo y confirma."
                      : `Turno de ${activePlayer.name} — esperando su respuesta...`}
                  </span>
                  <span className="shrink-0 font-mono-num text-[11px] opacity-90">
                    Sala {match.roomCode}
                  </span>
                </div>
              )}

              <TimelineBoard
                entries={activePlayer.timeline}
                playerAccentColor={activePlayer.accentColor}
                interactive={canControlActiveTurn}
                selectedIntervalIndex={selectedInterval?.index ?? null}
                onSelectInterval={(interval) => {
                  if (canControlActiveTurn) setSelectedInterval(interval);
                }}
              />

              {/* Confirm Answer Footer (sticky at bottom on mobile once an interval is chosen) */}
              <div
                className={
                  canControlActiveTurn && selectedInterval
                    ? "fixed bottom-0 inset-x-0 z-40 flex flex-col gap-2.5 border-t border-[#1ED760]/40 bg-[#0b0f14]/95 px-4 py-3.5 pb-[calc(0.875rem+env(safe-area-inset-bottom))] backdrop-blur-md shadow-2xl sm:static sm:flex-row sm:items-center sm:justify-between sm:border-t sm:border-white/[0.08] sm:bg-transparent sm:p-0 sm:pt-4 sm:shadow-none"
                    : "flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-t border-white/[0.08] pt-4"
                }
              >
                <div className="flex items-center gap-2.5 text-sm">
                  <Disc3
                    className={`h-5 w-5 shrink-0 ${
                      selectedInterval ? "text-[#1ED760]" : "text-[#687587]"
                    }`}
                  />
                  {!canControlActiveTurn ? (
                    <span className="text-[#c7d1de]">
                      Solo <strong className="text-white">{activePlayer.name}</strong> puede
                      confirmar este turno desde su dispositivo.
                    </span>
                  ) : selectedInterval ? (
                    <span className="text-[#d2dbe6]">
                      Posición elegida:{" "}
                      <strong className="text-white">{selectedInterval.label}</strong>
                    </span>
                  ) : (
                    <span className="text-[#9aa6b6]">
                      Toca un espacio verde punteado en tu línea del tiempo para ubicar la canción.
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  id="confirm-placement-btn"
                  disabled={!selectedInterval || actionBusy || !canControlActiveTurn}
                  onClick={handleConfirmPlacement}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-[#1ED760] px-7 py-4 text-base font-extrabold text-[#07160C] shadow-lg shadow-[#1ED760]/25 transition-all hover:bg-[#2ee870] active:scale-[0.98] disabled:cursor-not-allowed disabled:bg-white/10 disabled:text-[#687587] disabled:shadow-none cursor-pointer sm:w-auto sm:py-3.5 sm:text-sm sm:font-bold"
                >
                  {actionBusy ? (
                    <>
                      <Loader2 className="h-5 w-5 animate-spin sm:h-4 sm:w-4" />
                      <span>Validando año...</span>
                    </>
                  ) : (
                    <>
                      <Check className="h-5 w-5 stroke-[2.8] sm:h-4 sm:w-4" />
                      <span>
                        {selectedInterval
                          ? `Confirmar: ${selectedInterval.label}`
                          : "Confirmar respuesta"}
                      </span>
                    </>
                  )}
                </button>
              </div>
            </section>
          </div>
        )}

        {/* Discovered Songs History Slide-Over Drawer */}
        {showHistoryDrawer && (
          <div
            className="fixed inset-0 z-50 flex justify-end bg-black/70 backdrop-blur-xs"
            onClick={() => setShowHistoryDrawer(false)}
          >
            <aside
              id="discovered-history-panel"
              onClick={(e) => e.stopPropagation()}
              className="studio-panel animate-modal-enter flex h-full w-full max-w-md flex-col border-l border-white/12 p-5 sm:p-6"
            >
              <div className="flex items-center justify-between pb-4 border-b border-white/[0.08]">
                <div className="flex items-center gap-2">
                  <History className="h-5 w-5 text-[#1ED760]" />
                  <h2 className="font-display text-lg font-bold text-white">
                    Historial de canciones descubiertas ({match.discoveredHistory.length})
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setShowHistoryDrawer(false)}
                  aria-label="Cerrar historial"
                  className="rounded-lg p-1.5 text-[#8e9bad] hover:bg-white/[0.06] hover:text-white cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="mt-4 flex-1 space-y-4 overflow-y-auto pr-1">
                <div className="space-y-2.5">
                  {match.discoveredHistory.length === 0 ? (
                    <p className="text-xs text-[#8e9bad]">
                      Todavía no se ha revelado ninguna canción en esta partida.
                    </p>
                  ) : (
                    match.discoveredHistory.map((item, i) => (
                      <div
                        key={`${item.song.id}_${i}`}
                        className="flex items-center gap-3 rounded-xl border border-white/[0.08] bg-[#10141a] p-3"
                      >
                        <img
                          src={item.song.coverUrl || "/images/sleeve-fallback.jpg"}
                          alt={item.song.title}
                          className="h-12 w-12 shrink-0 rounded-lg object-cover"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="tabular-years text-sm font-bold text-[#1ED760]">
                              {item.song.originalYear}
                            </span>
                            <span className="font-mono-num text-[10px] text-[#687587]">
                              Ronda {item.roundNumber}
                            </span>
                          </div>
                          <p className="truncate text-xs font-bold text-white">
                            {item.song.title}
                          </p>
                          <p className="truncate text-[11px] text-[#8e9bad]">
                            {item.song.artist} ·{" "}
                            {item.wonByPlayerName
                              ? `${item.wasSteal ? "Robo de " : ""}${item.wonByPlayerName}`
                              : "Sin acierto"}
                          </p>
                        </div>
                      </div>
                    ))
                  )}
                </div>

                {match.discardedSongs && match.discardedSongs.length > 0 && (
                  <div className="border-t border-white/[0.08] pt-4 space-y-2">
                    <p className="flex items-center gap-1.5 text-xs font-bold text-[#38BDF8]">
                      <ShieldCheck className="h-3.5 w-3.5" />
                      <span>
                        Pistas descartadas sin reproducir ({match.discardedSongs.length})
                      </span>
                    </p>
                    {match.discardedSongs.map((disc, idx) => (
                      <div
                        key={`${disc.songId}_${idx}`}
                        className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-2.5 text-xs space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate font-semibold text-[#d2dbe6]">
                            {disc.artist} — {disc.rawTitle}
                          </span>
                          <span className="shrink-0 font-mono-num text-[10px] text-[#687587]">
                            Ronda {disc.roundNumber}
                          </span>
                        </div>
                        <p className="text-[11px] text-[#8e9bad] leading-snug">
                          {disc.reason}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </aside>
          </div>
        )}

        {/* Confirm End Early Modal */}
        {confirmEndEarly && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
            <div className="studio-panel animate-modal-enter max-w-md w-full rounded-2xl p-6 space-y-4">
              <h3 className="font-display text-xl font-bold text-white">
                ¿Finalizar partida ahora?
              </h3>
              <p className="text-sm text-[#9aa6b6]">
                Se coronará al jugador que lleve el primer puesto actual y podrás ver el
                resumen completo de todas las líneas del tiempo.
              </p>
              <div className="flex justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setConfirmEndEarly(false)}
                  className="rounded-full border border-white/12 px-4 py-2 text-xs font-semibold text-[#c7d1de] hover:bg-white/[0.06] cursor-pointer"
                >
                  Seguir jugando
                </button>
                <button
                  type="button"
                  id="confirm-finish-early-btn"
                  onClick={() => {
                    setConfirmEndEarly(false);
                    dispatchAction({ type: "FINISH_MATCH_EARLY" });
                  }}
                  className="rounded-full bg-[#FF525E] px-5 py-2 text-xs font-bold text-white hover:bg-[#ff6b75] cursor-pointer"
                >
                  Ver resultados
                </button>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
