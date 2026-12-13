import type { IGameRepository } from "@/db/types";
import { computeLeaderboard, drawNextUnusedSong } from "@/domain/gameEngine";
import type { DiscardedSongAudit, MatchState, SongMetadata } from "@/domain/types";
import {
  aiSongVerifier,
  isGeminiConfigured,
  type AiVerifierOptions,
} from "./aiYearVerifier";

export interface GatekeeperOptions extends AiVerifierOptions {
  repo?: IGameRepository;
  now?: () => string;
}

/**
 * Progressive Per-Turn AI Song Gatekeeper.
 *
 * Implements the strict guarantee:
 * "Verify each song as the match progresses, and ANY song whose original year
 *  or playable audio/video stream cannot be verified MUST NOT be played."
 *
 * Inspects `state.currentSong`; if unverified or unplayable, discards it, records
 * the audit reason, and iteratively tests the next unused candidate in `state.deck`
 * until a 100% verified, playable song is locked in (or the deck is exhausted).
 */
export async function ensureVerifiedPlayableCurrentSong(
  initialState: MatchState,
  options?: GatekeeperOptions
): Promise<MatchState> {
  if (initialState.status !== "playing" || !initialState.currentSong) {
    return initialState;
  }

  const now = options?.now ?? (() => new Date().toISOString());
  const engineLabel = isGeminiConfigured(options?.geminiApiKey)
    ? "gemini_ai_grounded"
    : "multi_source_consensus";

  let state: MatchState = {
    ...initialState,
    deck: [...initialState.deck],
    usedSongIds: [...initialState.usedSongIds],
    discardedSongIds: [...(initialState.discardedSongIds ?? [])],
    discardedSongs: [...(initialState.discardedSongs ?? [])],
  };

  let candidate: SongMetadata | null = state.currentSong;
  let discardedThisStep = state.discardedBeforeCurrentTurn ?? 0;

  while (candidate) {
    // Check if DB already has an updated AI verification or rejection for this song ID
    if (options?.repo && candidate.verificationStatus !== "ai_verified" && !options.forceReverify) {
      const cachedDbSong = await options.repo.getSongById(candidate.id);
      if (cachedDbSong?.verificationStatus === "rejected") {
        candidate = { ...cachedDbSong };
      } else if (
        cachedDbSong?.verificationStatus === "ai_verified" &&
        cachedDbSong.aiVerification
      ) {
        candidate = cachedDbSong;
      }
    }

    // Immediate skip if already marked rejected in DB
    if (candidate.verificationStatus === "rejected") {
      const timestamp = now();
      state.usedSongIds = state.usedSongIds.filter((id) => id !== candidate!.id);
      if (!state.discardedSongIds!.includes(candidate.id)) {
        state.discardedSongIds!.push(candidate.id);
        state.discardedSongs = [
          {
            songId: candidate.id,
            rawTitle: candidate.title,
            artist: candidate.artist,
            youtubeVideoId: candidate.youtubeVideoId,
            reason: "Descartada previamente por el verificador IA (año o audio no verificable).",
            engine: engineLabel,
            roundNumber: state.roundNumber,
            discardedAt: timestamp,
          },
          ...(state.discardedSongs ?? []),
        ];
        discardedThisStep++;
      }
      candidate = drawNextUnusedSong(state);
      continue;
    }

    const outcome = await aiSongVerifier.verifyCandidateSong(candidate, options);

    if (outcome.status === "verified") {
      const verifiedSong = outcome.song;

      // Persist verified metadata & AI audit stamp to database cache
      if (options?.repo) {
        await options.repo.saveSong(verifiedSong).catch(() => {});
      }

      const updatedDeck = state.deck.map((s) =>
        s.id === verifiedSong.id ? verifiedSong : s
      );
      const updatedUsedIds = state.usedSongIds.includes(verifiedSong.id)
        ? state.usedSongIds
        : [...state.usedSongIds, verifiedSong.id];

      return {
        ...state,
        deck: updatedDeck,
        usedSongIds: updatedUsedIds,
        currentSong: verifiedSong,
        discardedBeforeCurrentTurn: discardedThisStep,
        updatedAt: now(),
      };
    }

    // CANDIDATE FAILED AI YEAR OR STREAM PLAYABILITY VERIFICATION -> DO NOT PLAY IT!
    const timestamp = now();
    const rejectedSong: SongMetadata = {
      ...candidate,
      verificationStatus: "rejected",
    };

    if (options?.repo) {
      await options.repo.saveSong(rejectedSong).catch(() => {});
    }

    // Remove from usedSongIds because it was NEVER played to any player
    state.usedSongIds = state.usedSongIds.filter((id) => id !== candidate!.id);
    if (!state.discardedSongIds!.includes(candidate.id)) {
      state.discardedSongIds!.push(candidate.id);
    }

    const auditEntry: DiscardedSongAudit = {
      songId: candidate.id,
      rawTitle: candidate.title,
      artist: candidate.artist,
      youtubeVideoId: candidate.youtubeVideoId,
      reason: outcome.report.reason,
      engine: engineLabel,
      roundNumber: state.roundNumber,
      discardedAt: timestamp,
    };

    state.discardedSongs = [auditEntry, ...(state.discardedSongs ?? [])];
    state.deck = state.deck.map((s) => (s.id === candidate!.id ? rejectedSong : s));
    discardedThisStep++;

    // Advance immediately to inspect the next unused song in the deck
    candidate = drawNextUnusedSong(state);
  }

  // No verifiable & playable songs left in the entire deck!
  if (state.roundNumber === 1 && state.discoveredHistory.length === 0) {
    throw new Error(
      "El verificador IA revisó las pistas de esta playlist y ninguna pudo confirmarse con un año original fiable y audio reproducible."
    );
  }

  const leaderboard = computeLeaderboard(state.players);
  return {
    ...state,
    status: "finished",
    currentSong: null,
    discardedBeforeCurrentTurn: discardedThisStep,
    winnerPlayerId: leaderboard[0]?.player.id ?? null,
    finishReason: "deck_exhausted",
    updatedAt: now(),
  };
}
