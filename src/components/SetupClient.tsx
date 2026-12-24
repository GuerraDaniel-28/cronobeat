"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Disc3,
  Globe,
  Link2,
  Loader2,
  Music2,
  Play,
  Plus,
  Radio,
  ShieldCheck,
  Smartphone,
  Target,
  Trash2,
  Users,
} from "lucide-react";
import { AppHeader } from "./AppHeader";
import { PLAYER_ACCENT_PALETTE } from "@/domain/gameEngine";
import type {
  GameMode,
  MissPenalty,
  PlaybackPreference,
  RejectedTrackReport,
  SongMetadata,
} from "@/domain/types";
import {
  loadUserSettings,
  saveLastActiveMatchId,
  saveMatchSnapshot,
} from "@/lib/clientSettings";

interface PlaylistSummary {
  id: string;
  title: string;
  description: string;
  sourceType: "youtube_api" | "youtube_rss" | "curated_verified";
  sourceUrl: string | null;
  coverUrl: string | null;
  totalScanned: number;
  totalVerified: number;
  totalRejected: number;
  minYear: number | null;
  maxYear: number | null;
  decades: number[];
}

interface PlayerDraft {
  id: string;
  name: string;
  accentColor: string;
}

const TARGET_PRESETS = [5, 7, 10, 12, 15];
const CLIP_PRESETS = [
  { seconds: 15, label: "15s" },
  { seconds: 20, label: "20s" },
  { seconds: 30, label: "30s" },
  { seconds: 45, label: "45s" },
  { seconds: 0, label: "Completo" },
];

