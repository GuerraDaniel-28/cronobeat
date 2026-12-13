"use client";

import { useEffect, useMemo, useRef } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Disc3,
  Flag,
  Plus,
  Sparkles,
  Zap,
} from "lucide-react";
import {
  getAvailableIntervals,
  groupTimelineByYear,
} from "@/domain/timeline";
import type { TimelineEntry, TimelineInterval } from "@/domain/types";

interface TimelineBoardProps {
  entries: TimelineEntry[];
  playerAccentColor?: string;
  interactive?: boolean;
  selectedIntervalIndex?: number | null;
  onSelectInterval?: (interval: TimelineInterval) => void;
  highlightEntryId?: string | null;
  correctIntervalIndex?: number | null;
  wrongIntervalIndex?: number | null;
  compact?: boolean;
}

function getDecadeAccent(year: number): { bar: string; badge: string } {
  const decade = Math.floor(year / 10) * 10;
  switch (decade) {
    case 1950:
    case 1960:
      return { bar: "#D97706", badge: "bg-[#D97706]/18 text-[#FBBF24]" };
    case 1970:
      return { bar: "#EA580C", badge: "bg-[#EA580C]/18 text-[#FB923C]" };
    case 1980:
      return { bar: "#0EA5E9", badge: "bg-[#0EA5E9]/18 text-[#38BDF8]" };
    case 1990:
      return { bar: "#10B981", badge: "bg-[#10B981]/18 text-[#34D399]" };
    case 2000:
      return { bar: "#3B82F6", badge: "bg-[#3B82F6]/18 text-[#60A5FA]" };
    case 2010:
      return { bar: "#F43F5E", badge: "bg-[#F43F5E]/18 text-[#FB7185]" };
    default:
      return { bar: "#84CC16", badge: "bg-[#84CC16]/18 text-[#A3E635]" };
  }
}

