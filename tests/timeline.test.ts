import { describe, expect, it } from "vitest";
import {
  buildPlacementExplanation,
  countPlacedSongs,
  createInitialAnchorEntry,
  describeIntervalSubdivision,
  generateRandomInitialYear,
  getAvailableIntervals,
  groupTimelineByYear,
  INITIAL_YEAR_MAX,
  INITIAL_YEAR_MIN,
  insertSongIntoTimeline,
  isTimelineSorted,
  validatePlacement,
} from "@/domain/timeline";
import type { SongMetadata } from "@/domain/types";

function makeSong(id: string, title: string, artist: string, year: number): SongMetadata {
  return {
    id,
    title,
    artist,
    originalYear: year,
    album: `Album ${year}`,
    coverUrl: "/images/sleeve-fallback.jpg",
    youtubeVideoId: `vid_${id}`,
    playbackUrl: `https://www.youtube.com/watch?v=vid_${id}`,
    previewAudioUrl: null,
    genre: "Pop",
    decade: Math.floor(year / 10) * 10,
    yearSource: "MusicBrainz + iTunes",
    yearConfidence: "verified_multi_source",
    releaseType: "single",
    isEmbeddable: true,
  };
}

describe("Timeline Core Mechanics (Sections 3 & 4)", () => {
  it("generates a single random initial year strictly between 1960 and 2025", () => {
    for (let i = 0; i < 200; i++) {
      const y = generateRandomInitialYear();
      expect(Number.isInteger(y)).toBe(true);
      expect(y).toBeGreaterThanOrEqual(INITIAL_YEAR_MIN);
      expect(y).toBeLessThanOrEqual(INITIAL_YEAR_MAX);
    }
  });

  it("reproduces the exact 1995 -> 1988 -> 1992 -> 1990 prompt walkthrough with 5 intervals", () => {
    // Initial state: single anchor year 1995, 0 songs placed
    let timeline = [createInitialAnchorEntry("p1", 1995)];
    expect(countPlacedSongs(timeline)).toBe(0);

    let intervals = getAvailableIntervals(timeline);
    expect(intervals.map((i) => i.label)).toEqual(["Antes de 1995", "Después de 1995"]);

    // 1st song: 1988 placed BEFORE 1995 (slot 0)
    const s1988 = makeSong("s1", "Track 1988", "Artist A", 1988);
    const v1 = validatePlacement(timeline, 0, s1988.originalYear);
    expect(v1.isValid).toBe(true);
    timeline = insertSongIntoTimeline(timeline, s1988, {
      roundNumber: 1,
      placedViaSteal: false,
    }).timeline;

    expect(timeline.map((e) => e.year)).toEqual([1988, 1995]);
    expect(countPlacedSongs(timeline)).toBe(1);
    intervals = getAvailableIntervals(timeline);
    expect(intervals.map((i) => i.label)).toEqual([
      "Antes de 1988",
      "Entre 1988 y 1995",
      "Después de 1995",
    ]);

    // 2nd song: 1992 placed BETWEEN 1988 and 1995 (slot 1)
    const s1992 = makeSong("s2", "Track 1992", "Artist B", 1992);
    const v2 = validatePlacement(timeline, 1, s1992.originalYear);
    expect(v2.isValid).toBe(true);
    const sub2 = describeIntervalSubdivision(v2.selectedInterval, s1992.originalYear);
    expect(sub2.leftIntervalLabel).toBe("Entre 1988 y 1992");
    expect(sub2.rightIntervalLabel).toBe("Entre 1992 y 1995");
    timeline = insertSongIntoTimeline(timeline, s1992, {
      roundNumber: 2,
      placedViaSteal: false,
    }).timeline;

    expect(timeline.map((e) => e.year)).toEqual([1988, 1992, 1995]);
    intervals = getAvailableIntervals(timeline);
    expect(intervals.map((i) => i.label)).toEqual([
      "Antes de 1988",
      "Entre 1988 y 1992",
      "Entre 1992 y 1995",
      "Después de 1995",
    ]);

    // 3rd song: 1990 placed BETWEEN 1988 and 1992 (slot 1)
    const s1990 = makeSong("s3", "Track 1990", "Artist C", 1990);
    const v3 = validatePlacement(timeline, 1, s1990.originalYear);
    expect(v3.isValid).toBe(true);
    timeline = insertSongIntoTimeline(timeline, s1990, {
      roundNumber: 3,
      placedViaSteal: false,
    }).timeline;

    expect(timeline.map((e) => e.year)).toEqual([1988, 1990, 1992, 1995]);
    expect(countPlacedSongs(timeline)).toBe(3);
    expect(isTimelineSorted(timeline)).toBe(true);

    // 4th song now has 5 intervals matching the prompt example verbatim
    intervals = getAvailableIntervals(timeline);
    expect(intervals.map((i) => i.label)).toEqual([
      "Antes de 1988",
      "Entre 1988 y 1990",
      "Entre 1990 y 1992",
      "Entre 1992 y 1995",
      "Después de 1995",
    ]);
  });

  it("handles songs across all decades (start, middle, end) and rejects wrong slots with clear explanation", () => {
    let timeline = [createInitialAnchorEntry("p1", 1990)];

    // Earlier than all: 1965 -> slot 0
    const s1965 = makeSong("s65", "Satisfaction", "The Rolling Stones", 1965);
    expect(validatePlacement(timeline, 0, 1965).isValid).toBe(true);
    timeline = insertSongIntoTimeline(timeline, s1965, { roundNumber: 1, placedViaSteal: false }).timeline;

    // Later than all: 2024 -> last slot (index 2)
    const s2024 = makeSong("s24", "Espresso", "Sabrina Carpenter", 2024);
    expect(validatePlacement(timeline, 2, 2024).isValid).toBe(true);
    timeline = insertSongIntoTimeline(timeline, s2024, { roundNumber: 2, placedViaSteal: false }).timeline;

    // Wrong guess: 1975 placed in "Entre 1990 y 2024" (slot 2) instead of "Entre 1965 y 1990" (slot 1)
    const s1975 = makeSong("s75", "Bohemian Rhapsody", "Queen", 1975);
    const wrong = validatePlacement(timeline, 2, 1975);
    expect(wrong.isValid).toBe(false);
    expect(wrong.selectedInterval.label).toBe("Entre 1990 y 2024");
    expect(wrong.correctInterval.label).toBe("Entre 1965 y 1990");

    const explanation = buildPlacementExplanation({
      song: s1975,
      isValid: false,
      selectedInterval: wrong.selectedInterval,
      correctInterval: wrong.correctInterval,
      wasSteal: false,
    });
    expect(explanation).toContain("1975");
    expect(explanation).toContain("Entre 1965 y 1990");
    expect(isTimelineSorted(timeline)).toBe(true);
  });

  it("handles duplicate release years (including matching anchor year) without ordering bugs or empty gaps", () => {
    let timeline = [createInitialAnchorEntry("p1", 1990)];

    // Song from 1990 (same year as anchor!) is valid on either side touching 1990
    const song1990A = makeSong("a90", "De Música Ligera", "Soda Stereo", 1990);
    expect(validatePlacement(timeline, 0, 1990).isValid).toBe(true);
    expect(validatePlacement(timeline, 1, 1990).isValid).toBe(true);
    timeline = insertSongIntoTimeline(timeline, song1990A, { roundNumber: 1, placedViaSteal: false }).timeline;

    // Another song from 1990!
    const song1990B = makeSong("b90", "Entre Dos Tierras", "Héroes del Silencio", 1990);
    expect(validatePlacement(timeline, 0, 1990).isValid).toBe(true);
    timeline = insertSongIntoTimeline(timeline, song1990B, { roundNumber: 2, placedViaSteal: false }).timeline;

    // Add 1982 before and 2003 after
    timeline = insertSongIntoTimeline(
      timeline,
      makeSong("a82", "Billie Jean", "Michael Jackson", 1982),
      { roundNumber: 3, placedViaSteal: false }
    ).timeline;
    timeline = insertSongIntoTimeline(
      timeline,
      makeSong("a03", "Hey Ya!", "Outkast", 2003),
      { roundNumber: 4, placedViaSteal: false }
    ).timeline;

    expect(isTimelineSorted(timeline)).toBe(true);
    expect(timeline.map((e) => e.year)).toEqual([1982, 1990, 1990, 1990, 2003]);

    // Grouped columns should have 3 distinct years, and intervals should never say "Entre 1990 y 1990"
    const cols = groupTimelineByYear(timeline);
    expect(cols.map((c) => c.year)).toEqual([1982, 1990, 2003]);
    expect(cols[1].entries).toHaveLength(3);

    const intervals = getAvailableIntervals(timeline);
    expect(intervals.map((i) => i.label)).toEqual([
      "Antes de 1982",
      "Entre 1982 y 1990",
      "Entre 1990 y 2003",
      "Después de 2003",
    ]);

    // A 3rd 1990 song fits cleanly in slot 1 (1982-1990) or slot 2 (1990-2003), but NOT slot 0 (<1982)
    expect(validatePlacement(timeline, 0, 1990).isValid).toBe(false);
    expect(validatePlacement(timeline, 1, 1990).isValid).toBe(true);
    expect(validatePlacement(timeline, 2, 1990).isValid).toBe(true);
    expect(validatePlacement(timeline, 3, 1990).isValid).toBe(false);
  });
});
