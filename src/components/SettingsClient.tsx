"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  ArrowLeft,
  CheckCircle2,
  Database,
  Info,
  KeyRound,
  Loader2,
  Play,
  Save,
  SearchCheck,
  ShieldCheck,
  Volume2,
  XCircle,
} from "lucide-react";
import { AppHeader } from "./AppHeader";
import type { SongMetadata } from "@/domain/types";
import {
  DEFAULT_USER_SETTINGS,
  loadUserSettings,
  saveUserSettings,
  type UserAppSettings,
} from "@/lib/clientSettings";

interface LiveVerifyResponse {
  geminiConfigured: boolean;
  outcome:
    | { status: "verified"; song: SongMetadata }
    | { status: "rejected"; report: { rawTitle: string; reason: string } };
}

export function SettingsClient() {
  const [settings, setSettings] = useState<UserAppSettings>(DEFAULT_USER_SETTINGS);
  const [savedNotice, setSavedNotice] = useState(false);
  const [serverInfo, setServerInfo] = useState<{
    backend: string;
    hasServerKey: boolean;
    hasGeminiKey: boolean;
    aiSources: string[];
  }>({
    backend: "sqlite",
    hasServerKey: false,
    hasGeminiKey: false,
    aiSources: [],
  });

  // Live single-track AI Verifier & Player tester (accepts YouTube Music URL or "Artist - Song")
  const [testQueryOrUrl, setTestQueryOrUrl] = useState(
    "https://music.youtube.com/watch?v=cxqDzrGnhM0&si=CUKUQtRlG8v-_O0G&drli=1"
  );
  const [testingAi, setTestingAi] = useState(false);
  const [testResult, setTestResult] = useState<LiveVerifyResponse["outcome"] | null>(null);
  const [testError, setTestError] = useState<string | null>(null);

  useEffect(() => {
    setSettings(loadUserSettings());

    Promise.all([
      fetch("/api/playlists", { cache: "no-store" }).then((r) => r.json()),
      fetch("/api/ai/status", { cache: "no-store" }).then((r) => r.json()),
    ])
      .then(
        ([plData, aiData]: [
          {
            backend?: string;
            hasServerYouTubeApiKey?: boolean;
            hasServerGeminiApiKey?: boolean;
          },
          { geminiConfigured?: boolean; sources?: string[] },
        ]) => {
          setServerInfo({
            backend: plData.backend || "sqlite",
            hasServerKey: Boolean(plData.hasServerYouTubeApiKey),
            hasGeminiKey: Boolean(aiData.geminiConfigured ?? plData.hasServerGeminiApiKey),
            aiSources: aiData.sources ?? [],
          });
        }
      )
      .catch(() => {});
  }, []);

  function handleSave(e: React.FormEvent) {
    e.preventDefault();
    saveUserSettings(settings);
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 2600);
  }

  async function handleTestAiVerifier(e: React.FormEvent) {
    e.preventDefault();
    if (!testQueryOrUrl.trim()) return;
    setTestingAi(true);
    setTestError(null);
    setTestResult(null);

    try {
      const res = await fetch("/api/ai/verify-track", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          queryOrUrl: testQueryOrUrl.trim(),
        }),
      });
      const data = (await res.json()) as LiveVerifyResponse & { error?: string };
      if (!res.ok || !data.outcome) {
        setTestError(data.error || "No se pudo ejecutar la verificación.");
        return;
      }
      setTestResult(data.outcome);
    } catch {
      setTestError("Error de red al consultar el verificador IA.");
    } finally {
      setTestingAi(false);
    }
  }

  return (
    <div className="min-h-screen flex flex-col overflow-x-clip">
      <AppHeader activeNav="settings" />

      <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-8 sm:px-6 lg:py-10 space-y-6">
        <div className="flex items-center justify-between gap-4">
          <div>
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#8e9bad] hover:text-white mb-2"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Volver al inicio</span>
            </Link>
            <h1 className="font-display text-3xl font-bold text-white">Configuración</h1>
          </div>
        </div>

        {/* Live AI Verifier Status & Single-Song Verifier + Player Lab */}
        <section className="studio-panel rounded-2xl p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <ShieldCheck className="h-5 w-5 text-[#1ED760]" />
              <h2 className="font-display text-lg font-bold text-white">
                Verificador IA de Años y Reproducción
              </h2>
            </div>

            <span
              id="settings-ai-status-pill"
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-mono-num text-xs font-bold ${
                serverInfo.hasGeminiKey
                  ? "border border-[#1ED760]/35 bg-[#1ED760]/15 text-[#1ED760]"
                  : "border border-[#38BDF8]/35 bg-[#38BDF8]/15 text-[#38BDF8]"
              }`}
            >
              {serverInfo.hasGeminiKey
                ? "Google Gemini IA Conectada"
                : "Consenso Multi-Fuente Activo (Wikidata · MusicBrainz · iTunes)"}
            </span>
          </div>

          <p className="text-xs leading-relaxed text-[#9aa6b6]">
            {serverInfo.hasGeminiKey
              ? "GEMINI_API_KEY está activa en el servidor. Cada canción se audita con Google Gemini IA cruzando Wikidata, MusicBrainz, Apple iTunes y Deezer antes de reproducirse; cualquier pista dudosa o sin audio reproducible se descarta."
              : "El verificador está activo usando consenso cruzado en vivo entre Wikidata (P577), MusicBrainz, Apple iTunes, Deezer y YouTube oEmbed. Si configuras la variable de entorno GEMINI_API_KEY en el servidor, se añade además el juez musicológico Google Gemini IA."}
          </p>

          {serverInfo.aiSources.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {serverInfo.aiSources.map((src) => (
                <span
                  key={src}
                  className="rounded-md border border-white/10 bg-white/[0.04] px-2.5 py-1 font-mono-num text-[11px] text-[#c7d1de]"
                >
                  {src}
                </span>
              ))}
            </div>
          )}

          {/* Interactive Single-Song Verifier & Player */}
          <form
            id="ai-tester-form"
            onSubmit={handleTestAiVerifier}
            className="rounded-xl border border-white/10 bg-[#0e1217] p-4 space-y-3"
          >
            <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#F5A623]">
              <SearchCheck className="h-4 w-4" />
              <span>Verificar y reproducir un enlace de YouTube Music o canción</span>
            </p>

            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                id="ai-test-query"
                type="text"
                value={testQueryOrUrl}
                onChange={(e) => setTestQueryOrUrl(e.target.value)}
                placeholder="Pega un link de YouTube Music (https://music.youtube.com/watch?v=...) o Artista - Canción"
                className="flex-1 rounded-xl border border-white/12 bg-[#141920] px-3.5 py-2.5 text-xs text-white placeholder-[#687587] focus:border-[#1ED760] focus:outline-none"
              />
              <button
                type="submit"
                id="ai-test-submit-btn"
                disabled={testingAi || !testQueryOrUrl.trim()}
                className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-full bg-[#1ED760] px-5 py-2.5 text-xs font-bold text-[#07160C] hover:bg-[#2ee870] disabled:opacity-45 cursor-pointer"
              >
                {testingAi ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Verificando...</span>
                  </>
                ) : (
                  <>
                    <Play className="h-3.5 w-3.5 fill-current" />
                    <span>Verificar canción</span>
                  </>
                )}
              </button>
            </div>

            <p className="text-[11px] text-[#8e9bad]">
              Acepta enlaces directos de YouTube Music (`watch?v=...&drli=1`, `youtu.be/...`) o
              búsquedas por texto. Solo reproduce si supera la verificación IA de año original.
            </p>

            {testError && (
              <p className="text-xs text-[#FF525E] font-medium">{testError}</p>
            )}

            {testResult?.status === "rejected" && (
              <div
                id="ai-test-rejected-card"
                className="flex items-start gap-2.5 rounded-xl border border-[#FF525E]/35 bg-[#FF525E]/10 p-3.5 text-xs text-[#ffd0d4]"
              >
                <XCircle className="h-4 w-4 shrink-0 text-[#FF525E] mt-0.5" />
                <div>
                  <p className="font-bold text-[#FF525E]">
                    Bloqueada — No se reproduce ({testResult.report.rawTitle})
                  </p>
                  <p className="mt-0.5">{testResult.report.reason}</p>
                </div>
              </div>
            )}

            {testResult?.status === "verified" && (
              <div
                id="ai-test-verified-card"
                className="rounded-xl border border-[#1ED760]/35 bg-[#1ED760]/10 p-3.5 text-xs space-y-3"
              >
                <div className="flex flex-col sm:flex-row sm:items-center gap-3.5">
                  <img
                    src={testResult.song.coverUrl}
                    alt={testResult.song.title}
                    className="h-16 w-16 shrink-0 rounded-lg object-cover border border-white/10"
                  />
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="tabular-years text-xl font-bold text-[#1ED760]">
                        {testResult.song.originalYear}
                      </span>
                      <span className="font-bold text-white">
                        {testResult.song.title} — {testResult.song.artist}
                      </span>
                      {testResult.song.aiVerification && (
                        <span className="rounded bg-[#1ED760]/20 px-2 py-0.5 font-mono-num text-[10px] font-bold text-[#1ED760]">
                          {testResult.song.aiVerification.engine === "gemini_ai_grounded"
                            ? "Gemini IA"
                            : "IA Multi-Fuente"}{" "}
                          · {Math.round(testResult.song.aiVerification.confidence * 100)}%
                        </span>
                      )}
                    </div>
                    <p className="text-[#c7d1de]">
                      {testResult.song.aiVerification?.reasoning || testResult.song.yearSource}
                    </p>
                  </div>
                </div>

                {testResult.song.previewAudioUrl && (
                  <audio
                    controls
                    src={testResult.song.previewAudioUrl}
                    className="h-8 w-full"
                  />
                )}

                {testResult.song.youtubeVideoId && (
                  <div className="overflow-hidden rounded-xl border border-white/10 bg-black">
                    <iframe
                      className="h-48 w-full"
                      src={`https://www.youtube.com/embed/${testResult.song.youtubeVideoId}?rel=0`}
                      title={`${testResult.song.title} — ${testResult.song.artist}`}
                      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                      allowFullScreen
                    />
                  </div>
                )}
              </div>
            )}
          </form>
        </section>

        <form onSubmit={handleSave} className="studio-panel rounded-2xl p-6 space-y-6">
          {/* YouTube Data API v3 Key */}
          <div className="space-y-2.5">
            <label
              htmlFor="settings-yt-key"
              className="flex items-center gap-2 text-sm font-bold text-white"
            >
              <KeyRound className="h-4 w-4 text-[#F5A623]" />
              <span>Clave oficial YouTube Data API v3 (opcional)</span>
            </label>
            <input
              id="settings-yt-key"
              type="password"
              value={settings.youtubeApiKey}
              onChange={(e) =>
                setSettings((prev) => ({ ...prev, youtubeApiKey: e.target.value }))
              }
              placeholder="AIzaSy..."
              className="w-full rounded-xl border border-white/12 bg-[#0e1217] px-4 py-3 font-mono-num text-sm text-white placeholder-[#5a6678] focus:border-[#1ED760] focus:outline-none"
            />
            <p className="text-xs leading-relaxed text-[#8e9bad]">
              {serverInfo.hasServerKey
                ? "El servidor ya tiene configurada una variable YOUTUBE_API_KEY activa."
                : "Sin API Key, CronoBeat ya importa automáticamente playlists públicas grandes (hasta 100 canciones) desde YouTube Music, además de enlaces individuales y las playlists verificadas integradas. Añadir una clave gratuita de Google Cloud (YouTube Data API v3) es opcional para importar más de 100 canciones o metadatos extendidos."}
            </p>
          </div>

          {/* Default Audio / Playback Settings */}
          <div className="grid gap-5 sm:grid-cols-2 border-t border-white/[0.08] pt-5">
            <div className="space-y-2">
              <label
                htmlFor="settings-playback-mode"
                className="block text-sm font-bold text-white"
              >
                Reproductor por defecto
              </label>
              <select
                id="settings-playback-mode"
                value={settings.defaultPlaybackPreference}
                onChange={(e) =>
                  setSettings((prev) => ({
                    ...prev,
                    defaultPlaybackPreference: e.target
                      .value as UserAppSettings["defaultPlaybackPreference"],
                  }))
                }
                className="w-full rounded-xl border border-white/12 bg-[#0e1217] px-3.5 py-2.5 text-sm text-white focus:border-[#1ED760] focus:outline-none"
              >
                <option value="spoiler_free_audio">
                  Audio Sin Spoilers (Vista previa oficial)
                </option>
                <option value="youtube_iframe">
                  Reproductor Oficial YouTube IFrame (Modo DJ)
                </option>
              </select>
            </div>

            <div className="space-y-2">
              <label
                htmlFor="settings-clip-duration"
                className="block text-sm font-bold text-white"
              >
                Duración de fragmento por defecto
              </label>
              <select
                id="settings-clip-duration"
                value={settings.defaultClipDuration}
                onChange={(e) =>
                  setSettings((prev) => ({
                    ...prev,
                    defaultClipDuration: Number(e.target.value),
                  }))
                }
                className="w-full rounded-xl border border-white/12 bg-[#0e1217] px-3.5 py-2.5 text-sm text-white focus:border-[#1ED760] focus:outline-none"
              >
                <option value={15}>15 segundos</option>
                <option value={20}>20 segundos</option>
                <option value={30}>30 segundos</option>
                <option value={45}>45 segundos</option>
                <option value={0}>Fragmento completo</option>
              </select>
            </div>
          </div>

          <div className="space-y-2 border-t border-white/[0.08] pt-5">
            <div className="flex items-center justify-between text-sm">
              <span className="flex items-center gap-2 font-bold text-white">
                <Volume2 className="h-4 w-4 text-[#1ED760]" />
                <span>Volumen predeterminado</span>
              </span>
              <span className="font-mono-num font-bold text-[#1ED760]">
                {settings.volume}%
              </span>
            </div>
            <input
              type="range"
              min={10}
              max={100}
              value={settings.volume}
              onChange={(e) =>
                setSettings((prev) => ({ ...prev, volume: Number(e.target.value) }))
              }
              className="w-full accent-[#1ED760]"
            />
          </div>

          <div className="flex items-center justify-between gap-4 pt-2">
            {savedNotice ? (
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#1ED760]">
                <CheckCircle2 className="h-4 w-4" />
                Preferencias guardadas en este navegador
              </span>
            ) : (
              <span />
            )}

            <button
              type="submit"
              id="settings-save-btn"
              className="inline-flex items-center gap-2 rounded-full bg-[#1ED760] px-6 py-2.5 text-sm font-bold text-[#07160C] transition-colors hover:bg-[#2ee870] cursor-pointer"
            >
              <Save className="h-4 w-4" />
              <span>Guardar cambios</span>
            </button>
          </div>
        </form>

        {/* Transparent Technical Integration Notes (Sections 6, 7 & 13) */}
        <section className="studio-card rounded-2xl p-6 space-y-4">
          <div className="flex items-center gap-2 text-white">
            <Info className="h-5 w-5 text-[#38BDF8]" />
            <h2 className="font-display text-lg font-bold">
              Arquitectura de integración con YouTube Music y Verificación IA
            </h2>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 text-xs leading-relaxed text-[#9aa6b6]">
            <div className="rounded-xl bg-white/[0.03] p-4 space-y-1.5">
              <p className="font-bold text-white flex items-center gap-1.5">
                <ShieldCheck className="h-4 w-4 text-[#1ED760]" />
                <span>YouTube Data API v3 + IFrame Player API</span>
              </p>
              <p>
                YouTube Music comparte los IDs de playlist oficiales de YouTube, accesibles
                vía YouTube Data API v3 y reproducibles con YouTube IFrame Player API
                respetando sus condiciones de uso. Antes de reproducir cualquier pista, el
                guardián IA comprueba en vivo que el stream de audio o el embed oficial de
                YouTube responda correctamente.
              </p>
            </div>

            <div className="rounded-xl bg-white/[0.03] p-4 space-y-1.5">
              <p className="font-bold text-white flex items-center gap-1.5">
                <Database className="h-4 w-4 text-[#F5A623]" />
                <span>Auditoría IA canción por canción y Persistencia</span>
              </p>
              <p>
                Cada turno pasa por el verificador{" "}
                <strong className="text-white">Google Gemini IA</strong> +{" "}
                <strong className="text-white">Wikidata (P577)</strong> +{" "}
                <strong className="text-white">MusicBrainz</strong> +{" "}
                <strong className="text-white">Apple iTunes</strong>, descartando covers,
                directos, remasterizaciones y pistas con año dudoso. Base de datos activa:{" "}
                <span className="font-mono-num text-white">
                  {serverInfo.backend === "postgresql"
                    ? "PostgreSQL / Supabase"
                    : "SQLite local (esquema PostgreSQL listo en supabase/migrations/)"}
                </span>
                .
              </p>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
