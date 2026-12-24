"use client";

import { useState } from "react";
import {
  ArrowRight,
  CheckCircle2,
  ExternalLink,
  GitFork,
  Loader2,
  ShieldCheck,
  Trophy,
  Video,
  XCircle,
  Zap,
} from "lucide-react";
import type { RevealPayload } from "@/domain/types";

interface RevealModalProps {
  reveal: RevealPayload;
  hasWinner: boolean;
  winnerName?: string;
  onContinue: () => void;
  loading?: boolean;
}

const CONFETTI_PIECES = [
  { color: "#1ED760", tx: "-120px", ty: "-85px", rot: "160deg", left: "48%" },
  { color: "#F5A623", tx: "110px", ty: "-95px", rot: "-190deg", left: "52%" },
  { color: "#38BDF8", tx: "-80px", ty: "-125px", rot: "220deg", left: "46%" },
  { color: "#1ED760", tx: "85px", ty: "-115px", rot: "-140deg", left: "54%" },
  { color: "#FF525E", tx: "-150px", ty: "-45px", rot: "300deg", left: "45%" },
  { color: "#A3E635", tx: "145px", ty: "-55px", rot: "-260deg", left: "55%" },
  { color: "#F5A623", tx: "-35px", ty: "-135px", rot: "110deg", left: "49%" },
  { color: "#38BDF8", tx: "40px", ty: "-130px", rot: "-120deg", left: "51%" },
];

