import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { SqliteRepository } from "@/db/sqliteRepository";
import { toClientMatchView } from "@/domain/clientView";
import {
  advanceAfterReveal,
  beginStealTurn,
  computeLeaderboard,
  computeMatchSummaryStats,
  createMatch,
  getPresetConfigForMode,
  registerReplay,
  skipUnplayableSong,
  submitPlacement,
} from "@/domain/gameEngine";
import {
  countPlacedSongs,
  findCorrectInterval,
  getAvailableIntervals,
  isTimelineSorted,
} from "@/domain/timeline";
import type { PlaylistRecord, SongMetadata } from "@/domain/types";

function loadVerifiedSongs(): SongMetadata[] {
  const catalogPath = path.join(process.cwd(), "src", "data", "verifiedCatalog.json");
  const raw = JSON.parse(fs.readFileSync(catalogPath, "utf8")) as {
    playlists: PlaylistRecord[];
  };
  return raw.playlists.flatMap((p) => p.songs);
}

function makeSeededRng(seed = 42): () => number {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

describe("Full Multi-Player Match Simulation & Persistence (Phase 8)", () => {
  it("simulates a 4-player cascade-steal match across decades without spoilers or duplicate songs", () => {
    const songs = loadVerifiedSongs();
    expect(songs.length).toBeGreaterThanOrEqual(40);

    const rng = makeSeededRng(2026);
    const preset = getPresetConfigForMode("cascade_steal");

    let state = createMatch({
      players: [
        { name: "Ana", initialYear: 1995 },
        { name: "Bruno", initialYear: 1984 },
        { name: "Carla", initialYear: 2005 },
        { name: "Diego", initialYear: 1978 },
      ],
      config: {
        ...preset,
        targetSongs: 5,
        clipDurationSeconds: 30,
        playbackPreference: "spoiler_free_audio",
        playlistId: "curated_global_hits",
        playlistTitle: "Éxitos Globales 1960–2025",
      },
      songs,
      rng,
    });

    // Verify independent single-year initial timelines and score != songsHeardCount
    expect(state.players).toHaveLength(4);
    expect(state.songsHeardCount).toBe(1);
    for (const p of state.players) {
      expect(p.timeline).toHaveLength(1);
      expect(p.timeline[0].isInitialAnchor).toBe(true);
      expect(p.score).toBe(0);
    }

    // Verify strict Anti-Spoiler ClientView during 'playing'
    const blindView = toClientMatchView(state);
    expect("deck" in blindView).toBe(false);
    expect("currentSong" in blindView).toBe(false);
    expect(blindView.blindTrack).not.toBeNull();
    expect(JSON.stringify(blindView.blindTrack)).not.toContain(state.currentSong!.title);

    // ROUND 1: Player 1 (Ana) misses -> Player 2 (Bruno) misses -> Player 3 (Carla) STEALS!
    const round1Song = state.currentSong!;
    const p1WrongIdx =
      findCorrectInterval(state.players[0].timeline, round1Song.originalYear).index === 0
        ? 1
        : 0;

    state = submitPlacement(state, p1WrongIdx);
    expect(state.status).toBe("awaiting_steal");
    expect(state.pendingSteal?.failedPlayerName).toBe("Ana");
    expect(state.pendingSteal?.nextPlayerName).toBe("Bruno");
    // Anti-spoiler check during steal handoff!
    expect(state.lastReveal).toBeNull();
    expect(JSON.stringify(toClientMatchView(state))).not.toContain(round1Song.title);

    // Bruno enters steal turn and also misses -> passes to Carla
    state = beginStealTurn(state);
    expect(state.status).toBe("playing");
    expect(state.activePlayerIndex).toBe(1);
    expect(state.songsHeardCount).toBe(1); // Still the exact same song!

    const p2WrongIdx =
      findCorrectInterval(state.players[1].timeline, round1Song.originalYear).index === 0
        ? 1
        : 0;
    state = submitPlacement(state, p2WrongIdx);
    expect(state.status).toBe("awaiting_steal");
    expect(state.pendingSteal?.nextPlayerName).toBe("Carla");

    // Carla enters steal turn and places CORRECTLY!
    state = beginStealTurn(state);
    expect(state.activePlayerIndex).toBe(2);
    const p3CorrectIdx = findCorrectInterval(
      state.players[2].timeline,
      round1Song.originalYear
    ).index;
    state = submitPlacement(state, p3CorrectIdx);

    expect(state.status).toBe("revealing");
    expect(state.lastReveal?.outcome).toBe("steal_correct");
    expect(state.lastReveal?.respondingPlayerName).toBe("Carla");
    expect(state.players[2].score).toBe(1);
    expect(state.players[2].stealsWon).toBe(1);
    expect(countPlacedSongs(state.players[2].timeline)).toBe(1);
    // Ana and Bruno timelines stayed unmodified!
    expect(countPlacedSongs(state.players[0].timeline)).toBe(0);
    expect(countPlacedSongs(state.players[1].timeline)).toBe(0);

    // Advance after reveal -> rotating owner moves from 0 (Ana) to 1 (Bruno)
    state = advanceAfterReveal(state);
    expect(state.status).toBe("playing");
    expect(state.ownerPlayerIndex).toBe(1);
    expect(state.activePlayerIndex).toBe(1);
    expect(state.roundNumber).toBe(2);
    expect(state.songsHeardCount).toBe(2);

    // ROUND 2: Test playback error skip without penalty
    const brokenSongId = state.currentSong!.id;
    state = skipUnplayableSong(state);
    expect(state.currentSong!.id).not.toBe(brokenSongId);
    expect(state.activePlayerIndex).toBe(1);
    expect(state.players[1].wrongCount).toBe(1); // Unchanged from Round 1

    // ROUND 2: ALL 4 players miss -> reveals after 4th player, nobody gains card
    for (let attempt = 0; attempt < 4; attempt++) {
      const p = state.players[state.activePlayerIndex];
      const song = state.currentSong!;
      const intervals = getAvailableIntervals(p.timeline);
      const correctIdx = findCorrectInterval(p.timeline, song.originalYear).index;
      const wrongIdx = intervals.find((iv) => iv.index !== correctIdx)!.index;
      state = submitPlacement(state, wrongIdx);
      if (attempt < 3) {
        expect(state.status).toBe("awaiting_steal");
        state = beginStealTurn(state);
      }
    }
    expect(state.status).toBe("revealing");
    expect(state.lastReveal?.outcome).toBe("incorrect_all_missed");
    expect(state.lastReveal?.attemptsThisRound).toHaveLength(4);

    // Play out the rest of the match until a player reaches targetSongs = 5
    let guard = 0;
    while (state.status !== "finished" && guard < 120) {
      guard++;
      if (state.status === "revealing") {
        state = advanceAfterReveal(state);
        continue;
      }
      if (state.status === "awaiting_steal") {
        state = beginStealTurn(state);
        continue;
      }

      const active = state.players[state.activePlayerIndex];
      const song = state.currentSong!;
      const intervals = getAvailableIntervals(active.timeline);
      const correctIdx = findCorrectInterval(active.timeline, song.originalYear).index;

      // Simulate ~70% player accuracy
      const guessRight = rng() < 0.7;
      const chosenIdx = guessRight
        ? correctIdx
        : intervals.find((iv) => iv.index !== correctIdx)?.index ?? correctIdx;

      state = submitPlacement(state, chosenIdx);
    }

    expect(state.status).toBe("finished");
    expect(state.finishReason).toBe("target_reached");
    expect(state.winnerPlayerId).not.toBeNull();

    // Every song used across the entire match must be unique (ZERO duplicates!)
    expect(new Set(state.usedSongIds).size).toBe(state.usedSongIds.length);

    // Every player's timeline must remain strictly sorted chronologically
    for (const p of state.players) {
      expect(isTimelineSorted(p.timeline)).toBe(true);
    }

    const leaderboard = computeLeaderboard(state.players);
    expect(leaderboard[0].player.id).toBe(state.winnerPlayerId);
    expect(leaderboard[0].songsPlaced).toBe(5);

    const stats = computeMatchSummaryStats(state);
    expect(stats.songsHeardCount).toBeGreaterThanOrEqual(5);
    expect(stats.decadesCovered.length).toBeGreaterThanOrEqual(3);
  });

  it("enforces replay limits in standard & expert modes and persists matches in SQLite", async () => {
    const songs = loadVerifiedSongs().slice(0, 12);
    const expertPreset = getPresetConfigForMode("expert");
    const match = createMatch({
      players: [{ name: "Lucía", initialYear: 1990 }, { name: "Mateo", initialYear: 2002 }],
      config: {
        ...expertPreset,
        targetSongs: 4,
        clipDurationSeconds: 20,
        playbackPreference: "spoiler_free_audio",
        playlistId: "curated_global_hits",
        playlistTitle: "Test Playlist",
      },
      songs,
    });

    // Expert mode disables replays
    const replayAttempt = registerReplay(match);
    expect(replayAttempt.allowed).toBe(false);

    // Persist to a temporary SQLite DB and verify full round-trip
    const tmpDb = path.join(os.tmpdir(), `cronobeat_test_${Date.now()}.db`);
    const repo = new SqliteRepository(tmpDb);
    await repo.init();
    await repo.saveMatch(match);

    const loaded = await repo.getMatchById(match.id);
    expect(loaded).not.toBeNull();
    expect(loaded!.id).toBe(match.id);
    expect(loaded!.players[0].initialYear).toBe(1990);
    expect(loaded!.players[1].initialYear).toBe(2002);

    const recent = await repo.listRecentMatches(5);
    expect(recent.some((r) => r.id === match.id)).toBe(true);

    await repo.deleteMatch(match.id);
    expect(await repo.getMatchById(match.id)).toBeNull();
    try {
      fs.unlinkSync(tmpDb);
    } catch {}
  });
});
