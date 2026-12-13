import type {
  SongMetadata,
  SubdivisionSummary,
  TimelineEntry,
  TimelineInterval,
  TimelineYearColumn,
} from "./types";

export const INITIAL_YEAR_MIN = 1960;
export const INITIAL_YEAR_MAX = 2025;

/**
 * Generates ONE single random reference year between 1960 and 2025 (inclusive).
 * Never returns a range — strictly a single integer year.
 */
export function generateRandomInitialYear(rng: () => number = Math.random): number {
  const span = INITIAL_YEAR_MAX - INITIAL_YEAR_MIN + 1;
  return INITIAL_YEAR_MIN + Math.floor(rng() * span);
}

/**
 * Creates the initial anchor timeline entry for a player's starting reference year.
 * The player starts with 0 placed songs and 1 single anchor year.
 */
export function createInitialAnchorEntry(playerId: string, year: number): TimelineEntry {
  if (!Number.isInteger(year) || year < INITIAL_YEAR_MIN || year > INITIAL_YEAR_MAX) {
    throw new Error(
      `El año inicial debe ser un entero entre ${INITIAL_YEAR_MIN} y ${INITIAL_YEAR_MAX} (recibido: ${year}).`
    );
  }

  return {
    id: `anchor_${playerId}_${year}`,
    year,
    isInitialAnchor: true,
    song: null,
    placedOrder: 0,
    placedViaSteal: false,
    roundNumber: 0,
  };
}

/**
 * Sorts timeline entries deterministically in ascending chronological order.
 * Entries sharing the same release year remain stable via anchor-first + placedOrder.
 */
export function sortTimelineEntries(entries: readonly TimelineEntry[]): TimelineEntry[] {
  return [...entries].sort((a, b) => {
    if (a.year !== b.year) return a.year - b.year;
    if (a.isInitialAnchor !== b.isInitialAnchor) return a.isInitialAnchor ? -1 : 1;
    return a.placedOrder - b.placedOrder;
  });
}

/**
 * Verifies the invariant that a timeline is always strictly non-decreasing in year.
 */
export function isTimelineSorted(entries: readonly TimelineEntry[]): boolean {
  for (let i = 1; i < entries.length; i++) {
    if (entries[i].year < entries[i - 1].year) {
      return false;
    }
  }
  return true;
}

/**
 * Groups sorted timeline entries into distinct chronological year columns.
 * Two songs released in the same year share a single year column without breaking order.
 */
export function groupTimelineByYear(entries: readonly TimelineEntry[]): TimelineYearColumn[] {
  const sorted = sortTimelineEntries(entries);
  const columns: TimelineYearColumn[] = [];

  for (const entry of sorted) {
    const last = columns[columns.length - 1];
    if (last && last.year === entry.year) {
      last.entries.push(entry);
    } else {
      columns.push({ year: entry.year, entries: [entry] });
    }
  }

  return columns;
}

/**
 * Returns the sorted unique years currently present on a player's timeline.
 */
export function getDistinctTimelineYears(entries: readonly TimelineEntry[]): number[] {
  return groupTimelineByYear(entries).map((col) => col.year);
}

/**
 * Dynamically builds all N+1 selectable chronological intervals from N distinct timeline years.
 *
 * Example:
 * - [1995] =>
 *     0: Antes de 1995      (year <= 1995)
 *     1: Después de 1995    (year >= 1995)
 * - [1988, 1990, 1992, 1995] =>
 *     0: Antes de 1988      (year <= 1988)
 *     1: Entre 1988 y 1990  (1988 <= year <= 1990)
 *     2: Entre 1990 y 1992  (1990 <= year <= 1992)
 *     3: Entre 1992 y 1995  (1992 <= year <= 1995)
 *     4: Después de 1995    (year >= 1995)
 */
export function getAvailableIntervals(entries: readonly TimelineEntry[]): TimelineInterval[] {
  const years = getDistinctTimelineYears(entries);
  if (years.length === 0) {
    throw new Error("La línea del tiempo debe tener al menos el año de referencia inicial.");
  }

  const intervals: TimelineInterval[] = [];

  // Slot 0: Before earliest year
  intervals.push({
    index: 0,
    minYear: null,
    maxYear: years[0],
    label: `Antes de ${years[0]}`,
    shortLabel: `< ${years[0]}`,
    spanWidth: null,
  });

  // Slots 1 .. years.length - 1: Between consecutive distinct years
  for (let i = 0; i < years.length - 1; i++) {
    const left = years[i];
    const right = years[i + 1];
    intervals.push({
      index: i + 1,
      minYear: left,
      maxYear: right,
      label: `Entre ${left} y ${right}`,
      shortLabel: `${left} – ${right}`,
      spanWidth: right - left,
    });
  }

  // Last slot: After latest year
  const lastYear = years[years.length - 1];
  intervals.push({
    index: years.length,
    minYear: lastYear,
    maxYear: null,
    label: `Después de ${lastYear}`,
    shortLabel: `> ${lastYear}`,
    spanWidth: null,
  });

  return intervals;
}

/**
 * Validates whether a song's verified original release year legally fits inside
 * the interval chosen by the player.
 *
 * Boundary equality rule:
 * If a song shares the exact same year as a boundary card (e.g. 1992), either
 * adjacent interval touching 1992 is considered valid (minYear <= year <= maxYear).
 */