export function RevealModal({
  reveal,
  hasWinner,
  winnerName,
  onContinue,
  loading = false,
}: RevealModalProps) {
  const [showYouTubeClip, setShowYouTubeClip] = useState(false);

  const isSuccess =
    reveal.outcome === "correct" || reveal.outcome === "steal_correct";
  const isSteal = reveal.outcome === "steal_correct";

  return (
    <div
      id="reveal-modal"
      className={`studio-panel animate-modal-enter relative overflow-hidden rounded-3xl p-5 sm:p-7 ${
        isSuccess ? "border-[#1ED760]/40" : "animate-shake-miss border-[#FF525E]/35"
      }`}
    >
      {/* Celebratory Confetti Burst on Correct Answer */}
      {isSuccess && (
        <div className="pointer-events-none absolute inset-x-0 top-12 flex justify-center overflow-visible">
          {CONFETTI_PIECES.map((c, idx) => (
            <span
              key={idx}
              className="confetti-piece absolute h-2.5 w-2.5 rounded-sm"
              style={
                {
                  backgroundColor: c.color,
                  left: c.left,
                  "--tx": c.tx,
                  "--ty": c.ty,
                  "--rot": c.rot,
                } as React.CSSProperties
              }
            />
          ))}
        </div>
      )}

      {/* Top Outcome Banner */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-5 border-b border-white/[0.08]">
        <div className="flex items-center gap-3">
          {isSuccess ? (
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#1ED760]/18 text-[#1ED760]">
              {isSteal ? <Zap className="h-6 w-6" /> : <CheckCircle2 className="h-6 w-6" />}
            </div>
          ) : (
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#FF525E]/18 text-[#FF525E]">
              <XCircle className="h-6 w-6" />
            </div>
          )}
          <div>
            <p
              id="reveal-outcome-title"
              className={`font-display text-xl font-bold sm:text-2xl ${
                isSuccess ? "text-[#1ED760]" : "text-[#FF525E]"
              }`}
            >
              {isSteal
                ? `¡Robo exitoso de ${reveal.respondingPlayerName}!`
                : isSuccess
                  ? `¡Correcto, ${reveal.respondingPlayerName}!`
                  : reveal.outcome === "incorrect_all_missed"
                    ? "Nadie acertó esta canción"
                    : `Posición incorrecta, ${reveal.respondingPlayerName}`}
            </p>
            <p className="text-xs text-[#9aa6b6]">
              {isSuccess
                ? `+${reveal.pointsDelta} punto · Canción incorporada a su línea del tiempo`
                : reveal.pointsDelta < 0
                  ? `${reveal.pointsDelta} punto por penalización · La línea del tiempo no cambia`
                  : "0 puntos · La línea del tiempo no se modifica"}
            </p>
          </div>
        </div>

        <span className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.06] px-3 py-1 font-mono-num text-xs font-semibold text-[#c7d1de]">
          <ShieldCheck className="h-3.5 w-3.5 text-[#1ED760]" />
          {reveal.song.yearSource}
        </span>
      </div>

      {/* Main Song Reveal Card */}
      <div className="mt-5 grid gap-6 md:grid-cols-12 items-center">
        <div className="md:col-span-4 flex justify-center">
          <div className="relative aspect-square w-48 sm:w-56 overflow-hidden rounded-2xl border border-white/12 shadow-2xl">
            <img
              src={reveal.song.coverUrl || "/images/sleeve-fallback.jpg"}
              alt={`${reveal.song.title} — ${reveal.song.artist}`}
              onError={(e) => {
                (e.currentTarget as HTMLImageElement).src = "/images/sleeve-fallback.jpg";
              }}
              className="h-full w-full object-cover"
            />
            <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/50 to-transparent p-3">
              <p className="tabular-years text-4xl font-bold text-white leading-none">
                {reveal.song.originalYear}
              </p>
              <p className="text-[10px] font-semibold uppercase tracking-widest text-[#1ED760] mt-1">
                Año original de lanzamiento
              </p>
            </div>
          </div>
        </div>

        <div className="md:col-span-8 space-y-4">
          <div>
            <h3
              id="reveal-song-title"
              className="font-display text-2xl font-bold text-white sm:text-3xl leading-tight"
            >
              {reveal.song.title}
            </h3>
            <p className="mt-1 text-base font-semibold text-[#c7d1de]">
              {reveal.song.artist}
            </p>
            <div className="mt-2 flex flex-wrap gap-2 text-xs text-[#8e9bad]">
              <span className="rounded-md bg-white/[0.06] px-2.5 py-1">
                Álbum: <strong className="text-white">{reveal.song.album}</strong>
              </span>
              <span className="rounded-md bg-white/[0.06] px-2.5 py-1">
                Género: <strong className="text-white">{reveal.song.genre}</strong>
              </span>
              <span className="rounded-md bg-white/[0.06] px-2.5 py-1 font-mono-num">
                Década: <strong className="text-[#F5A623]">{reveal.song.decade}s</strong>
              </span>
            </div>
          </div>

          {/* Explanation Box */}
          <div
            className={`rounded-xl border p-4 text-sm leading-relaxed ${
              isSuccess
                ? "border-[#1ED760]/25 bg-[#1ED760]/8 text-[#d8f8e3]"
                : "border-[#FF525E]/25 bg-[#FF525E]/8 text-[#ffd5d8]"
            }`}
          >
            <p>{reveal.explanation}</p>
          </div>

          {/* AI Original Year Verification Audit Card */}
          {reveal.song.aiVerification && (
            <div
              id="reveal-ai-audit-box"
              className="rounded-xl border border-[#38BDF8]/25 bg-[#38BDF8]/[0.06] p-3.5 text-xs space-y-1.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-bold text-[#38BDF8]">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  <span>
                    {reveal.song.aiVerification.engine === "gemini_ai_grounded"
                      ? `Auditoría Google Gemini IA`
                      : `Auditoría IA Multi-Fuente`}
                  </span>
                </span>
                <span className="font-mono-num rounded bg-[#38BDF8]/15 px-2 py-0.5 text-[10px] font-bold text-[#38BDF8]">
                  {Math.round(reveal.song.aiVerification.confidence * 100)}% confianza
                </span>
              </div>
              <p className="text-[#c7d1de] leading-relaxed">
                {reveal.song.aiVerification.reasoning}
              </p>
              {reveal.song.aiVerification.sourcesChecked.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {reveal.song.aiVerification.sourcesChecked.map((src) => (
                    <span
                      key={src}
                      className="rounded bg-white/[0.06] px-2 py-0.5 font-mono-num text-[10px] text-[#9aa6b6]"
                    >
                      {src}
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Interval Subdivision Visual when Correct */}
          {isSuccess && reveal.subdivisionSummary && (
            <div className="rounded-xl border border-white/10 bg-[#0e1217] p-3.5 text-xs space-y-2">
              <p className="flex items-center gap-1.5 font-bold text-[#1ED760]">
                <GitFork className="h-3.5 w-3.5" />
                <span>
                  {reveal.subdivisionSummary.sameYearStack
                    ? "Apilado en el mismo año sin alterar el orden"
                    : "Así se dividió tu intervalo:"}
                </span>
              </p>
              {!reveal.subdivisionSummary.sameYearStack && (
                <div className="flex flex-wrap items-center gap-2 font-mono-num">
                  <span className="rounded-lg bg-white/[0.06] px-2.5 py-1 text-[#9aa6b6] line-through">
                    {reveal.subdivisionSummary.previousIntervalLabel}
                  </span>
                  <ArrowRight className="h-3.5 w-3.5 text-[#687587]" />
                  <span className="rounded-lg bg-[#1ED760]/15 px-2.5 py-1 font-bold text-[#1ED760]">
                    {reveal.subdivisionSummary.leftIntervalLabel}
                  </span>
                  <span className="text-[#687587]">+</span>
                  <span className="rounded-lg bg-[#1ED760]/15 px-2.5 py-1 font-bold text-[#1ED760]">
                    {reveal.subdivisionSummary.rightIntervalLabel}
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Optional YouTube Official Embed after reveal */}
          {reveal.song.youtubeVideoId && (
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => setShowYouTubeClip((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-full border border-white/12 bg-white/[0.04] px-3.5 py-1.5 text-xs font-semibold text-[#d2dbe6] hover:bg-white/[0.1] cursor-pointer"
              >
                <Video className="h-4 w-4 text-[#FF525E]" />
                <span>
                  {showYouTubeClip
                    ? "Ocultar video de YouTube"
                    : "Ver en reproductor oficial de YouTube"}
                </span>
              </button>
              <a
                href={`https://music.youtube.com/watch?v=${reveal.song.youtubeVideoId}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs font-medium text-[#8e9bad] hover:text-white"
              >
                <span>Abrir en YouTube Music</span>
                <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          )}
        </div>
      </div>

      {showYouTubeClip && reveal.song.youtubeVideoId && (
        <div className="mt-4 overflow-hidden rounded-2xl border border-white/10 bg-black">
          <iframe
            className="h-56 w-full sm:h-64"
            src={`https://www.youtube.com/embed/${reveal.song.youtubeVideoId}?rel=0`}
            title={`${reveal.song.title} — ${reveal.song.artist}`}
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
            allowFullScreen
          />
        </div>
      )}

      {/* Attempts log for multi-player steal rounds */}
      {reveal.attemptsThisRound.length > 1 && (
        <div className="mt-4 border-t border-white/[0.08] pt-3">
          <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#687587]">
            Resumen de intentos en esta ronda
          </p>
          <div className="flex flex-wrap gap-2">
            {reveal.attemptsThisRound.map((a, idx) => (
              <span
                key={`${a.playerId}_${idx}`}
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium ${
                  a.isCorrect
                    ? "bg-[#1ED760]/15 text-[#1ED760]"
                    : "bg-white/[0.05] text-[#9aa6b6]"
                }`}
              >
                <span>{a.playerName}:</span>
                <span className="font-mono-num">{a.selectedIntervalLabel}</span>
                <span>{a.isCorrect ? "✓" : "✕"}</span>
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Action Footer */}
      <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-t border-white/[0.08] pt-5">
        {hasWinner ? (
          <div className="flex items-center gap-2 text-sm font-bold text-[#F5A623]">
            <Trophy className="h-5 w-5" />
            <span>¡{winnerName} ha completado su línea del tiempo y gana la partida!</span>
          </div>
        ) : (
          <p className="text-xs text-[#8e9bad]">
            {loading
              ? "La IA está verificando el año y el audio de la siguiente canción..."
              : "El progreso se ha guardado automáticamente."}
          </p>
        )}

        <button
          type="button"
          id="reveal-continue-btn"
          onClick={onContinue}
          disabled={loading}
          className="inline-flex items-center justify-center gap-2 rounded-full bg-[#1ED760] px-7 py-3.5 text-sm font-bold text-[#07160C] shadow-lg shadow-[#1ED760]/20 transition-all hover:bg-[#2ee870] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60 cursor-pointer"
        >
          {loading ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>Cargando siguiente canción...</span>
            </>
          ) : (
            <>
              <span>{hasWinner ? "Ver resultados finales" : "Siguiente turno"}</span>
              <ArrowRight className="h-4 w-4" />
            </>
          )}
        </button>
      </div>
    </div>
  );
}
