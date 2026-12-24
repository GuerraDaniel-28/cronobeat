"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Globe,
  KeyRound,
  Link2,
  Loader2,
  Music2,
  PlusCircle,
  ShieldCheck,
  Smartphone,
  Target,
  Users,
} from "lucide-react";
import { AppHeader } from "./AppHeader";
import { PLAYER_ACCENT_PALETTE } from "@/domain/gameEngine";
import type { GameMode } from "@/domain/types";
import { getOrCreateDeviceSessionId, loadUserSettings } from "@/lib/clientSettings";

interface PlaylistSummary {
  id: string;
  title: string;
  description: string;
  totalVerified: number;
  minYear: number | null;
  maxYear: number | null;
}

export function OnlineHubClient() {
  const router = useRouter();

  // Join existing room
  const [joinCode, setJoinCode] = useState("");
  const [joinName, setJoinName] = useState("");
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);

  // Create new online room
  const [hostName, setHostName] = useState("Anfitrión");
  const [hostColor, setHostColor] = useState<string>(PLAYER_ACCENT_PALETTE[0]);
  const [playlists, setPlaylists] = useState<PlaylistSummary[]>([]);
  const [selectedPlaylistId, setSelectedPlaylistId] = useState("");
  const [loadingPlaylists, setLoadingPlaylists] = useState(true);
  const [playlistUrl, setPlaylistUrl] = useState("");
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [importNote, setImportNote] = useState<string | null>(null);
  const [targetSongs, setTargetSongs] = useState(8);
  const [clipDurationSeconds, setClipDurationSeconds] = useState(30);
  const [gameMode, setGameMode] = useState<GameMode>("cascade_steal");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  useEffect(() => {
    async function loadPlaylists() {
      try {
        const res = await fetch("/api/playlists", { cache: "no-store" });
        if (!res.ok) return;
        const data = (await res.json()) as { playlists: PlaylistSummary[] };
        setPlaylists(data.playlists ?? []);
        if (data.playlists?.[0]) {
          setSelectedPlaylistId(data.playlists[0].id);
        }
      } finally {
        setLoadingPlaylists(false);
      }
    }
    loadPlaylists();
  }, []);

  async function handleJoinRoom(e: React.FormEvent) {
    e.preventDefault();
    const cleanCode = joinCode.trim().toUpperCase();
    const cleanName = joinName.trim();
    if (cleanCode.length < 4) {
      setJoinError("Introduce el código de 6 caracteres de la sala.");
      return;
    }
    if (!cleanName) {
      setJoinError("Escribe tu nombre para unirte.");
      return;
    }

    setJoining(true);
    setJoinError(null);
    try {
      const deviceSessionId = getOrCreateDeviceSessionId();
      const res = await fetch(`/api/rooms/${encodeURIComponent(cleanCode)}/join`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: cleanName,
          deviceSessionId,
        }),
      });
      const data = (await res.json()) as { error?: string; room?: { roomCode: string } };
      if (!res.ok || !data.room) {
        setJoinError(data.error || "No pudimos unirte a la sala.");
        return;
      }
      router.push(`/room/${data.room.roomCode}`);
    } catch {
      setJoinError("Error de red al conectar con la sala.");
    } finally {
      setJoining(false);
    }
  }

  async function handleCreateRoom(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedPlaylistId) {
      setCreateError("Selecciona una playlist verificada.");
      return;
    }
    setCreating(true);
    setCreateError(null);
    try {
      const deviceSessionId = getOrCreateDeviceSessionId();
      const res = await fetch("/api/rooms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          hostName: hostName.trim() || "Anfitrión",
          hostAccentColor: hostColor,
          deviceSessionId,
          playlistId: selectedPlaylistId,
          targetSongs,
          clipDurationSeconds,
          gameMode,
          playbackPreference: "spoiler_free_audio",
        }),
      });
      const data = (await res.json()) as { error?: string; room?: { roomCode: string } };
      if (!res.ok || !data.room) {
        setCreateError(data.error || "No se pudo crear la sala online.");
        return;
      }
      router.push(`/room/${data.room.roomCode}`);
    } catch {
      setCreateError("Error de conexión al crear la sala.");
    } finally {
      setCreating(false);
    }
  }

  async function handleImportPlaylist() {
    const trimmed = playlistUrl.trim();
    if (!trimmed || importing) return;
    setImporting(true);
    setImportError(null);
    setImportNote(null);
    setCreateError(null);

    try {
      const settings = loadUserSettings();
      const res = await fetch("/api/playlists/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url: trimmed,
          apiKey: settings.youtubeApiKey || undefined,
          maxTracks: 150,
        }),
      });
      const data = (await res.json()) as {
        error?: string;
        playlist?: PlaylistSummary;
        providerNote?: string;
      };
      if (!res.ok || !data.playlist) {
        setImportError(data.error || "No se pudo importar este enlace de playlist.");
        return;
      }

      const imported = data.playlist;
      setPlaylists((prev) => [imported, ...prev.filter((p) => p.id !== imported.id)]);
      setSelectedPlaylistId(imported.id);
      setImportNote(
        data.providerNote ||
          `Playlist lista: ${imported.totalVerified} canciones importadas y preparadas.`
      );
      setPlaylistUrl("");
    } catch {
      setImportError("Error de red al importar la playlist de YouTube Music.");
    } finally {
      setImporting(false);
    }
  }

  return (
    <div className="min-h-screen flex flex-col overflow-x-clip">
      <AppHeader activeNav="online" />

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 lg:py-10 space-y-8">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="font-mono-num text-xs font-semibold uppercase tracking-[0.2em] text-[#38BDF8]">
              Multijugador en tiempo real
            </p>
            <h1 className="font-display text-3xl font-bold tracking-tight text-white sm:text-4xl">
              Salas Online por código
            </h1>
          </div>
          <div className="inline-flex items-center gap-2 rounded-full border border-[#38BDF8]/30 bg-[#38BDF8]/10 px-4 py-1.5 text-xs font-medium text-[#38BDF8]">
            <Smartphone className="h-3.5 w-3.5 shrink-0" />
            <span>Cada jugador entra desde su propio teléfono o navegador</span>
          </div>
        </div>

        <div className="grid gap-6 lg:grid-cols-12">
          {/* Join Room Card */}
          <section className="studio-panel rounded-2xl p-5 sm:p-6 lg:col-span-5 space-y-5 h-fit">
            <div className="flex items-center gap-2.5">
              <KeyRound className="h-5 w-5 text-[#38BDF8]" />
              <h2 className="font-display text-xl font-bold text-white">
                Unirme a una sala
              </h2>
            </div>
            <p className="text-xs leading-relaxed text-[#9aa6b6]">
              Pide el código de 6 letras al anfitrión, escribe tu nombre y entra al lobby en
              tiempo real desde tu teléfono.
            </p>

            <form onSubmit={handleJoinRoom} className="space-y-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="online-join-code"
                  className="block text-xs font-semibold text-[#c7d1de]"
                >
                  Código de sala
                </label>
                <input
                  id="online-join-code"
                  type="text"
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value.toUpperCase().slice(0, 6))}
                  placeholder="Ej. K8M4P2"
                  maxLength={6}
                  className="w-full rounded-xl border border-white/15 bg-[#0e1217] px-4 py-3 font-mono-num text-lg font-bold tracking-[0.25em] uppercase text-white placeholder-[#596577] focus:border-[#38BDF8] focus:outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="online-join-name"
                  className="block text-xs font-semibold text-[#c7d1de]"
                >
                  Tu nombre
                </label>
                <input
                  id="online-join-name"
                  type="text"
                  value={joinName}
                  onChange={(e) => setJoinName(e.target.value)}
                  placeholder="Ej. Sofía"
                  maxLength={28}
                  className="w-full rounded-xl border border-white/15 bg-[#0e1217] px-4 py-2.5 text-sm font-semibold text-white placeholder-[#596577] focus:border-[#38BDF8] focus:outline-none"
                />
              </div>

              {joinError && (
                <div className="flex items-start gap-2 rounded-xl border border-[#FF525E]/35 bg-[#FF525E]/10 p-3 text-xs text-[#ff9ca3]">
                  <AlertCircle className="h-4 w-4 shrink-0 text-[#FF525E]" />
                  <span>{joinError}</span>
                </div>
              )}

              <button
                type="submit"
                id="online-join-submit-btn"
                disabled={joining}
                className="flex w-full items-center justify-center gap-2 rounded-full bg-[#38BDF8] py-3.5 text-sm font-bold text-[#05141d] transition-colors hover:bg-[#5ccbfa] disabled:opacity-50 cursor-pointer"
              >
                {joining ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Conectando...</span>
                  </>
                ) : (
                  <>
                    <span>Entrar a la sala</span>
                    <ArrowRight className="h-4 w-4" />
                  </>
                )}
              </button>
            </form>
          </section>

          {/* Create Room Card */}
          <section className="studio-panel rounded-2xl p-5 sm:p-6 lg:col-span-7 space-y-5">
            <div className="flex items-center gap-2.5">
              <Globe className="h-5 w-5 text-[#1ED760]" />
              <h2 className="font-display text-xl font-bold text-white">
                Crear nueva sala online
              </h2>
            </div>

            <form onSubmit={handleCreateRoom} className="space-y-5">
              {/* Host Name + Color */}
              <div className="space-y-2">
                <label
                  htmlFor="online-host-name"
                  className="block text-xs font-semibold text-[#c7d1de]"
                >
                  Tu nombre (Anfitrión)
                </label>
                <div className="flex items-center gap-2.5">
                  <input
                    id="online-host-name"
                    type="text"
                    value={hostName}
                    onChange={(e) => setHostName(e.target.value)}
                    maxLength={28}
                    className="flex-1 rounded-xl border border-white/15 bg-[#0e1217] px-4 py-2.5 text-sm font-semibold text-white focus:border-[#1ED760] focus:outline-none"
                  />
                  <div className="flex items-center gap-1.5">
                    {PLAYER_ACCENT_PALETTE.slice(0, 5).map((color) => (
                      <button
                        key={color}
                        type="button"
                        onClick={() => setHostColor(color)}
                        aria-label={`Color ${color}`}
                        className={`h-7 w-7 rounded-full border-2 transition-transform cursor-pointer ${
                          hostColor === color
                            ? "scale-110 border-white"
                            : "border-transparent opacity-65 hover:opacity-100"
                        }`}
                        style={{ backgroundColor: color }}
                      />
                    ))}
                  </div>
                </div>
              </div>

              {/* Playlist selector + YouTube Music link importer */}
              <div className="space-y-3">
                <p className="flex items-center gap-1.5 text-xs font-semibold text-[#c7d1de]">
                  <Music2 className="h-3.5 w-3.5 text-[#1ED760]" />
                  <span>Playlist verificada o enlace de YouTube Music</span>
                </p>

                <div className="rounded-xl border border-white/10 bg-[#0e1217] p-3 space-y-2.5">
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <div className="relative flex-1 min-w-0">
                      <Link2 className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#687587]" />
                      <input
                        id="online-playlist-url"
                        type="text"
                        value={playlistUrl}
                        onChange={(e) => setPlaylistUrl(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            handleImportPlaylist();
                          }
                        }}
                        placeholder="Pega enlace de playlist o canción de YouTube Music..."
                        className="w-full rounded-xl border border-white/12 bg-[#141920] py-2.5 pl-9 pr-3 text-xs text-white placeholder-[#596577] focus:border-[#1ED760] focus:outline-none"
                      />
                    </div>
                    <button
                      type="button"
                      id="online-import-playlist-btn"
                      disabled={importing || !playlistUrl.trim()}
                      onClick={handleImportPlaylist}
                      className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-white/10 px-4 py-2.5 text-xs font-bold text-white transition-colors hover:bg-[#1ED760] hover:text-[#07160C] disabled:opacity-45 cursor-pointer"
                    >
                      {importing ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          <span>Importando...</span>
                        </>
                      ) : (
                        <>
                          <ShieldCheck className="h-3.5 w-3.5" />
                          <span>Importar</span>
                        </>
                      )}
                    </button>
                  </div>

                  {importError && (
                    <div className="flex items-start gap-2 rounded-lg border border-[#FF525E]/30 bg-[#FF525E]/10 px-3 py-2 text-[11px] text-[#ff9ca3]">
                      <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5 text-[#FF525E]" />
                      <span>{importError}</span>
                    </div>
                  )}

                  {importNote && (
                    <div className="flex items-start gap-2 rounded-lg border border-[#1ED760]/30 bg-[#1ED760]/10 px-3 py-2 text-[11px] text-[#b9f7ce]">
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0 mt-0.5 text-[#1ED760]" />
                      <span>{importNote}</span>
                    </div>
                  )}
                </div>

                {loadingPlaylists ? (
                  <div className="rounded-xl bg-white/[0.03] p-4 text-center text-xs text-[#8e9bad]">
                    Cargando playlists verificadas...
                  </div>
                ) : (
                  <div className="grid max-h-52 gap-2 overflow-y-auto pr-1">
                    {playlists.map((pl) => {
                      const active = pl.id === selectedPlaylistId;
                      return (
                        <button
                          key={pl.id}
                          type="button"
                          onClick={() => setSelectedPlaylistId(pl.id)}
                          className={`rounded-xl border p-3 text-left transition-all cursor-pointer ${
                            active
                              ? "border-[#1ED760] bg-[#1ED760]/10"
                              : "border-white/10 bg-[#10141a] hover:border-white/25"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate text-xs font-bold text-white">
                              {pl.title}
                            </span>
                            <span className="shrink-0 rounded bg-white/[0.08] px-1.5 py-0.5 font-mono-num text-[10px] text-[#d2dbe6]">
                              {pl.totalVerified} temas
                            </span>
                          </div>
                          {pl.minYear && pl.maxYear && (
                            <p className="mt-1 font-mono-num text-[11px] text-[#F5A623]">
                              {pl.minYear} – {pl.maxYear}
                            </p>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Target songs + Clip + Mode */}
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <p className="flex items-center gap-1.5 text-xs font-semibold text-[#c7d1de]">
                    <Target className="h-3.5 w-3.5 text-[#1ED760]" />
                    <span>Canciones para ganar: {targetSongs}</span>
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {[5, 7, 8, 10, 12].map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => setTargetSongs(n)}
                        className={`rounded-lg px-3 py-1.5 font-mono-num text-xs font-bold cursor-pointer ${
                          targetSongs === n
                            ? "bg-[#1ED760] text-[#07160C]"
                            : "bg-white/[0.06] text-[#c7d1de]"
                        }`}
                      >
                        {n}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-2">
                  <p className="flex items-center gap-1.5 text-xs font-semibold text-[#c7d1de]">
                    <Clock className="h-3.5 w-3.5 text-[#F5A623]" />
                    <span>Duración del fragmento</span>
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      { s: 15, l: "15s" },
                      { s: 20, l: "20s" },
                      { s: 30, l: "30s" },
                      { s: 0, l: "Full" },
                    ].map((opt) => (
                      <button
                        key={opt.s}
                        type="button"
                        onClick={() => setClipDurationSeconds(opt.s)}
                        className={`rounded-lg px-3 py-1.5 text-xs font-bold cursor-pointer ${
                          clipDurationSeconds === opt.s
                            ? "bg-[#F5A623] text-[#171104]"
                            : "bg-white/[0.06] text-[#c7d1de]"
                        }`}
                      >
                        {opt.l}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="space-y-2">
                <p className="flex items-center gap-1.5 text-xs font-semibold text-[#c7d1de]">
                  <Users className="h-3.5 w-3.5 text-[#1ED760]" />
                  <span>Modalidad</span>
                </p>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: "cascade_steal", label: "Robo en cascada" },
                      { id: "standard", label: "Clásico" },
                      { id: "expert", label: "Experto (-1)" },
                    ] as const
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setGameMode(m.id)}
                      className={`rounded-xl border px-2.5 py-2 text-xs font-bold cursor-pointer ${
                        gameMode === m.id
                          ? "border-[#1ED760] bg-[#1ED760]/12 text-white"
                          : "border-white/10 bg-[#10141a] text-[#9aa6b6]"
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>

              {createError && (
                <div className="flex items-start gap-2 rounded-xl border border-[#FF525E]/35 bg-[#FF525E]/10 p-3 text-xs text-[#ff9ca3]">
                  <AlertCircle className="h-4 w-4 shrink-0 text-[#FF525E]" />
                  <span>{createError}</span>
                </div>
              )}

              <button
                type="submit"
                id="online-create-room-btn"
                disabled={creating || !selectedPlaylistId}
                className="flex w-full items-center justify-center gap-2 rounded-full bg-[#1ED760] py-3.5 text-sm font-bold text-[#07160C] shadow-lg shadow-[#1ED760]/15 transition-all hover:bg-[#2ee870] disabled:opacity-50 cursor-pointer"
              >
                {creating ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Creando sala...</span>
                  </>
                ) : (
                  <>
                    <PlusCircle className="h-4 w-4" />
                    <span>Crear sala online y obtener código</span>
                  </>
                )}
              </button>
            </form>
          </section>
        </div>
      </main>
    </div>
  );
}
