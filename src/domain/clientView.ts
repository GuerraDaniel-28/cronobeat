import { toBlindTrackView } from "./gameEngine";
import type { BlindTrackView, MatchState } from "./types";

/**
 * Spoiler-safe projection of MatchState returned by backend API routes.
 * Strips the unplayed `deck` and hides `currentSong` metadata until `revealing`/`finished`.
 */
export interface ClientMatchView extends Omit<MatchState, "deck" | "currentSong"> {
  totalDeckSize: number;
  remainingDeckCount: number;
  totalDiscardedCount: number;
  blindTrack: BlindTrackView | null;
}

export function toClientMatchView(state: MatchState): ClientMatchView {
  const { deck, currentSong, ...rest } = state;
  const excludedSet = new Set([
    ...state.usedSongIds,
    ...(state.discardedSongIds ?? []),
  ]);
  const remainingDeckCount = deck.filter(
    (s) => !excludedSet.has(s.id) && s.verificationStatus !== "rejected"
  ).length;

  return {
    ...rest,
    totalDeckSize: deck.length,
    remainingDeckCount,
    totalDiscardedCount: state.discardedSongs?.length ?? 0,
    blindTrack:
      currentSong && (state.status === "playing" || state.status === "awaiting_steal")
        ? toBlindTrackView(
            currentSong,
            state.roundNumber,
            state.discardedBeforeCurrentTurn ?? 0
          )
        : null,
  };
}