export function TimelineBoard({
  entries,
  playerAccentColor = "#1ED760",
  interactive = false,
  selectedIntervalIndex = null,
  onSelectInterval,
  highlightEntryId = null,
  correctIntervalIndex = null,
  wrongIntervalIndex = null,
  compact = false,
}: TimelineBoardProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const columns = useMemo(() => groupTimelineByYear(entries), [entries]);
  const intervals = useMemo(() => getAvailableIntervals(entries), [entries]);

  // Auto-scroll smoothly toward newly landed card when highlightEntryId changes
  useEffect(() => {
    if (!highlightEntryId || !scrollRef.current) return;
    const el = scrollRef.current.querySelector<HTMLElement>(
      `[data-entry-id="${highlightEntryId}"]`
    );
    if (el) {
      el.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
    }
  }, [highlightEntryId]);

  function scrollByAmount(delta: number) {
    scrollRef.current?.scrollBy({ left: delta, behavior: "smooth" });
  }

  return (
    <div className="relative">
      {/* Scroll Controls for Long Timelines */}
      {columns.length >= 3 && (
        <div className="mb-2 flex items-center justify-between text-xs text-[#8e9bad]">
          <span className="font-mono-num">
            {columns.length} {columns.length === 1 ? "año en línea" : "años en línea"} ·{" "}
            {intervals.length} intervalos disponibles
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => scrollByAmount(-320)}
              aria-label="Desplazar línea del tiempo a la izquierda"
              className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-white/10 bg-white/[0.04] text-[#c7d1de] hover:bg-white/[0.1] hover:text-white cursor-pointer"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => scrollByAmount(320)}
              aria-label="Desplazar línea del tiempo a la derecha"
              className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-white/10 bg-white/[0.04] text-[#c7d1de] hover:bg-white/[0.1] hover:text-white cursor-pointer"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* Horizontal Chronological Track */}
      <div
        ref={scrollRef}
        id="timeline-scroll-container"
        className="timeline-scroll relative flex items-stretch gap-2 overflow-x-auto pb-4 pt-2 px-1"
      >
        {intervals.map((interval, idx) => {
          const isSelected = selectedIntervalIndex === interval.index;
          const isMarkedCorrect = correctIntervalIndex === interval.index;
          const isMarkedWrong = wrongIntervalIndex === interval.index;
          const col = columns[idx];

          return (
            <div key={interval.index} className="flex items-center gap-2 shrink-0">
              {/* Selectable or Diagnostic Interval Drop Zone */}
              {(interactive || isMarkedCorrect || isMarkedWrong) && (
                <button
                  type="button"
                  id={`timeline-interval-${interval.index}`}
                  disabled={!interactive}
                  onClick={() => interactive && onSelectInterval?.(interval)}
                  className={`group relative flex flex-col items-center justify-center rounded-2xl border-2 border-dashed transition-all ${
                    compact ? "min-w-[104px] px-2.5 py-3" : "min-w-[126px] sm:min-w-[144px] min-h-[214px] px-3 py-4"
                  } ${
                    interactive ? "cursor-pointer" : "cursor-default"
                  } ${
                    isSelected
                      ? "border-[#1ED760] bg-[#1ED760]/15 text-white scale-[1.03] shadow-lg shadow-[#1ED760]/20"
                      : isMarkedCorrect
                        ? "border-[#1ED760] bg-[#1ED760]/18 text-[#1ED760]"
                        : isMarkedWrong
                          ? "border-[#FF525E] bg-[#FF525E]/15 text-[#FF525E]"
                          : "border-white/15 bg-white/[0.025] text-[#9aa6b6] hover:border-[#1ED760]/70 hover:bg-[#1ED760]/8 hover:text-white"
                  }`}
                >
                  <div
                    className={`mb-2.5 flex h-10 w-10 items-center justify-center rounded-full transition-transform ${
                      isSelected
                        ? "bg-[#1ED760] text-[#07160C] scale-110"
                        : isMarkedCorrect
                          ? "bg-[#1ED760] text-[#07160C]"
                          : isMarkedWrong
                            ? "bg-[#FF525E] text-white"
                            : "bg-white/[0.06] text-[#c7d1de] group-hover:bg-[#1ED760]/25 group-hover:text-[#1ED760]"
                    }`}
                  >
                    {isSelected ? (
                      <Disc3 className="h-5 w-5 animate-spin" />
                    ) : (
                      <Plus className="h-5 w-5" />
                    )}
                  </div>

                  <span className="text-center text-xs font-bold leading-snug">
                    {interval.label}
                  </span>

                  <span className="mt-1.5 font-mono-num text-[10px] font-semibold opacity-75">
                    {isSelected
                      ? "SELECCIONADO"
                      : isMarkedCorrect
                        ? "POSICIÓN REAL"
                        : isMarkedWrong
                          ? "TU ELECCIÓN"
                          : interval.spanWidth !== null
                            ? `${interval.spanWidth} ${interval.spanWidth === 1 ? "año" : "años"}`
                            : interval.shortLabel}
                  </span>
                </button>
              )}

              {/* Chronological Connector Line in Non-Interactive View */}
              {!interactive && !isMarkedCorrect && !isMarkedWrong && idx > 0 && idx < intervals.length - 1 && (
                <div className="h-0.5 w-4 rounded-full bg-white/15 shrink-0" />
              )}

              {/* Year Column (Single Card or Stacked Same-Year Cards) */}
              {col && (
                <div className="flex flex-col gap-2 shrink-0">
                  {col.entries.map((entry) => {
                    const isHighlighted = highlightEntryId === entry.id;
                    const decadeStyle = getDecadeAccent(entry.year);

                    if (entry.isInitialAnchor) {
                      return (
                        <div
                          key={entry.id}
                          data-entry-id={entry.id}
                          className={`relative flex flex-col items-center justify-between overflow-hidden rounded-2xl border border-[#F5A623]/40 bg-gradient-to-b from-[#231d12] to-[#13110d] text-center shadow-lg ${
                            compact
                              ? "w-[132px] p-3"
                              : "w-[152px] sm:w-[168px] min-h-[214px] p-4"
                          }`}
                        >
                          <div className="h-1 w-full rounded-full bg-[#F5A623]" />

                          <div className="my-auto py-3 space-y-2">
                            <span className="inline-flex items-center gap-1 rounded-full bg-[#F5A623]/15 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#F5A623]">
                              <Flag className="h-3 w-3" />
                              Año inicial
                            </span>
                            <p className="tabular-years text-4xl font-bold text-white leading-none">
                              {entry.year}
                            </p>
                            <p className="text-[11px] leading-snug text-[#b9a788]">
                              Punto de referencia inicial
                            </p>
                          </div>

                          <div
                            className="h-1 w-8 rounded-full opacity-70"
                            style={{ backgroundColor: playerAccentColor }}
                          />
                        </div>
                      );
                    }

                    const song = entry.song;
                    return (
                      <article
                        key={entry.id}
                        data-entry-id={entry.id}
                        className={`studio-card relative flex flex-col overflow-hidden rounded-2xl transition-all ${
                          compact
                            ? "w-[146px]"
                            : "w-[160px] sm:w-[178px] min-h-[214px]"
                        } ${
                          isHighlighted
                            ? "animate-card-land ring-2 ring-[#1ED760] shadow-xl shadow-[#1ED760]/20"
                            : ""
                        }`}
                      >
                        {/* Top Decade Accent Bar */}
                        <div
                          className="h-1.5 w-full"
                          style={{ backgroundColor: decadeStyle.bar }}
                        />

                        <div className="flex flex-1 flex-col p-3 gap-2.5">
                          {/* Year + Badges Row */}
                          <div className="flex items-center justify-between gap-1">
                            <span className="tabular-years text-2xl font-bold text-white leading-none">
                              {entry.year}
                            </span>
                            <div className="flex items-center gap-1">
                              {entry.placedViaSteal && (
                                <span
                                  title="Obtenida por robo"
                                  className="inline-flex items-center gap-0.5 rounded bg-[#38BDF8]/18 px-1.5 py-0.5 text-[9px] font-bold uppercase text-[#38BDF8]"
                                >
                                  <Zap className="h-2.5 w-2.5" />
                                  Robo
                                </span>
                              )}
                              {isHighlighted && (
                                <span className="inline-flex items-center rounded bg-[#1ED760]/20 px-1.5 py-0.5 text-[9px] font-bold uppercase text-[#1ED760]">
                                  <Sparkles className="h-2.5 w-2.5" />
                                </span>
                              )}
                            </div>
                          </div>

                          {/* Album Art */}
                          {song && (
                            <>
                              <div className="relative aspect-square w-full overflow-hidden rounded-xl border border-white/10 bg-[#0d1015]">
                                <img
                                  src={song.coverUrl || "/images/sleeve-fallback.jpg"}
                                  alt={`${song.title} — ${song.artist}`}
                                  onError={(e) => {
                                    (e.currentTarget as HTMLImageElement).src =
                                      "/images/sleeve-fallback.jpg";
                                  }}
                                  className="h-full w-full object-cover"
                                />
                                <span
                                  className={`absolute bottom-1.5 right-1.5 rounded-md px-1.5 py-0.5 font-mono-num text-[9px] font-bold backdrop-blur-md ${decadeStyle.badge}`}
                                >
                                  {song.decade}s
                                </span>
                              </div>

                              <div className="min-w-0 space-y-0.5">
                                <p
                                  title={song.title}
                                  className="truncate text-xs font-bold text-white leading-tight"
                                >
                                  {song.title}
                                </p>
                                <p
                                  title={song.artist}
                                  className="truncate text-[11px] text-[#9aa6b6]"
                                >
                                  {song.artist}
                                </p>
                              </div>
                            </>
                          )}
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
