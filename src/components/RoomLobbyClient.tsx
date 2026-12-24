"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  Check,
  Copy,
  Crown,
  Globe,
  Loader2,
  Play,
  Share2,
  Users,
} from "lucide-react";
import { AppHeader } from "./AppHeader";
import { PLAYER_ACCENT_PALETTE } from "@/domain/gameEngine";
import type { OnlineRoomState } from "@/domain/types";
import {
  getOrCreateDeviceSessionId,
  saveLastActiveMatchId,
  saveMatchSnapshot,
} from "@/lib/clientSettings";

interface RoomLobbyClientProps {
  roomCode: string;
}

export function RoomLobbyClient({ roomCode }: RoomLobbyClientProps) {
  const router = useRouter();
  const normalizedCode = roomCode.trim().toUpperCase();

  const [deviceSessionId, setDeviceSessionId] = useState<string>("");
  const [room, setRoom] = useState<OnlineRoomState | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [guestName, setGuestName] = useState("");
  const [guestColor, setGuestColor] = useState<string>(PLAYER_ACCENT_PALETTE[1]);
  const [joining, setJoining] = useState(false);
  const [starting, setStarting] = useState(false);
  const [copiedType, setCopiedType] = useState<"code" | "link" | null>(null);

  useEffect(() => {
    setDeviceSessionId(getOrCreateDeviceSessionId());
  }, []);

  const fetchRoom = useCallback(async () => {
    if (!deviceSessionId) return;
    try {
      const res = await fetch(
        `/api/rooms/${encodeURIComponent(normalizedCode)}?deviceSessionId=${encodeURIComponent(
          deviceSessionId
        )}`,
        { cache: "no-store" }
      );
      const data = (await res.json()) as { room?: OnlineRoomState; error?: string };
      if (!res.ok || !data.room) {
        setError(data.error || "Sala no encontrada.");
        return;
      }
      setRoom(data.room);
      setError(null);

      // Auto-redirect all connected devices when the host launches the match!
      if (data.room.status === "playing" && data.room.matchId) {
        saveLastActiveMatchId(data.room.matchId);
        router.replace(`/play/${data.room.matchId}`);
      }
    } catch {
      setError("Error de red al sincronizar la sala.");
    } finally {
      setLoading(false);
    }
  }, [normalizedCode, deviceSessionId, router]);

  useEffect(() => {
    if (!deviceSessionId) return;
    fetchRoom();
    const interval = setInterval(fetchRoom, 1600);
    return () => clearInterval(interval);
  }, [deviceSessionId, fetchRoom]);

  const myParticipant = room?.participants.find(
    (p) => p.deviceSessionId === deviceSessionId
  );
  const isHost = room?.hostDeviceSessionId === deviceSessionId;

  async function handleJoinFromLink(e: React.FormEvent) {
    e.preventDefault();
    if (!guestName.trim() || !deviceSessionId) return;
    setJoining(true);
    setError(null);
    try {
      const res = await fetch(`/api/rooms/${encodeURIComponent(normalizedCode)}/join`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: guestName.trim(),
          accentColor: guestColor,
          deviceSessionId,
        }),
      });
      const data = (await res.json()) as { room?: OnlineRoomState; error?: string };
      if (!res.ok || !data.room) {
        setError(data.error || "No pudimos unirte a la sala.");
        return;
      }
      setRoom(data.room);
    } catch {
      setError("Error de conexión al unirte.");
    } finally {
      setJoining(false);
    }
  }

  async function handleStartOnlineMatch() {
    if (!deviceSessionId || starting) return;
    setStarting(true);
    setError(null);
    try {
      const res = await fetch(`/api/rooms/${encodeURIComponent(normalizedCode)}/start`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deviceSessionId }),
      });
      const data = (await res.json()) as {
        room?: OnlineRoomState;
        match?: { id: string };
        matchSnapshot?: string;
        error?: string;
      };
      if (!res.ok || !data.match) {
        setError(data.error || "No se pudo iniciar la partida online.");
        return;
      }
      saveLastActiveMatchId(data.match.id);
      if (data.matchSnapshot) {
        saveMatchSnapshot(data.match.id, data.matchSnapshot);
      }
      router.push(`/play/${data.match.id}`);
    } catch {
      setError("Error de red al iniciar la partida.");
    } finally {
      setStarting(false);
    }
  }

  async function copyToClipboard(type: "code" | "link") {
    const text =
      type === "code"
        ? normalizedCode
        : typeof window !== "undefined"
          ? `${window.location.origin}/room/${normalizedCode}`
          : normalizedCode;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedType(type);
      setTimeout(() => setCopiedType(null), 2000);
    } catch {
      // Clipboard fallback ignored
    }
  }

  async function shareInvite() {
    if (typeof window === "undefined") return;
    const shareUrl = `${window.location.origin}/room/${normalizedCode}`;
    if (navigator.share) {
      try {
        await navigator.share({
          title: `CronoBeat — Sala ${normalizedCode}`,
          text: `¡Únete a mi partida online de CronoBeat! Código de sala: ${normalizedCode}`,
          url: shareUrl,
        });
        return;
      } catch {
        // User cancelled share sheet
      }
    }
    copyToClipboard("link");
  }

  if (loading) {
    return (
      <div className="min-h-screen flex flex-col">
        <AppHeader activeNav="online" />
        <div className="flex flex-1 items-center justify-center gap-2.5 p-8 text-sm text-[#9aa6b6]">
          <Loader2 className="h-5 w-5 animate-spin text-[#38BDF8]" />
          <span>Conectando a la sala {normalizedCode}...</span>
        </div>
      </div>
    );
  }

  if (!room) {
    return (
      <div className="min-h-screen flex flex-col">
        <AppHeader activeNav="online" />
        <div className="mx-auto max-w-md flex-1 flex flex-col items-center justify-center p-6 text-center space-y-4">
          <AlertCircle className="h-10 w-10 text-[#FF525E]" />
          <h1 className="font-display text-2xl font-bold text-white">Sala no encontrada</h1>
          <p className="text-sm text-[#9aa6b6]">
            {error || `No existe una sala activa con el código ${normalizedCode}.`}
          </p>
          <Link
            href="/online"
            className="rounded-full bg-[#38BDF8] px-6 py-2.5 text-sm font-bold text-[#05141d]"
          >
            Volver a salas online
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col overflow-x-clip">
      <AppHeader activeNav="online" />

      <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-8 sm:px-6 space-y-6">
        {/* Room Code Hero Banner */}
        <section className="studio-panel rounded-2xl p-6 text-center space-y-4">
          <div className="inline-flex items-center gap-1.5 rounded-full border border-[#38BDF8]/35 bg-[#38BDF8]/12 px-3 py-1 text-xs font-bold text-[#38BDF8]">
            <Globe className="h-3.5 w-3.5" />
            <span>SALA ONLINE EN ESPERA · SINCRONIZACIÓN ACTIVA</span>
          </div>

          <div>
            <p className="text-xs uppercase tracking-[0.2em] text-[#8e9bad]">
              Código para compartir
            </p>
            <p
              id="room-lobby-code"
              className="mt-1 font-mono-num text-4xl font-bold tracking-[0.3em] text-white sm:text-5xl"
            >
              {room.roomCode}
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={() => copyToClipboard("code")}
              className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.05] px-4 py-2 text-xs font-bold text-white hover:bg-white/[0.1] cursor-pointer"
            >
              {copiedType === "code" ? (
                <Check className="h-3.5 w-3.5 text-[#1ED760]" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              <span>{copiedType === "code" ? "Código copiado" : "Copiar código"}</span>
            </button>

            <button
              type="button"
              onClick={shareInvite}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#38BDF8] px-4 py-2 text-xs font-bold text-[#05141d] hover:bg-[#5ccbfa] cursor-pointer"
            >
              <Share2 className="h-3.5 w-3.5" />
              <span>
                {copiedType === "link" ? "Enlace copiado" : "Compartir enlace de invitación"}
              </span>
            </button>
          </div>

          <p className="text-xs text-[#9aa6b6]">
            Playlist: <strong className="text-white">{room.playlistTitle}</strong> · Meta:{" "}
            <strong className="text-[#1ED760]">{room.config.targetSongs} canciones</strong> ·
            Fragmento:{" "}
            <strong className="text-white">
              {room.config.clipDurationSeconds === 0
                ? "Completo"
                : `${room.config.clipDurationSeconds}s`}
            </strong>
          </p>
        </section>

        {/* Join form if visitor opened shared link directly */}
        {!myParticipant && (
          <section className="studio-panel rounded-2xl p-5 sm:p-6 space-y-4 border border-[#38BDF8]/35">
            <h2 className="font-display text-lg font-bold text-white">
              Únete a esta sala desde tu dispositivo
            </h2>
            <form onSubmit={handleJoinFromLink} className="space-y-3">
              <div className="flex flex-col gap-3 sm:flex-row">
                <input
                  id="lobby-guest-name"
                  type="text"
                  value={guestName}
                  onChange={(e) => setGuestName(e.target.value)}
                  placeholder="Tu nombre de jugador"
                  maxLength={28}
                  className="flex-1 rounded-xl border border-white/15 bg-[#0e1217] px-4 py-2.5 text-sm font-semibold text-white placeholder-[#596577] focus:border-[#38BDF8] focus:outline-none"
                />
                <div className="flex items-center gap-1.5">
                  {PLAYER_ACCENT_PALETTE.slice(0, 5).map((color) => (
                    <button
                      key={color}
                      type="button"
                      onClick={() => setGuestColor(color)}
                      className={`h-7 w-7 rounded-full border-2 cursor-pointer ${
                        guestColor === color ? "border-white scale-110" : "border-transparent opacity-60"
                      }`}
                      style={{ backgroundColor: color }}
                    />
                  ))}
                </div>
                <button
                  type="submit"
                  id="lobby-guest-join-btn"
                  disabled={joining || !guestName.trim()}
                  className="rounded-xl bg-[#1ED760] px-5 py-2.5 text-sm font-bold text-[#07160C] hover:bg-[#2ee870] disabled:opacity-50 cursor-pointer"
                >
                  {joining ? "Entrando..." : "Unirme"}
                </button>
              </div>
            </form>
          </section>
        )}

        {/* Connected Players List */}
        <section className="studio-panel rounded-2xl p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 font-display text-lg font-bold text-white">
              <Users className="h-5 w-5 text-[#1ED760]" />
              <span>Jugadores conectados ({room.participants.length}/12)</span>
            </h2>
            <span className="inline-flex items-center gap-1.5 text-xs text-[#1ED760]">
              <span className="h-2 w-2 rounded-full bg-[#1ED760] animate-pulse" />
              En vivo
            </span>
          </div>

          <div className="grid gap-2.5 sm:grid-cols-2">
            {room.participants.map((p, idx) => {
              const isMe = p.deviceSessionId === deviceSessionId;
              return (
                <div
                  key={p.id}
                  className={`flex items-center justify-between gap-3 rounded-xl border px-3.5 py-3 ${
                    isMe
                      ? "border-[#1ED760]/45 bg-[#1ED760]/10"
                      : "border-white/10 bg-[#10141a]"
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className="h-4 w-4 shrink-0 rounded-full"
                      style={{ backgroundColor: p.accentColor }}
                    />
                    <span className="truncate text-sm font-bold text-white">
                      {p.name}
                    </span>
                    {isMe && (
                      <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-bold text-[#1ED760]">
                        TÚ
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 text-xs text-[#8e9bad]">
                    {p.isHost ? (
                      <span className="inline-flex items-center gap-1 font-semibold text-[#F5A623]">
                        <Crown className="h-3.5 w-3.5" />
                        Anfitrión
                      </span>
                    ) : (
                      <span className="font-mono-num">#{idx + 1}</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {error && (
            <div className="flex items-start gap-2 rounded-xl border border-[#FF525E]/35 bg-[#FF525E]/10 p-3 text-xs text-[#ff9ca3]">
              <AlertCircle className="h-4 w-4 shrink-0 text-[#FF525E]" />
              <span>{error}</span>
            </div>
          )}

          {isHost ? (
            <div className="pt-2 space-y-2">
              <button
                type="button"
                id="room-start-match-btn"
                disabled={starting || room.participants.length < 2}
                onClick={handleStartOnlineMatch}
                className="flex w-full items-center justify-center gap-2 rounded-full bg-[#1ED760] py-4 text-base font-bold text-[#07160C] shadow-lg shadow-[#1ED760]/20 hover:bg-[#2ee870] disabled:opacity-45 cursor-pointer"
              >
                {starting ? (
                  <>
                    <Loader2 className="h-5 w-5 animate-spin" />
                    <span>Verificando primera canción con IA...</span>
                  </>
                ) : (
                  <>
                    <Play className="h-5 w-5 fill-current" />
                    <span>
                      {room.participants.length < 2
                        ? "Esperando al menos 1 jugador más..."
                        : `Iniciar partida online (${room.participants.length} jugadores)`}
                    </span>
                  </>
                )}
              </button>
            </div>
          ) : (
            <div className="rounded-xl border border-white/10 bg-[#0e1217] p-4 text-center text-xs text-[#9aa6b6]">
              Esperando a que el anfitrión inicie la partida. Tu pantalla cambiará
              automáticamente en cuanto comience.
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
