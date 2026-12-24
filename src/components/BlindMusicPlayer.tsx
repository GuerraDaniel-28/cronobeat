"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Headphones,
  Pause,
  Play,
  RotateCcw,
  ShieldCheck,
  SkipForward,
  Volume2,
  VolumeX,
  Video,
} from "lucide-react";
import type { BlindTrackView, PlaybackPreference } from "@/domain/types";
import { loadUserSettings } from "@/lib/clientSettings";
import {
  describeYouTubeErrorCode,
  loadYouTubeIFrameApi,
  type YTPlayerInstance,
} from "@/services/music/youtubeIframeLoader";

interface BlindMusicPlayerProps {
  /** Strictly spoiler-free payload — zero title, artist, album, cover, or year */
  track: BlindTrackView;
  clipDurationSeconds: number;
  allowReplay: boolean;
  maxReplaysPerTurn: number;
  replaysUsed: number;
  playbackPreference: PlaybackPreference;
  onReplayTriggered: () => Promise<boolean>;
  onSkipUnplayable: (reason?: string) => Promise<void>;
  disabled?: boolean;
}

export function BlindMusicPlayer({
  track,
  clipDurationSeconds,
  allowReplay,
  maxReplaysPerTurn,
  replaysUsed,
  playbackPreference,
  onReplayTriggered,
  onSkipUnplayable,
  disabled = false,
}: BlindMusicPlayerProps) {
  const hasPreview = Boolean(track.previewAudioUrl);
  const hasYouTube = Boolean(track.youtubeVideoId && track.isEmbeddable);

  const initialEngine: PlaybackPreference =
    playbackPreference === "youtube_iframe" && hasYouTube
      ? "youtube_iframe"
      : hasPreview
        ? "spoiler_free_audio"
        : "youtube_iframe";

  const [activeEngine, setActiveEngine] = useState<PlaybackPreference>(initialEngine);
  const [isPlaying, setIsPlaying] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [durationSec, setDurationSec] = useState(clipDurationSeconds || 30);
  const [hasFinishedClip, setHasFinishedClip] = useState(false);
  const [volume, setVolume] = useState(80);
  const [muted, setMuted] = useState(false);
  const [playbackError, setPlaybackError] = useState<string | null>(null);
  const [ytReady, setYtReady] = useState(false);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const ytContainerRef = useRef<HTMLDivElement | null>(null);
  const ytPlayerRef = useRef<YTPlayerInstance | null>(null);
  const ytTimerRef = useRef<number | null>(null);
  const audioFailedRef = useRef(false);
  const ytFailedRef = useRef(false);
  const autoSkippedTokenRef = useRef<string | null>(null);

  const triggerAutoSkip = useCallback(
    (reason: string) => {
      if (autoSkippedTokenRef.current === track.trackToken) return;
      autoSkippedTokenRef.current = track.trackToken;
      void onSkipUnplayable(reason);
    },
    [onSkipUnplayable, track.trackToken]
  );

  useEffect(() => {
    const saved = loadUserSettings();
    setVolume(saved.volume);
  }, []);

  // Reset player cleanly whenever trackToken changes (new song)
  useEffect(() => {
    const preferred: PlaybackPreference =
      playbackPreference === "youtube_iframe" && hasYouTube
        ? "youtube_iframe"
        : hasPreview
          ? "spoiler_free_audio"
          : "youtube_iframe";

    audioFailedRef.current = false;
    ytFailedRef.current = false;
    setActiveEngine(preferred);
    setIsPlaying(false);
    setElapsedSec(0);
    setHasFinishedClip(false);
    setPlaybackError(null);
    setDurationSec(clipDurationSeconds > 0 ? clipDurationSeconds : 30);
  }, [track.trackToken, playbackPreference, hasPreview, hasYouTube, clipDurationSeconds]);

  // Keep HTMLAudio volume synced
  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.volume = muted ? 0 : volume / 100;
    }
    if (ytPlayerRef.current) {
      try {
        ytPlayerRef.current.setVolume(muted ? 0 : volume);
      } catch {}
    }
  }, [volume, muted]);

  // Official YouTube IFrame API lifecycle when YouTube mode is active
  useEffect(() => {
    if (activeEngine !== "youtube_iframe" || !track.youtubeVideoId) {
      if (ytTimerRef.current) window.clearInterval(ytTimerRef.current);
      if (ytPlayerRef.current) {
        try {
          ytPlayerRef.current.destroy();
        } catch {}
        ytPlayerRef.current = null;
      }
      setYtReady(false);
      return;
    }

    let cancelled = false;
    setPlaybackError(null);

    loadYouTubeIFrameApi()
      .then((YT) => {
        if (cancelled || !ytContainerRef.current) return;

        ytContainerRef.current.innerHTML = "";
        const target = document.createElement("div");
        ytContainerRef.current.appendChild(target);

        const maxClip = clipDurationSeconds > 0 ? clipDurationSeconds : 45;
        const player = new YT.Player(target, {
          videoId: track.youtubeVideoId!,
          width: "100%",
          height: "200",
          playerVars: {
            rel: 0,
            modestbranding: 1,
            playsinline: 1,
            start: 30,
            end: 30 + maxClip,
          },
          events: {
            onReady: (e) => {
              if (cancelled) return;
              setYtReady(true);
              e.target.setVolume(muted ? 0 : volume);
            },
            onStateChange: (e) => {
              if (cancelled) return;
              if (e.data === YT.PlayerState.PLAYING) {
                setIsPlaying(true);
                setHasFinishedClip(false);
              } else if (e.data === YT.PlayerState.PAUSED) {
                setIsPlaying(false);
              } else if (e.data === YT.PlayerState.ENDED) {
                setIsPlaying(false);
                setHasFinishedClip(true);
              }
            },
            onError: (e) => {
              if (cancelled) return;
              ytFailedRef.current = true;
              const msg = describeYouTubeErrorCode(e.data);
              setIsPlaying(false);
              if (hasPreview && !audioFailedRef.current) {
                setActiveEngine("spoiler_free_audio");
                setPlaybackError(
                  `${msg} Cambiado automáticamente a Audio Sin Spoilers.`
                );
              } else {
                setPlaybackError(
                  `${msg} Descartando pista no reproducible y verificando la siguiente con IA...`
                );
                triggerAutoSkip(`Descartada automáticamente: ${msg}`);
              }
            },
          },
        });

        ytPlayerRef.current = player;

        ytTimerRef.current = window.setInterval(() => {
          if (!ytPlayerRef.current) return;
          try {
            const cur = ytPlayerRef.current.getCurrentTime();
            const relElapsed = Math.max(0, cur - 30);
            setElapsedSec(relElapsed);
            if (clipDurationSeconds > 0 && relElapsed >= clipDurationSeconds) {
              ytPlayerRef.current.pauseVideo();
              setIsPlaying(false);
              setHasFinishedClip(true);
            }
          } catch {}
        }, 300);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        ytFailedRef.current = true;
        const msg =
          err instanceof Error ? err.message : "Error cargando YouTube IFrame API.";
        if (hasPreview && !audioFailedRef.current) {
          setActiveEngine("spoiler_free_audio");
          setPlaybackError(`${msg} Usando Audio Sin Spoilers.`);
        } else {
          setPlaybackError(`${msg} Verificando siguiente canción...`);
          triggerAutoSkip(`Descartada automáticamente: ${msg}`);
        }
      });

    return () => {
      cancelled = true;
      if (ytTimerRef.current) window.clearInterval(ytTimerRef.current);
      if (ytPlayerRef.current) {
        try {
          ytPlayerRef.current.destroy();
        } catch {}
        ytPlayerRef.current = null;
      }
    };
  }, [
    activeEngine,
    track.youtubeVideoId,
    track.trackToken,
    clipDurationSeconds,
    hasPreview,
    muted,
    volume,
    triggerAutoSkip,
  ]);

  const handleTogglePlay = useCallback(async () => {
    if (disabled) return;
    setPlaybackError(null);

    if (activeEngine === "spoiler_free_audio") {
      const el = audioRef.current;
      if (!el) return;

      if (isPlaying) {
        el.pause();
        setIsPlaying(false);
        return;
      }

      if (hasFinishedClip) {
        if (!allowReplay) return;
        const allowed = await onReplayTriggered();
        if (!allowed) return;
        el.currentTime = 0;
        setElapsedSec(0);
        setHasFinishedClip(false);
      }

      try {
        el.volume = muted ? 0 : volume / 100;
        await el.play();
        setIsPlaying(true);
      } catch {
        setPlaybackError(
          "El navegador bloqueó el audio o el fragmento falló. Intenta de nuevo o cambia al reproductor YouTube."
        );
      }
    } else {
      const yt = ytPlayerRef.current;
      if (!yt) return;
      if (isPlaying) {
        yt.pauseVideo();
        setIsPlaying(false);
      } else {
        if (hasFinishedClip) {
          if (!allowReplay) return;
          const allowed = await onReplayTriggered();
          if (!allowed) return;
          yt.seekTo(30, true);
          setElapsedSec(0);
          setHasFinishedClip(false);
        }
        yt.playVideo();
      }
    }
  }, [
    disabled,
    activeEngine,
    isPlaying,
    hasFinishedClip,
    allowReplay,
    onReplayTriggered,
    muted,
    volume,
  ]);

  const handleReplay = useCallback(async () => {
    if (disabled || !allowReplay) return;
    const allowed = await onReplayTriggered();
    if (!allowed) return;

    setPlaybackError(null);
    setHasFinishedClip(false);
    setElapsedSec(0);

    if (activeEngine === "spoiler_free_audio" && audioRef.current) {
      audioRef.current.currentTime = 0;
      audioRef.current
        .play()
        .then(() => setIsPlaying(true))
        .catch(() => {});
    } else if (ytPlayerRef.current) {
      ytPlayerRef.current.seekTo(30, true);
      ytPlayerRef.current.playVideo();
      setIsPlaying(true);
    }
  }, [disabled, allowReplay, onReplayTriggered, activeEngine]);

  const canReplayNow =
    allowReplay && (maxReplaysPerTurn === 0 || replaysUsed < maxReplaysPerTurn);

  const effectiveLimit =
    clipDurationSeconds > 0
      ? Math.min(clipDurationSeconds, durationSec || clipDurationSeconds)
      : durationSec || 30;
  const progressPct = Math.min(100, (elapsedSec / Math.max(1, effectiveLimit)) * 100);

  return (
    <div className="studio-panel rounded-2xl p-4 sm:p-5 space-y-4">
      {/* Hidden native HTMLAudio element — plays official preview stream without exposing metadata */}
      {activeEngine === "spoiler_free_audio" && track.previewAudioUrl && (
        <audio
          ref={audioRef}
          key={track.trackToken}
          src={track.previewAudioUrl}
          preload="metadata"
          onLoadedMetadata={(e) => {
            const d = e.currentTarget.duration;
            if (Number.isFinite(d) && d > 0) {
              setDurationSec(clipDurationSeconds > 0 ? Math.min(clipDurationSeconds, d) : d);
            }
          }}
          onTimeUpdate={(e) => {
            const cur = e.currentTarget.currentTime;
            setElapsedSec(cur);
            if (clipDurationSeconds > 0 && cur >= clipDurationSeconds) {
              e.currentTarget.pause();
              setIsPlaying(false);
              setHasFinishedClip(true);
            }
          }}
          onEnded={() => {
            setIsPlaying(false);
            setHasFinishedClip(true);
          }}
          onError={() => {
            audioFailedRef.current = true;
            setIsPlaying(false);
            if (hasYouTube && !ytFailedRef.current) {
              setActiveEngine("youtube_iframe");
              setPlaybackError(
                "La vista previa de audio no respondió. Cambiado al reproductor oficial de YouTube."
              );
            } else {
              setPlaybackError(
                "Audio no disponible. El verificador IA está descartando esta pista y cargando la siguiente..."
              );
              triggerAutoSkip(
                "Descartada automáticamente: fragmento de audio no reproducible en el navegador."
              );
            }
          }}
        />
      )}

      {track.discardedBeforeThisTurn > 0 && (
        <div
          id="blind-ai-discarded-notice"
          className="flex items-center gap-2 rounded-xl border border-[#38BDF8]/30 bg-[#38BDF8]/10 px-3.5 py-2 text-xs text-[#bae6fd]"
        >
          <ShieldCheck className="h-4 w-4 shrink-0 text-[#38BDF8]" />
          <span>
            El verificador IA descartó automáticamente{" "}
            <strong>
              {track.discardedBeforeThisTurn}{" "}
              {track.discardedBeforeThisTurn === 1
                ? "pista que no pudo verificarse"
                : "pistas que no pudieron verificarse"}
            </strong>{" "}
            antes de reproducir este turno.
          </span>
        </div>
      )}

      <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
        {/* Blind Vinyl Disc (Zero Spoilers!) */}
        <div className="flex items-center gap-4">
          <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-full border-2 border-white/15 shadow-xl">
            <img
              src="/images/mystery-vinyl.jpg"
              alt="Canción misteriosa en reproducción"
              className={`h-full w-full object-cover ${
                isPlaying ? "animate-vinyl-spin" : "animate-vinyl-paused"
              }`}
            />
            <div className="absolute inset-0 flex items-center justify-center">
              <span className="h-4 w-4 rounded-full border border-white/30 bg-[#0b0e13]" />
            </div>
          </div>

          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1 rounded-md bg-white/[0.06] px-2 py-0.5 font-mono-num text-[10px] font-bold uppercase tracking-wider text-[#F5A623]">
                <Headphones className="h-3 w-3" />
                Pista oculta
              </span>
              {track.aiVerified && (
                <span
                  id="blind-ai-verified-badge"
                  className="inline-flex items-center gap-1 rounded-md border border-[#1ED760]/30 bg-[#1ED760]/12 px-2 py-0.5 font-mono-num text-[10px] font-bold text-[#1ED760]"
                >
                  <ShieldCheck className="h-3 w-3" />
                  {track.verifierEngine === "gemini_ai_grounded"
                    ? `Gemini IA · ${track.confidencePercent}%`
                    : `IA Multi-Fuente · ${track.confidencePercent}%`}
                </span>
              )}
              {isPlaying && (
                <span className="inline-flex h-4 items-end gap-0.5" aria-hidden="true">
                  <span
                    className="eq-bar w-1 rounded-full bg-[#1ED760]"
                    style={{ height: "14px", animationDelay: "0ms" }}
                  />
                  <span
                    className="eq-bar w-1 rounded-full bg-[#1ED760]"
                    style={{ height: "14px", animationDelay: "180ms" }}
                  />
                  <span
                    className="eq-bar w-1 rounded-full bg-[#1ED760]"
                    style={{ height: "14px", animationDelay: "340ms" }}
                  />
                </span>
              )}
            </div>
            <p className="font-display text-base font-bold text-white">
              Canción verificada — Sin pistas
            </p>
            <p className="text-xs text-[#8e9bad]">
              Año original y audio verificados por IA · metadatos ocultos hasta responder.
            </p>
          </div>
        </div>

        {/* Transport Controls */}
        <div className="flex w-full flex-1 flex-wrap items-center justify-start gap-2.5 sm:w-auto sm:justify-end">
          <button
            type="button"
            id="player-play-toggle-btn"
            onClick={handleTogglePlay}
            disabled={
              disabled ||
              (activeEngine === "youtube_iframe" && !ytReady) ||
              (hasFinishedClip && !canReplayNow)
            }
            className="inline-flex w-full items-center justify-center gap-2.5 rounded-full bg-[#1ED760] px-6 py-3.5 text-base font-extrabold text-[#07160C] shadow-lg shadow-[#1ED760]/20 transition-all hover:bg-[#2ee870] active:scale-[0.98] disabled:opacity-45 cursor-pointer sm:w-auto sm:px-5 sm:py-2.5 sm:text-sm sm:font-bold"
          >
            {isPlaying ? (
              <>
                <Pause className="h-5 w-5 fill-current sm:h-4 sm:w-4" />
                <span>Pausar</span>
              </>
            ) : (
              <>
                <Play className="h-5 w-5 fill-current sm:h-4 sm:w-4" />
                <span>{hasFinishedClip ? "Escuchar otra vez" : "Reproducir"}</span>
              </>
            )}
          </button>

          {allowReplay && (
            <button
              type="button"
              id="player-replay-btn"
              onClick={handleReplay}
              disabled={disabled || !canReplayNow}
              title={
                maxReplaysPerTurn > 0
                  ? `Repeticiones restantes: ${Math.max(0, maxReplaysPerTurn - replaysUsed)}`
                  : "Repetir fragmento desde el inicio"
              }
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-full border border-white/20 bg-white/[0.08] px-4 py-3 text-sm font-bold text-white transition-colors hover:bg-white/[0.14] disabled:opacity-40 cursor-pointer sm:flex-none sm:py-2.5 sm:text-xs"
            >
              <RotateCcw className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
              <span>
                Repetir
                {maxReplaysPerTurn > 0
                  ? ` (${Math.max(0, maxReplaysPerTurn - replaysUsed)})`
                  : ""}
              </span>
            </button>
          )}

          {/* Volume Control */}
          <div className="flex items-center gap-1.5 rounded-full border border-white/15 bg-[#0e1217] px-3.5 py-2.5 sm:py-1.5 sm:px-3">
            <button
              type="button"
              onClick={() => setMuted((m) => !m)}
              aria-label={muted ? "Activar sonido" : "Silenciar"}
              className="text-[#c7d1de] hover:text-white cursor-pointer"
            >
              {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
            </button>
            <input
              type="range"
              min={0}
              max={100}
              value={muted ? 0 : volume}
              onChange={(e) => {
                setMuted(false);
                setVolume(Number(e.target.value));
              }}
              aria-label="Volumen"
              className="w-20 accent-[#1ED760] sm:w-16"
            />
          </div>
        </div>
      </div>

      {/* Progress Bar & Engine Switcher */}
      <div className="space-y-2">
        <div className="h-2.5 w-full overflow-hidden rounded-full bg-white/[0.12]">
          <div
            className="h-full rounded-full bg-[#1ED760] transition-all duration-200"
            style={{ width: `${progressPct}%` }}
          />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#d2dbe6] sm:text-[11px] sm:text-[#8e9bad]">
          <span className="font-mono-num font-semibold">
            {Math.floor(elapsedSec)}s / {Math.round(effectiveLimit)}s
            {hasFinishedClip ? " · Fragmento completado" : ""}
          </span>

          <div className="flex items-center gap-2">
            {hasPreview && hasYouTube && (
              <button
                type="button"
                id="player-switch-engine-btn"
                onClick={() => {
                  setIsPlaying(false);
                  setElapsedSec(0);
                  setActiveEngine((prev) =>
                    prev === "spoiler_free_audio" ? "youtube_iframe" : "spoiler_free_audio"
                  );
                }}
                className="inline-flex items-center gap-1 rounded-md bg-white/[0.06] px-2.5 py-1 text-[11px] font-semibold text-[#c7d1de] hover:bg-white/[0.12] hover:text-white cursor-pointer"
              >
                {activeEngine === "spoiler_free_audio" ? (
                  <>
                    <Video className="h-3.5 w-3.5 text-[#FF525E]" />
                    <span>Usar YouTube IFrame</span>
                  </>
                ) : (
                  <>
                    <Headphones className="h-3.5 w-3.5 text-[#1ED760]" />
                    <span>Cambiar a Audio Sin Spoilers</span>
                  </>
                )}
              </button>
            )}

            <button
              type="button"
              id="player-skip-unplayable-btn"
              onClick={() =>
                void onSkipUnplayable(
                  "Descartada a solicitud del jugador por problema de reproducción."
                )
              }
              disabled={disabled}
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] text-[#8e9bad] hover:bg-white/[0.06] hover:text-white cursor-pointer"
            >
              <SkipForward className="h-3 w-3" />
              <span>¿Problemas de audio? Cambiar pista</span>
            </button>
          </div>
        </div>
      </div>

      {/* Compliant Visible Official YouTube IFrame Container (only mounted in YouTube DJ mode) */}
      {activeEngine === "youtube_iframe" && track.youtubeVideoId && (
        <div className="rounded-xl border border-white/10 bg-[#0c0f14] p-3 space-y-2">
          <div className="flex items-center justify-between text-[11px] text-[#9aa6b6]">
            <span className="font-semibold text-white">
              Reproductor Oficial YouTube IFrame (Modo DJ / Host)
            </span>
            <span>Respeta las políticas de visibilidad de YouTube API</span>
          </div>
          <div
            ref={ytContainerRef}
            className="min-h-[200px] w-full overflow-hidden rounded-lg bg-black"
          />
        </div>
      )}

      {playbackError && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-[#F5A623]/30 bg-[#F5A623]/10 px-3.5 py-2.5 text-xs text-[#f9d38e]">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 text-[#F5A623]" />
            <span>{playbackError}</span>
          </div>
          <button
            type="button"
            onClick={() =>
              void onSkipUnplayable(
                "Descartada manualmente tras aviso de error de reproducción."
              )
            }
            className="shrink-0 rounded-full bg-[#F5A623] px-3 py-1 text-[11px] font-bold text-[#171104] cursor-pointer"
          >
            Cambiar canción
          </button>
        </div>
      )}
    </div>
  );
}