export function validatePlacement(
  entries: readonly TimelineEntry[],
  intervalIndex: number,
  songYear: number
): {
  isValid: boolean;
  selectedInterval: TimelineInterval;
  correctInterval: TimelineInterval;
} {
  const intervals = getAvailableIntervals(entries);
  if (intervalIndex < 0 || intervalIndex >= intervals.length) {
    throw new Error(`Índice de intervalo fuera de rango: ${intervalIndex}`);
  }

  const selectedInterval = intervals[intervalIndex];
  const satisfiesMin = selectedInterval.minYear === null || songYear >= selectedInterval.minYear;
  const satisfiesMax = selectedInterval.maxYear === null || songYear <= selectedInterval.maxYear;
  const isValid = satisfiesMin && satisfiesMax;

  const correctInterval = isValid
    ? selectedInterval
    : findCorrectInterval(entries, songYear);

  return {
    isValid,
    selectedInterval,
    correctInterval,
  };
}

/**
 * Finds the canonical correct interval where a song with `songYear` belongs.
 */
export function findCorrectInterval(
  entries: readonly TimelineEntry[],
  songYear: number
): TimelineInterval {
  const intervals = getAvailableIntervals(entries);

  for (const interval of intervals) {
    const satisfiesMin = interval.minYear === null || songYear >= interval.minYear;
    const satisfiesMax = interval.maxYear === null || songYear <= interval.maxYear;
    if (satisfiesMin && satisfiesMax) {
      return interval;
    }
  }

  // Fallback should never trigger because intervals cover (-infinity, +infinity)
  return intervals[intervals.length - 1];
}

/**
 * Computes how a correctly placed song subdivides the chosen interval into
 * two narrower intervals (or stacks on an existing year if identical).
 */
export function describeIntervalSubdivision(
  selectedInterval: TimelineInterval,
  songYear: number
): SubdivisionSummary {
  const sameAsMin = selectedInterval.minYear !== null && songYear === selectedInterval.minYear;
  const sameAsMax = selectedInterval.maxYear !== null && songYear === selectedInterval.maxYear;

  if (sameAsMin || sameAsMax) {
    return {
      previousIntervalLabel: selectedInterval.label,
      leftIntervalLabel: `Mismo año (${songYear})`,
      rightIntervalLabel: selectedInterval.label,
      sameYearStack: true,
    };
  }

  const leftIntervalLabel =
    selectedInterval.minYear === null
      ? `Antes de ${songYear}`
      : `Entre ${selectedInterval.minYear} y ${songYear}`;

  const rightIntervalLabel =
    selectedInterval.maxYear === null
      ? `Después de ${songYear}`
      : `Entre ${songYear} y ${selectedInterval.maxYear}`;

  return {
    previousIntervalLabel: selectedInterval.label,
    leftIntervalLabel,
    rightIntervalLabel,
    sameYearStack: false,
  };
}

/**
 * Inserts a verified song into a player's timeline and returns a newly sorted timeline.
 */
export function insertSongIntoTimeline(
  entries: readonly TimelineEntry[],
  song: SongMetadata,
  options: {
    roundNumber: number;
    placedViaSteal: boolean;
  }
): { timeline: TimelineEntry[]; insertedEntry: TimelineEntry } {
  const maxOrder = entries.reduce((max, item) => Math.max(max, item.placedOrder), 0);
  const insertedEntry: TimelineEntry = {
    id: `entry_${song.id}_r${options.roundNumber}_${maxOrder + 1}`,
    year: song.originalYear,
    isInitialAnchor: false,
    song,
    placedOrder: maxOrder + 1,
    placedViaSteal: options.placedViaSteal,
    roundNumber: options.roundNumber,
  };

  const timeline = sortTimelineEntries([...entries, insertedEntry]);
  return { timeline, insertedEntry };
}

/**
 * Produces a concise Spanish explanation for both correct and incorrect placements.
 */
export function buildPlacementExplanation(params: {
  song: SongMetadata;
  isValid: boolean;
  selectedInterval: TimelineInterval;
  correctInterval: TimelineInterval;
  wasSteal: boolean;
}): string {
  const { song, isValid, selectedInterval, correctInterval, wasSteal } = params;

  if (isValid) {
    const prefix = wasSteal ? "¡Robo perfecto!" : "¡Posición correcta!";
    return `${prefix} "${song.title}" de ${song.artist} se lanzó originalmente en ${song.originalYear} (${song.yearSource}), encajando exactamente en "${selectedInterval.label}".`;
  }

  const directionHint =
    selectedInterval.minYear !== null && song.originalYear < selectedInterval.minYear
      ? `es anterior a ${selectedInterval.minYear}`
      : selectedInterval.maxYear !== null && song.originalYear > selectedInterval.maxYear
        ? `es posterior a ${selectedInterval.maxYear}`
        : `pertenece a otro tramo cronológico`;

  return `"${song.title}" de ${song.artist} se lanzó en ${song.originalYear} (${song.yearSource}), por lo que ${directionHint}. Elegiste "${selectedInterval.label}", pero correspondía en "${correctInterval.label}".`;
}

/**
 * Counts earned songs on a player's timeline (excludes the initial anchor year).
 */
export function countPlacedSongs(entries: readonly TimelineEntry[]): number {
  return entries.filter((entry) => !entry.isInitialAnchor).length;
}