export function SetupClient() {
  const router = useRouter();

  const [players, setPlayers] = useState<PlayerDraft[]>([
    { id: "p1", name: "Jugador 1", accentColor: PLAYER_ACCENT_PALETTE[0] },
    { id: "p2", name: "Jugador 2", accentColor: PLAYER_ACCENT_PALETTE[1] },
  ]);

  const [playlists, setPlaylists] = useState<PlaylistSummary[]>([]);
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string>("");
  const [loadingPlaylists, setLoadingPlaylists] = useState(true);

  const [playlistUrl, setPlaylistUrl] = useState("");
  const [importing, setImporting] = useState(false);
  const [verifyingSingle, setVerifyingSingle] = useState(false);
  const [singleVerifiedSong, setSingleVerifiedSong] = useState<SongMetadata | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [importFeedback, setImportFeedback] = useState<{
    note: string;
    verified: number;
    rejected: RejectedTrackReport[];
  } | null>(null);
  const [showRejected, setShowRejected] = useState(false);

  const [targetSongs, setTargetSongs] = useState<number>(10);
  const [clipDurationSeconds, setClipDurationSeconds] = useState<number>(30);
  const [gameMode, setGameMode] = useState<GameMode>("cascade_steal");
  const [cascadeSteal, setCascadeSteal] = useState<boolean>(true);
  const [allowReplay, setAllowReplay] = useState<boolean>(true);
  const [missPenalty, setMissPenalty] = useState<MissPenalty>("none");
  const [playbackPreference, setPlaybackPreference] =
    useState<PlaybackPreference>("spoiler_free_audio");

  const [creating, setCreating] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [hasGeminiKey, setHasGeminiKey] = useState(false);

  useEffect(() => {
    const saved = loadUserSettings();
    setPlaybackPreference(saved.defaultPlaybackPreference);
    setClipDurationSeconds(saved.defaultClipDuration);

    async function fetchPlaylists() {
      try {
        const res = await fetch("/api/playlists", { cache: "no-store" });
        if (!res.ok) return;
        const data = (await res.json()) as {
          playlists: PlaylistSummary[];
          hasServerGeminiApiKey?: boolean;
        };
        setPlaylists(data.playlists ?? []);
        setHasGeminiKey(Boolean(data.hasServerGeminiApiKey));
        if (data.playlists?.[0]) {
          setSelectedPlaylistId(data.playlists[0].id);
        }
      } finally {
        setLoadingPlaylists(false);
      }
    }
    fetchPlaylists();
  }, []);

  function applyModePreset(mode: GameMode) {
    setGameMode(mode);
    if (mode === "cascade_steal") {
      setCascadeSteal(true);
      setAllowReplay(true);
      setMissPenalty("none");
    } else if (mode === "standard") {
      setCascadeSteal(false);
      setAllowReplay(true);
      setMissPenalty("none");
    } else {
      setCascadeSteal(true);
      setAllowReplay(false);
      setMissPenalty("minus_point");
    }
  }

  function addPlayer() {
    if (players.length >= 12) return;
    const nextNum = players.length + 1;
    setPlayers((prev) => [
      ...prev,
      {
        id: `p_${Date.now()}_${nextNum}`,
        name: `Jugador ${nextNum}`,
        accentColor: PLAYER_ACCENT_PALETTE[(nextNum - 1) % PLAYER_ACCENT_PALETTE.length],
      },
    ]);
  }

  function removePlayer(id: string) {
    if (players.length <= 2) return;
    setPlayers((prev) => prev.filter((p) => p.id !== id));
  }

  function updatePlayerName(id: string, name: string) {
    setPlayers((prev) => prev.map((p) => (p.id === id ? { ...p, name } : p)));
  }

  function cyclePlayerColor(id: string) {
    setPlayers((prev) =>
      prev.map((p) => {
        if (p.id !== id) return p;
        const currentIdx = PLAYER_ACCENT_PALETTE.indexOf(
          p.accentColor as (typeof PLAYER_ACCENT_PALETTE)[number]
        );
        const nextColor =
          PLAYER_ACCENT_PALETTE[(currentIdx + 1) % PLAYER_ACCENT_PALETTE.length];
        return { ...p, accentColor: nextColor };
      })
    );
  }

  async function handleVerifySingleSong() {
    if (!playlistUrl.trim()) return;
    setVerifyingSingle(true);
    setImportError(null);
    setSingleVerifiedSong(null);
    try {
      const res = await fetch("/api/ai/verify-track", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ queryOrUrl: playlistUrl.trim() }),
      });
      const data = (await res.json()) as {
        error?: string;
        outcome?:
          | { status: "verified"; song: SongMetadata }
          | { status: "rejected"; report: { rawTitle: string; reason: string } };
      };
      if (!res.ok || !data.outcome) {
        setImportError(data.error || "No se pudo verificar este enlace.");
        return;
      }
      if (data.outcome.status === "rejected") {
        setImportError(
          `Bloqueada (${data.outcome.report.rawTitle}): ${data.outcome.report.reason}`
        );
        return;
      }
      setSingleVerifiedSong(data.outcome.song);
    } catch {
      setImportError("Error de red al verificar la canción con IA.");
    } finally {
      setVerifyingSingle(false);
    }
  }

  async function handleImportPlaylist(e: React.FormEvent) {
    e.preventDefault();
    if (!playlistUrl.trim()) return;
    setImporting(true);
    setImportError(null);
    setImportFeedback(null);
    setSingleVerifiedSong(null);

    try {
      const settings = loadUserSettings();
      const res = await fetch("/api/playlists/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url: playlistUrl.trim(),
          apiKey: settings.youtubeApiKey || undefined,
          maxTracks: 150,
        }),
      });
      const data = (await res.json()) as {
        error?: string;
        playlist?: PlaylistSummary;
        rejectedTracks?: RejectedTrackReport[];
        providerNote?: string;
      };

      if (!res.ok || !data.playlist) {
        setImportError(data.error || "No se pudo importar la playlist.");
        if (data.rejectedTracks?.length) {
          setImportFeedback({
            note: data.providerNote || "",
            verified: 0,
            rejected: data.rejectedTracks,
          });
        }
        return;
      }

      const imported = data.playlist;
      setPlaylists((prev) => [imported, ...prev.filter((p) => p.id !== imported.id)]);
      setSelectedPlaylistId(imported.id);
      setImportFeedback({
        note: data.providerNote || "Playlist verificada correctamente.",
        verified: imported.totalVerified,
        rejected: data.rejectedTracks ?? [],
      });
      setPlaylistUrl("");
    } catch {
      setImportError("Error de red al conectar con el servicio de verificación musical.");
    } finally {
      setImporting(false);
    }
  }

  async function handleStartMatch() {
    setSubmitError(null);

    if (!selectedPlaylistId) {
      setSubmitError("Selecciona una playlist verificada o importa una desde YouTube Music.");
      return;
    }

    const cleanedPlayers = players.map((p, i) => ({
      name: p.name.trim() || `Jugador ${i + 1}`,
      accentColor: p.accentColor,
    }));

    setCreating(true);
    try {
      const res = await fetch("/api/matches", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          playlistId: selectedPlaylistId,
          players: cleanedPlayers,
          targetSongs,
          clipDurationSeconds,
          gameMode,
          cascadeSteal,
          allowReplay,
          missPenalty,
          playbackPreference,
        }),
      });

      const data = (await res.json()) as {
        error?: string;
        match?: { id: string };
        matchSnapshot?: string;
      };
      if (!res.ok || !data.match) {
        setSubmitError(data.error || "No se pudo iniciar la partida.");
        return;
      }

      saveLastActiveMatchId(data.match.id);
      if (data.matchSnapshot) {
        saveMatchSnapshot(data.match.id, data.matchSnapshot);
      }
      router.push(`/play/${data.match.id}`);
    } catch {
      setSubmitError("Error de conexión al crear la partida.");
    } finally {
      setCreating(false);
    }
  }

  const selectedPlaylist = playlists.find((p) => p.id === selectedPlaylistId);

  return (
    <div className="min-h-screen flex flex-col overflow-x-clip">
      <AppHeader activeNav="setup" />

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 lg:py-10">
        <div className="mb-8 flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="font-mono-num text-xs font-semibold uppercase tracking-[0.2em] text-[#1ED760]">
              Preparar partida
            </p>
            <h1 className="font-display text-3xl font-bold tracking-tight text-white sm:text-4xl">
              Configuración de la partida
            </h1>
          </div>
          <div className="inline-flex items-center gap-2 rounded-full border border-[#F5A623]/30 bg-[#F5A623]/10 px-4 py-1.5 text-xs font-medium text-[#F5A623]">
            <Disc3 className="h-3.5 w-3.5 shrink-0" />
            <span>Cada jugador recibe 1 único año inicial aleatorio (1960–2025)</span>
          </div>
        </div>

        <div className="grid gap-6 lg:grid-cols-12">
          {/* Left Column: Players & Playlist */}
          <div className="min-w-0 space-y-6 lg:col-span-7">
            {/* 1. Players Configuration */}
            <section className="studio-panel rounded-2xl p-5 sm:p-6 space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <Users className="h-5 w-5 text-[#1ED760]" />
                  <h2 className="font-display text-lg font-bold text-white">
                    Jugadores ({players.length})
                  </h2>
                </div>
                <button
                  type="button"
                  id="setup-add-player-btn"
                  onClick={addPlayer}
                  disabled={players.length >= 12}
                  className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.08] px-3.5 py-1.5 text-xs font-bold text-white transition-colors hover:bg-[#1ED760] hover:text-[#07160C] disabled:opacity-40 cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Añadir jugador</span>
                </button>
              </div>

              <div className="grid gap-2.5 sm:grid-cols-2">
                {players.map((player, idx) => (
                  <div
                    key={player.id}
                    className="flex items-center gap-2.5 rounded-xl border border-white/10 bg-[#10141a] px-3 py-2.5"
                  >
                    <button
                      type="button"
                      onClick={() => cyclePlayerColor(player.id)}
                      title="Cambiar color del jugador"
                      className="h-7 w-7 shrink-0 rounded-full border-2 border-white/20 transition-transform hover:scale-110 cursor-pointer"
                      style={{ backgroundColor: player.accentColor }}
                    />
                    <input
                      type="text"
                      id={`setup-player-name-${idx + 1}`}
                      value={player.name}
                      onChange={(e) => updatePlayerName(player.id, e.target.value)}
                      maxLength={28}
                      placeholder={`Jugador ${idx + 1}`}
                      className="w-full bg-transparent text-sm font-semibold text-white placeholder-[#687587] focus:outline-none"
                    />
                    {players.length > 2 && (
                      <button
                        type="button"
                        onClick={() => removePlayer(player.id)}
                        aria-label={`Eliminar ${player.name}`}
                        className="rounded-lg p-1 text-[#687587] transition-colors hover:bg-white/[0.06] hover:text-[#FF525E] cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </section>

            {/* 2. YouTube Music Playlist Importer & Selector */}
            <section className="studio-panel rounded-2xl p-5 sm:p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <Music2 className="h-5 w-5 text-[#1ED760]" />
                  <h2 className="font-display text-lg font-bold text-white">
                    Playlist de YouTube Music
                  </h2>
                </div>
                <span
                  id="setup-ai-engine-badge"
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#1ED760]/30 bg-[#1ED760]/10 px-3 py-1 font-mono-num text-[11px] font-bold text-[#1ED760]"
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  {hasGeminiKey
                    ? "Gemini IA + Wikidata · MusicBrainz · iTunes"
                    : "Verificador IA Multi-Fuente Activo"}
                </span>
              </div>

              <div className="rounded-xl border border-white/[0.07] bg-white/[0.025] px-3.5 py-2.5 text-xs text-[#9aa6b6]">
                Cada canción se verifica con IA antes de reproducirse en su turno (año original y
                disponibilidad de audio). Las pistas dudosas, covers o no reproducibles se
                descartan automáticamente sin reproducirse.
              </div>

              <form onSubmit={handleImportPlaylist} className="space-y-3">
                <label
                  htmlFor="setup-playlist-url"
                  className="block text-xs font-medium text-[#9aa6b6]"
                >
                  Pega un enlace de YouTube Music o YouTube (playlist, canción o radio)
                </label>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <div className="relative flex-1">
                    <Link2 className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#687587]" />
                    <input
                      id="setup-playlist-url"
                      type="text"
                      value={playlistUrl}
                      onChange={(e) => setPlaylistUrl(e.target.value)}
                      placeholder="https://music.youtube.com/watch?v=... o .../playlist?list=..."
                      className="w-full rounded-xl border border-white/12 bg-[#0e1217] py-2.5 pl-10 pr-4 text-sm text-white placeholder-[#596577] focus:border-[#1ED760] focus:outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    id="setup-import-playlist-btn"
                    disabled={importing || verifyingSingle || !playlistUrl.trim()}
                    className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-white/10 px-4 py-2.5 text-sm font-bold text-white transition-colors hover:bg-[#1ED760] hover:text-[#07160C] disabled:opacity-45 cursor-pointer"
                  >
                    {importing ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        <span>Importando...</span>
                      </>
                    ) : (
                      <>
                        <ShieldCheck className="h-4 w-4" />
                        <span>Importar para jugar</span>
                      </>
                    )}
                  </button>
                </div>

                {(playlistUrl.includes("watch?v=") || playlistUrl.includes("youtu.be/")) && (
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-[11px] text-[#8e9bad]">
                    <span>
                      Enlace de canción/radio detectado: &ldquo;Importar para jugar&rdquo; crea una
                      Radio Mix verificada alrededor de esta canción.
                    </span>
                    <button
                      type="button"
                      id="setup-verify-only-btn"
                      disabled={verifyingSingle || importing}
                      onClick={handleVerifySingleSong}
                      className="inline-flex items-center gap-1 rounded-full border border-[#38BDF8]/35 bg-[#38BDF8]/12 px-3 py-1 font-bold text-[#38BDF8] hover:bg-[#38BDF8]/20 disabled:opacity-45 cursor-pointer"
                    >
                      {verifyingSingle ? (
                        <>
                          <Loader2 className="h-3 w-3 animate-spin" />
                          <span>Verificando canción...</span>
                        </>
                      ) : (
                        <>
                          <Play className="h-3 w-3 fill-current" />
                          <span>Solo verificar y reproducir esta canción</span>
                        </>
                      )}
                    </button>
                  </div>
                )}
              </form>

              {singleVerifiedSong && (
                <div
                  id="setup-single-verified-card"
                  className="rounded-xl border border-[#38BDF8]/35 bg-[#38BDF8]/10 p-3.5 text-xs space-y-2.5"
                >
                  <div className="flex items-start gap-3">
                    <img
                      src={singleVerifiedSong.coverUrl}
                      alt={singleVerifiedSong.title}
                      className="h-14 w-14 shrink-0 rounded-lg object-cover border border-white/10"
                    />
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="tabular-years text-lg font-bold text-[#1ED760]">
                          {singleVerifiedSong.originalYear}
                        </span>
                        <span className="font-bold text-white">
                          {singleVerifiedSong.title} — {singleVerifiedSong.artist}
                        </span>
                        {singleVerifiedSong.aiVerification && (
                          <span className="rounded bg-[#1ED760]/20 px-2 py-0.5 font-mono-num text-[10px] font-bold text-[#1ED760]">
                            {Math.round(singleVerifiedSong.aiVerification.confidence * 100)}% confianza
                          </span>
                        )}
                      </div>
                      <p className="text-[#c7d1de]">
                        {singleVerifiedSong.aiVerification?.reasoning ||
                          singleVerifiedSong.yearSource}
                      </p>
                    </div>
                  </div>
                  {singleVerifiedSong.previewAudioUrl && (
                    <audio
                      controls
                      src={singleVerifiedSong.previewAudioUrl}
                      className="h-8 w-full"
                    />
                  )}
                </div>
              )}

              {importError && (
                <div className="flex items-start gap-2.5 rounded-xl border border-[#FF525E]/30 bg-[#FF525E]/10 p-3.5 text-xs text-[#ff9ca3]">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-[#FF525E]" />
                  <span>{importError}</span>
                </div>
              )}

              {importFeedback && (
                <div className="rounded-xl border border-[#1ED760]/25 bg-[#1ED760]/8 p-3.5 text-xs space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-[#1ED760] font-semibold">
                      <CheckCircle2 className="h-4 w-4" />
                      <span>
                        {importFeedback.verified} canciones verificadas ·{" "}
                        {importFeedback.rejected.length} descartadas por fecha dudosa
                      </span>
                    </div>
                    {importFeedback.rejected.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setShowRejected((v) => !v)}
                        className="inline-flex items-center gap-1 text-[#9aa6b6] hover:text-white cursor-pointer"
                      >
                        <span>Ver descartadas</span>
                        {showRejected ? (
                          <ChevronUp className="h-3.5 w-3.5" />
                        ) : (
                          <ChevronDown className="h-3.5 w-3.5" />
                        )}
                      </button>
                    )}
                  </div>
                  <p className="text-[#9aa6b6]">{importFeedback.note}</p>
                  {showRejected && importFeedback.rejected.length > 0 && (
                    <ul className="mt-2 max-h-36 space-y-1 overflow-y-auto border-t border-white/10 pt-2 text-[11px] text-[#9aa6b6]">
                      {importFeedback.rejected.map((r, i) => (
                        <li key={i}>
                          <strong className="text-white">{r.rawTitle}:</strong> {r.reason}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              {/* Verified Playlist Cards */}
              <div className="space-y-2.5">
                <p className="text-xs font-semibold uppercase tracking-wider text-[#8e9bad]">
                  Playlists listas con años verificados
                </p>

                {loadingPlaylists ? (
                  <div className="rounded-xl bg-white/[0.03] p-6 text-center text-sm text-[#8e9bad]">
                    Cargando catálogo musical verificado...
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-2.5">
                    {playlists.map((pl) => {
                      const active = pl.id === selectedPlaylistId;
                      return (
                        <button
                          key={pl.id}
                          type="button"
                          id={`playlist-option-${pl.id}`}
                          onClick={() => setSelectedPlaylistId(pl.id)}
                          className={`flex w-full min-w-0 overflow-hidden items-center gap-3.5 rounded-xl border p-3 text-left transition-all cursor-pointer ${
                            active
                              ? "border-[#1ED760] bg-[#1ED760]/10"
                              : "border-white/10 bg-[#10141a] hover:border-white/25"
                          }`}
                        >
                          <img
                            src={pl.coverUrl || "/images/sleeve-fallback.jpg"}
                            alt={pl.title}
                            className="h-14 w-14 shrink-0 rounded-lg object-cover border border-white/10"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <span className="truncate font-display text-sm font-bold text-white">
                                {pl.title}
                              </span>
                              <span className="shrink-0 rounded bg-white/[0.08] px-1.5 py-0.5 font-mono-num text-[10px] font-semibold text-[#d2dbe6]">
                                {pl.totalVerified} temas
                              </span>
                            </div>
                            <p className="mt-0.5 line-clamp-1 text-xs text-[#9aa6b6]">
                              {pl.description}
                            </p>
                            <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] text-[#8e9bad]">
                              {pl.minYear && pl.maxYear && (
                                <span className="font-mono-num text-[#F5A623]">
                                  {pl.minYear} – {pl.maxYear}
                                </span>
                              )}
                              <span>·</span>
                              <span>
                                {pl.sourceType === "youtube_api"
                                  ? "YouTube Data API v3"
                                  : pl.sourceType === "youtube_rss"
                                    ? "YouTube Feed Oficial"
                                    : "Catálogo Verificado"}
                              </span>
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </section>
          </div>

          {/* Right Column: Rules, Mode, Playback & Launch */}
          <div className="min-w-0 space-y-6 lg:col-span-5">
            <section className="studio-panel rounded-2xl p-5 sm:p-6 space-y-5">
              {/* Target Songs */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <label className="flex items-center gap-2 text-sm font-bold text-white">
                    <Target className="h-4 w-4 text-[#1ED760]" />
                    <span>Canciones para ganar</span>
                  </label>
                  <span className="tabular-years text-lg font-bold text-[#1ED760]">
                    {targetSongs}
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {TARGET_PRESETS.map((n) => (
                    <button
                      key={n}
                      type="button"
                      id={`target-songs-${n}`}
                      onClick={() => setTargetSongs(n)}
                      className={`rounded-lg px-3.5 py-2 font-mono-num text-xs font-bold transition-colors cursor-pointer ${
                        targetSongs === n
                          ? "bg-[#1ED760] text-[#07160C]"
                          : "bg-white/[0.06] text-[#c7d1de] hover:bg-white/[0.12]"
                      }`}
                    >
                      {n}
                    </button>
                  ))}
                  <input
                    type="number"
                    min={3}
                    max={30}
                    value={targetSongs}
                    onChange={(e) =>
                      setTargetSongs(Math.min(30, Math.max(3, Number(e.target.value) || 5)))
                    }
                    aria-label="Cantidad personalizada de canciones para ganar"
                    className="w-16 rounded-lg border border-white/12 bg-[#0e1217] px-2.5 py-2 text-center font-mono-num text-xs font-bold text-white focus:border-[#1ED760] focus:outline-none"
                  />
                </div>
              </div>

              {/* Clip Duration */}
              <div className="space-y-2.5">
                <label className="flex items-center gap-2 text-sm font-bold text-white">
                  <Clock className="h-4 w-4 text-[#F5A623]" />
                  <span>Duración del fragmento musical</span>
                </label>
                <div className="grid grid-cols-5 gap-1.5">
                  {CLIP_PRESETS.map((opt) => (
                    <button
                      key={opt.seconds}
                      type="button"
                      onClick={() => setClipDurationSeconds(opt.seconds)}
                      className={`rounded-lg py-2 text-xs font-bold transition-colors cursor-pointer ${
                        clipDurationSeconds === opt.seconds
                          ? "bg-[#F5A623] text-[#171104]"
                          : "bg-white/[0.06] text-[#c7d1de] hover:bg-white/[0.12]"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Game Mode */}
              <div className="space-y-2.5">
                <p className="text-sm font-bold text-white">Modalidad de juego</p>
                <div className="grid gap-2">
                  {(
                    [
                      {
                        id: "cascade_steal",
                        name: "Robo en cascada (Recomendado)",
                        desc: "Si fallas, el siguiente jugador intenta adivinar la misma canción.",
                      },
                      {
                        id: "standard",
                        name: "Clásico individual",
                        desc: "Un intento por canción; se revela al instante y cambia de turno.",
                      },
                      {
                        id: "expert",
                        name: "Experto",
                        desc: "Sin repetición de fragmento, robo activo y penalización de -1 punto al fallar.",
                      },
                    ] as const
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      id={`mode-option-${m.id}`}
                      onClick={() => applyModePreset(m.id)}
                      className={`rounded-xl border p-3 text-left transition-all cursor-pointer ${
                        gameMode === m.id
                          ? "border-[#1ED760] bg-[#1ED760]/10"
                          : "border-white/10 bg-[#10141a] hover:border-white/25"
                      }`}
                    >
                      <p className="text-xs font-bold text-white">{m.name}</p>
                      <p className="mt-0.5 text-[11px] text-[#9aa6b6]">{m.desc}</p>
                    </button>
                  ))}
                </div>
              </div>

              {/* Fine-Grained Rules Toggles */}
              <div className="space-y-2.5 border-t border-white/[0.08] pt-4 text-xs">
                <label className="flex items-center justify-between gap-3 cursor-pointer">
                  <span className="text-[#c7d1de]">Oportunidad de robo al fallar</span>
                  <input
                    type="checkbox"
                    checked={cascadeSteal}
                    onChange={(e) => setCascadeSteal(e.target.checked)}
                    className="h-4 w-4 accent-[#1ED760]"
                  />
                </label>

                <label className="flex items-center justify-between gap-3 cursor-pointer">
                  <span className="text-[#c7d1de]">Permitir repetir fragmento</span>
                  <input
                    type="checkbox"
                    checked={allowReplay}
                    onChange={(e) => setAllowReplay(e.target.checked)}
                    className="h-4 w-4 accent-[#1ED760]"
                  />
                </label>

                <label className="flex items-center justify-between gap-3 cursor-pointer">
                  <span className="text-[#c7d1de]">Penalización (-1 punto por fallo)</span>
                  <input
                    type="checkbox"
                    checked={missPenalty === "minus_point"}
                    onChange={(e) =>
                      setMissPenalty(e.target.checked ? "minus_point" : "none")
                    }
                    className="h-4 w-4 accent-[#FF525E]"
                  />
                </label>
              </div>

              {/* Playback Engine Mode */}
              <div className="space-y-2 border-t border-white/[0.08] pt-4">
                <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#8e9bad]">
                  <Radio className="h-3.5 w-3.5 text-[#1ED760]" />
                  <span>Motor de reproducción</span>
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setPlaybackPreference("spoiler_free_audio")}
                    className={`rounded-xl border p-2.5 text-left text-xs transition-all cursor-pointer ${
                      playbackPreference === "spoiler_free_audio"
                        ? "border-[#1ED760] bg-[#1ED760]/10 text-white"
                        : "border-white/10 bg-[#10141a] text-[#9aa6b6]"
                    }`}
                  >
                    <p className="font-bold">Audio Sin Spoilers</p>
                    <p className="mt-0.5 text-[10px] opacity-80">
                      Vista previa oficial sin título ni carátula
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPlaybackPreference("youtube_iframe")}
                    className={`rounded-xl border p-2.5 text-left text-xs transition-all cursor-pointer ${
                      playbackPreference === "youtube_iframe"
                        ? "border-[#1ED760] bg-[#1ED760]/10 text-white"
                        : "border-white/10 bg-[#10141a] text-[#9aa6b6]"
                    }`}
                  >
                    <p className="font-bold">YouTube IFrame</p>
                    <p className="mt-0.5 text-[10px] opacity-80">
                      Reproductor oficial YouTube (Modo DJ)
                    </p>
                  </button>
                </div>
              </div>

              {/* Multiplayer Mode Selector */}
              <div className="rounded-xl border border-white/[0.08] bg-[#0e1217] p-3.5 space-y-2">
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#8e9bad]">
                  Modalidad de dispositivos
                </p>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="flex items-center gap-2 rounded-lg border border-[#1ED760]/40 bg-[#1ED760]/10 px-2.5 py-2 text-white">
                    <Smartphone className="h-4 w-4 text-[#1ED760] shrink-0" />
                    <span className="font-semibold leading-tight">Mismo dispositivo</span>
                  </div>
                  <button
                    type="button"
                    id="setup-go-online-btn"
                    onClick={() => router.push("/online")}
                    className="flex items-center gap-2 rounded-lg border border-[#38BDF8]/35 bg-[#38BDF8]/10 px-2.5 py-2 text-[#38BDF8] transition-colors hover:bg-[#38BDF8]/20 cursor-pointer"
                  >
                    <Globe className="h-4 w-4 shrink-0" />
                    <span className="font-semibold leading-tight">Online por sala →</span>
                  </button>
                </div>
              </div>

              {submitError && (
                <div className="rounded-xl border border-[#FF525E]/35 bg-[#FF525E]/10 p-3 text-xs text-[#ff9ca3]">
                  {submitError}
                </div>
              )}

              {selectedPlaylist &&
                selectedPlaylist.totalVerified < players.length * targetSongs && (
                  <p className="text-[11px] text-[#F5A623]">
                    Nota: esta playlist tiene {selectedPlaylist.totalVerified} canciones
                    verificadas. Si se agotan antes de llegar a {targetSongs}, ganará quien
                    tenga más aciertos.
                  </p>
                )}

              <button
                type="button"
                id="setup-start-match-btn"
                onClick={handleStartMatch}
                disabled={creating || !selectedPlaylistId}
                className="flex w-full items-center justify-center gap-2.5 rounded-full bg-[#1ED760] py-4 text-base font-bold text-[#07160C] shadow-lg shadow-[#1ED760]/20 transition-all hover:bg-[#2ee870] active:scale-[0.99] disabled:opacity-50 cursor-pointer"
              >
                {creating ? (
                  <>
                    <Loader2 className="h-5 w-5 animate-spin" />
                    <span>Verificando primera canción con IA...</span>
                  </>
                ) : (
                  <>
                    <Play className="h-5 w-5 fill-current" />
                    <span>Comenzar partida</span>
                  </>
                )}
              </button>
            </section>
          </div>
        </div>
      </main>
    </div>
  );
}
