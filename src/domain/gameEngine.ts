import {
  buildPlacementExplanation,
  countPlacedSongs,
  createInitialAnchorEntry,
  describeIntervalSubdivision,
  generateRandomInitialYear,
  insertSongIntoTimeline,
  validatePlacement,
} from "./timeline";
import type {
  BlindTrackView,
  GameMode,
  LeaderboardEntry,
  MatchConfig,
  MatchState,
  MatchSummaryStats,
  MultiplayerMode,
  PlayerConfigInput,
  PlayerState,
  RevealPayload,
  SongMetadata,
  TurnAttemptRecord,
} from "./types";

export const PLAYER_ACCENT_PALETTE = [
  "#1ED760", // Acid Emerald
  "#F5A623", // Vinyl Amber
  "#38BDF8", // Hi-Fi Sky
  "#FF5A5F", // Coral Vermilion
  "#2DD4BF", // Studio Mint
  "#FB923C", // Warm Copper
  "#A3E635", // Chartreuse Volt
  "#F472B6", // Magenta Vinyl
] as const;

export function getPresetConfigForMode(mode: GameMode): Pick<
  MatchConfig,
  "gameMode" | "cascadeSteal" | "allowReplay" | "maxReplaysPerTurn" | "missPenalty" | "pointsPerHit"
> {
  switch (mode) {
    case "cascade_steal":
      return {
        gameMode: "cascade_steal",
        cascadeSteal: true,
        allowReplay: true,
        maxReplaysPerTurn: 0,
        missPenalty: "none",
        pointsPerHit: 1,
      };
    case "standard":
      return {
        gameMode: "standard",
        cascadeSteal: false,
        allowReplay: true,
        maxReplaysPerTurn: 2,
        missPenalty: "none",
        pointsPerHit: 1,
      };
    case "expert":
      return {
        gameMode: "expert",
        cascadeSteal: true,
        allowReplay: false,
        maxReplaysPerTurn: 0,
        missPenalty: "minus_point",
        pointsPerHit: 1,
      };
  }
}

export function generateRoomCode(rng: () => number = Math.random): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  for (let i = 0; i < 6; i++) {
    code += alphabet[Math.floor(rng() * alphabet.length)];
  }
  return code;
}

export function shuffleSongs(
  songs: readonly SongMetadata[],
  rng: () => number = Math.random
): SongMetadata[] {
  const copy = [...songs];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/**
 * Deduplicates songs by unique ID and normalized (artist + title) so no song can repeat.
 */
export function deduplicateSongs(songs: readonly SongMetadata[]): SongMetadata[] {
  const seenIds = new Set<string>();
  const seenKeys = new Set<string>();
  const result: SongMetadata[] = [];

  for (const song of songs) {
    const normKey = `${song.artist.trim().toLowerCase()}::${song.title.trim().toLowerCase()}`;
    if (seenIds.has(song.id) || seenKeys.has(normKey)) {
      continue;
    }
    seenIds.add(song.id);
    seenKeys.add(normKey);
    result.push(song);
  }
  return result;
}

/**
 * Projects a song into a strictly spoiler-free view for the blind player UI.
 */
export function toBlindTrackView(
  song: SongMetadata,
  roundNumber: number,
  discardedBeforeThisTurn = 0
): BlindTrackView {
  const aiAudit = song.aiVerification;
  return {
    trackToken: `round_${roundNumber}_${song.id}`,
    youtubeVideoId: song.youtubeVideoId,
    previewAudioUrl: song.previewAudioUrl,
    isEmbeddable: song.isEmbeddable,
    aiVerified: song.verificationStatus === "ai_verified" || Boolean(aiAudit?.verified),
    verifierEngine: aiAudit?.engine ?? "multi_source_consensus",
    confidencePercent: Math.round((aiAudit?.confidence ?? 0.9) * 100),
    playableAudioVerified: aiAudit?.playableAudioVerified ?? Boolean(song.previewAudioUrl),
    playableYoutubeVerified:
      aiAudit?.playableYoutubeVerified ?? Boolean(song.youtubeVideoId && song.isEmbeddable),
    discardedBeforeThisTurn,
  };
}

export interface CreateMatchInput {
  id?: string;
  roomCode?: string;
  multiplayerMode?: MultiplayerMode;
  players: PlayerConfigInput[];
  config: MatchConfig;
  songs: SongMetadata[];
  rng?: () => number;
  now?: () => string;
}

/**
 * Initializes a new match:
 * - Requires at least 2 players.
 * - Gives each player ONE single random initial anchor year between 1960 and 2025.
 * - Shuffles deduplicated candidate/verified songs and deals the first non-rejected track.
 */
export function createMatch(input: CreateMatchInput): MatchState {
  const rng = input.rng ?? Math.random;
  const now = input.now ?? (() => new Date().toISOString());

  if (input.players.length < 2) {
    throw new Error("Se necesitan al menos 2 jugadores para iniciar una partida.");
  }

  const eligibleSongs = deduplicateSongs(input.songs).filter(
    (s) => s.verificationStatus !== "rejected"
  );
  if (eligibleSongs.length === 0) {
    throw new Error("La playlist no contiene canciones disponibles para verificar y jugar.");
  }

  const shuffledDeck = shuffleSongs(eligibleSongs, rng);
  const firstSong = shuffledDeck[0];
  const timestamp = now();
  const matchId = input.id ?? `match_${Date.now()}_${Math.floor(rng() * 1e6).toString(36)}`;

  const players: PlayerState[] = input.players.map((p, idx) => {
    const id = `player_${idx + 1}_${Math.floor(rng() * 1e5).toString(36)}`;
    const initialYear = p.initialYear ?? generateRandomInitialYear(rng);
    const trimmedName = p.name.trim() || `Jugador ${idx + 1}`;
    return {
      id,
      name: trimmedName,
      seatOrder: idx,
      accentColor: p.accentColor || PLAYER_ACCENT_PALETTE[idx % PLAYER_ACCENT_PALETTE.length],
      initialYear,
      timeline: [createInitialAnchorEntry(id, initialYear)],
      score: 0,
      correctCount: 0,
      wrongCount: 0,
      stealsWon: 0,
      currentStreak: 0,
      bestStreak: 0,
      narrowestIntervalWon: null,
      deviceSessionId: p.deviceSessionId ?? null,
    };
  });

  return {
    id: matchId,
    roomCode: input.roomCode ?? generateRoomCode(rng),
    multiplayerMode: input.multiplayerMode ?? "local_pass_and_play",
    status: "playing",
    config: input.config,
    players,
    deck: shuffledDeck,
    usedSongIds: [firstSong.id],
    discardedSongIds: [],
    discardedSongs: [],
    discardedBeforeCurrentTurn: 0,
    currentSong: firstSong,
    roundNumber: 1,
    songsHeardCount: 1,
    ownerPlayerIndex: 0,
    activePlayerIndex: 0,
    attemptedPlayerIdsThisRound: [],
    attemptsThisRound: [],
    replaysUsedThisTurn: 0,
    pendingSteal: null,
    lastReveal: null,
    discoveredHistory: [],
    winnerPlayerId: null,
    finishReason: null,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

export function drawNextUnusedSong(state: MatchState): SongMetadata | null {
  const excluded = new Set([
    ...state.usedSongIds,
    ...(state.discardedSongIds ?? []),
  ]);
  for (const candidate of state.deck) {
    if (!excluded.has(candidate.id) && candidate.verificationStatus !== "rejected") {
      return candidate;
    }
  }
  return null;
}

function findNextStealPlayerIndex(
  players: readonly PlayerState[],
  currentIndex: number,
  attemptedPlayerIds: readonly string[]
): number | null {
  const attemptedSet = new Set(attemptedPlayerIds);
  const count = players.length;

  for (let step = 1; step < count; step++) {
    const candidateIdx = (currentIndex + step) % count;
    if (!attemptedSet.has(players[candidateIdx].id)) {
      return candidateIdx;
    }
  }
  return null;
}

/**
 * Evaluates the active player's interval selection for the current song.
 * Implements rotating turns + cascade steal opportunity on miss without spoiling.
 */
export function submitPlacement(
  state: MatchState,
  intervalIndex: number,
  now: () => string = () => new Date().toISOString()
): MatchState {
  if (state.status !== "playing" || !state.currentSong) {
    throw new Error("No hay un turno activo esperando respuesta.");
  }

  const song = state.currentSong;
  const activePlayer = state.players[state.activePlayerIndex];
  const isStealAttempt = state.activePlayerIndex !== state.ownerPlayerIndex;

  const { isValid, selectedInterval, correctInterval } = validatePlacement(
    activePlayer.timeline,
    intervalIndex,
    song.originalYear
  );

  const timestamp = now();

  if (isValid) {
    const { timeline, insertedEntry } = insertSongIntoTimeline(activePlayer.timeline, song, {
      roundNumber: state.roundNumber,
      placedViaSteal: isStealAttempt,
    });

    const pointsDelta = state.config.pointsPerHit;
    const nextStreak = activePlayer.currentStreak + 1;
    const narrowestCandidate =
      selectedInterval.spanWidth !== null
        ? activePlayer.narrowestIntervalWon === null
          ? selectedInterval.spanWidth
          : Math.min(activePlayer.narrowestIntervalWon, selectedInterval.spanWidth)
        : activePlayer.narrowestIntervalWon;

    const updatedPlayer: PlayerState = {
      ...activePlayer,
      timeline,
      score: activePlayer.score + pointsDelta,
      correctCount: activePlayer.correctCount + 1,
      stealsWon: activePlayer.stealsWon + (isStealAttempt ? 1 : 0),
      currentStreak: nextStreak,
      bestStreak: Math.max(activePlayer.bestStreak, nextStreak),
      narrowestIntervalWon: narrowestCandidate,
    };

    const updatedPlayers = state.players.map((p, idx) =>
      idx === state.activePlayerIndex ? updatedPlayer : p
    );

    const attemptRecord: TurnAttemptRecord = {
      playerId: activePlayer.id,
      playerName: activePlayer.name,
      isStealAttempt,
      selectedIntervalIndex: selectedInterval.index,
      selectedIntervalLabel: selectedInterval.label,
      correctIntervalIndex: correctInterval.index,
      correctIntervalLabel: correctInterval.label,
      isCorrect: true,
      pointsDelta,
    };

    const attemptsThisRound = [...state.attemptsThisRound, attemptRecord];
    const subdivisionSummary = describeIntervalSubdivision(selectedInterval, song.originalYear);
    const explanation = buildPlacementExplanation({
      song,
      isValid: true,
      selectedInterval,
      correctInterval,
      wasSteal: isStealAttempt,
    });

    const reveal: RevealPayload = {
      song,
      outcome: isStealAttempt ? "steal_correct" : "correct",
      respondingPlayerId: activePlayer.id,
      respondingPlayerName: activePlayer.name,
      selectedInterval,
      correctInterval,
      explanation,
      subdivisionSummary,
      insertedEntryId: insertedEntry.id,
      pointsDelta,
      attemptsThisRound,
    };

    const placedSongsCount = countPlacedSongs(updatedPlayer.timeline);
    const reachedTarget = placedSongsCount >= state.config.targetSongs;

    return {
      ...state,
      status: "revealing",
      players: updatedPlayers,
      attemptedPlayerIdsThisRound: [...state.attemptedPlayerIdsThisRound, activePlayer.id],
      attemptsThisRound,
      pendingSteal: null,
      lastReveal: reveal,
      discoveredHistory: [
        {
          roundNumber: state.roundNumber,
          song,
          wonByPlayerId: activePlayer.id,
          wonByPlayerName: activePlayer.name,
          wasSteal: isStealAttempt,
          discoveredAt: timestamp,
        },
        ...state.discoveredHistory,
      ],
      winnerPlayerId: reachedTarget ? activePlayer.id : state.winnerPlayerId,
      finishReason: reachedTarget ? "target_reached" : state.finishReason,
      updatedAt: timestamp,
    };
  }

  // INCORRECT PLACEMENT
  const pointsDelta =
    state.config.missPenalty === "minus_point" && activePlayer.score > 0 ? -1 : 0;

  const updatedPlayer: PlayerState = {
    ...activePlayer,
    score: Math.max(0, activePlayer.score + pointsDelta),
    wrongCount: activePlayer.wrongCount + 1,
    currentStreak: 0,
  };

  const updatedPlayers = state.players.map((p, idx) =>
    idx === state.activePlayerIndex ? updatedPlayer : p
  );

  const attemptRecord: TurnAttemptRecord = {
    playerId: activePlayer.id,
    playerName: activePlayer.name,
    isStealAttempt,
    selectedIntervalIndex: selectedInterval.index,
    selectedIntervalLabel: selectedInterval.label,
    correctIntervalIndex: correctInterval.index,
    correctIntervalLabel: correctInterval.label,
    isCorrect: false,
    pointsDelta,
  };

  const attemptedPlayerIdsThisRound = [...state.attemptedPlayerIdsThisRound, activePlayer.id];
  const attemptsThisRound = [...state.attemptsThisRound, attemptRecord];

  // Section 5: Cascade steal — pass the same song (without spoiling!) to the next player
  if (state.config.cascadeSteal) {
    const nextStealIdx = findNextStealPlayerIndex(
      updatedPlayers,
      state.activePlayerIndex,
      attemptedPlayerIdsThisRound
    );

    if (nextStealIdx !== null) {
      const nextPlayer = updatedPlayers[nextStealIdx];
      return {
        ...state,
        status: "awaiting_steal",
        players: updatedPlayers,
        attemptedPlayerIdsThisRound,
        attemptsThisRound,
        pendingSteal: {
          failedPlayerId: activePlayer.id,
          failedPlayerName: activePlayer.name,
          failedIntervalLabel: selectedInterval.label,
          nextPlayerId: nextPlayer.id,
          nextPlayerName: nextPlayer.name,
          attemptNumber: attemptedPlayerIdsThisRound.length + 1,
          totalPlayers: updatedPlayers.length,
        },
        lastReveal: null,
        updatedAt: timestamp,
      };
    }
  }

  // No more steal attempts — reveal song, correct position, and clear explanation
  const explanation = buildPlacementExplanation({
    song,
    isValid: false,
    selectedInterval,
    correctInterval,
    wasSteal: isStealAttempt,
  });

  const reveal: RevealPayload = {
    song,
    outcome: state.config.cascadeSteal ? "incorrect_all_missed" : "incorrect_single",
    respondingPlayerId: activePlayer.id,
    respondingPlayerName: activePlayer.name,
    selectedInterval,
    correctInterval,
    explanation,
    pointsDelta,
    attemptsThisRound,
  };

  return {
    ...state,
    status: "revealing",
    players: updatedPlayers,
    attemptedPlayerIdsThisRound,
    attemptsThisRound,
    pendingSteal: null,
    lastReveal: reveal,
    discoveredHistory: [
      {
        roundNumber: state.roundNumber,
        song,
        wonByPlayerId: null,
        wonByPlayerName: null,
        wasSteal: false,
        discoveredAt: timestamp,
      },
      ...state.discoveredHistory,
    ],
    updatedAt: timestamp,
  };
}

/**
 * Transitions from the spoiler-free steal handoff banner into the next player's steal turn.
 */
export function beginStealTurn(
  state: MatchState,
  now: () => string = () => new Date().toISOString()
): MatchState {
  if (state.status !== "awaiting_steal" || !state.pendingSteal) {
    throw new Error("No hay una oportunidad de robo pendiente.");
  }

  const nextIdx = state.players.findIndex((p) => p.id === state.pendingSteal!.nextPlayerId);
  if (nextIdx === -1) {
    throw new Error("Jugador siguiente para robo no encontrado.");
  }

  return {
    ...state,
    status: "playing",
    activePlayerIndex: nextIdx,
    replaysUsedThisTurn: 0,
    pendingSteal: null,
    updatedAt: now(),
  };
}

/**
 * Advances from the Reveal screen to either the Results screen (if won or deck empty)
 * or the next player's rotating turn with a fresh unplayed song.
 */
export function advanceAfterReveal(
  state: MatchState,
  now: () => string = () => new Date().toISOString()
): MatchState {
  if (state.status !== "revealing") {
    throw new Error("La partida no se encuentra en la pantalla de revelación.");
  }

  const timestamp = now();

  // Check if someone already hit targetSongs
  if (state.winnerPlayerId) {
    return {
      ...state,
      status: "finished",
      finishReason: state.finishReason ?? "target_reached",
      updatedAt: timestamp,
    };
  }

  const nextSong = drawNextUnusedSong(state);
  if (!nextSong) {
    const leaderboard = computeLeaderboard(state.players);
    return {
      ...state,
      status: "finished",
      currentSong: null,
      winnerPlayerId: leaderboard[0]?.player.id ?? null,
      finishReason: "deck_exhausted",
      updatedAt: timestamp,
    };
  }

  const nextOwnerIndex = (state.ownerPlayerIndex + 1) % state.players.length;

  return {
    ...state,
    status: "playing",
    currentSong: nextSong,
    usedSongIds: [...state.usedSongIds, nextSong.id],
    discardedBeforeCurrentTurn: 0,
    roundNumber: state.roundNumber + 1,
    songsHeardCount: state.songsHeardCount + 1,
    ownerPlayerIndex: nextOwnerIndex,
    activePlayerIndex: nextOwnerIndex,
    attemptedPlayerIdsThisRound: [],
    attemptsThisRound: [],
    replaysUsedThisTurn: 0,
    pendingSteal: null,
    lastReveal: null,
    updatedAt: timestamp,
  };
}

/**
 * Handles playback failures (e.g. YouTube region block or broken preview) gracefully:
 * marks the broken track as discarded and replaces it with another unused song without penalty.
 */
export function skipUnplayableSong(
  state: MatchState,
  now: () => string = () => new Date().toISOString(),
  reason = "Descartada automáticamente: fuente de audio/video no disponible al intentar reproducir."
): MatchState {
  if (state.status !== "playing") {
    return state;
  }

  const timestamp = now();
  const broken = state.currentSong;
  const nextDiscardedIds = broken
    ? Array.from(new Set([...(state.discardedSongIds ?? []), broken.id]))
    : state.discardedSongIds ?? [];
  const nextDiscardedAudit = broken
    ? [
        {
          songId: broken.id,
          rawTitle: broken.title,
          artist: broken.artist,
          youtubeVideoId: broken.youtubeVideoId,
          reason,
          engine: broken.aiVerification?.engine ?? "multi_source_consensus",
          roundNumber: state.roundNumber,
          discardedAt: timestamp,
        },
        ...(state.discardedSongs ?? []),
      ]
    : state.discardedSongs ?? [];

  const nextStateWithDiscard: MatchState = {
    ...state,
    discardedSongIds: nextDiscardedIds,
    discardedSongs: nextDiscardedAudit,
  };

  const replacement = drawNextUnusedSong(nextStateWithDiscard);
  if (!replacement) {
    const leaderboard = computeLeaderboard(state.players);
    return {
      ...nextStateWithDiscard,
      status: "finished",
      currentSong: null,
      winnerPlayerId: leaderboard[0]?.player.id ?? null,
      finishReason: "deck_exhausted",
      updatedAt: timestamp,
    };
  }

  return {
    ...nextStateWithDiscard,
    currentSong: replacement,
    usedSongIds: [...state.usedSongIds, replacement.id],
    discardedBeforeCurrentTurn: (state.discardedBeforeCurrentTurn ?? 0) + (broken ? 1 : 0),
    replaysUsedThisTurn: 0,
    updatedAt: timestamp,
  };
}

/**
 * Tracks snippet replays according to the match's replay policy.
 */
export function registerReplay(
  state: MatchState,
  now: () => string = () => new Date().toISOString()
): { allowed: boolean; state: MatchState } {
  if (!state.config.allowReplay) {
    return { allowed: false, state };
  }
  if (
    state.config.maxReplaysPerTurn > 0 &&
    state.replaysUsedThisTurn >= state.config.maxReplaysPerTurn
  ) {
    return { allowed: false, state };
  }

  return {
    allowed: true,
    state: {
      ...state,
      replaysUsedThisTurn: state.replaysUsedThisTurn + 1,
      updatedAt: now(),
    },
  };
}

/**
 * Ends a match early by user request, crowning the current leader.
 */
export function finishMatchEarly(
  state: MatchState,
  now: () => string = () => new Date().toISOString()
): MatchState {
  const leaderboard = computeLeaderboard(state.players);
  return {
    ...state,
    status: "finished",
    winnerPlayerId: leaderboard[0]?.player.id ?? null,
    finishReason: "manual_end",
    updatedAt: now(),
  };
}

/**
 * Ranks players by score, then placed songs, then accuracy, then steals won.
 */
export function computeLeaderboard(players: readonly PlayerState[]): LeaderboardEntry[] {
  const enriched = players.map((player) => {
    const songsPlaced = countPlacedSongs(player.timeline);
    const totalAttempts = player.correctCount + player.wrongCount;
    const accuracyPercent =
      totalAttempts > 0 ? Math.round((player.correctCount / totalAttempts) * 100) : 0;

    return {
      player,
      songsPlaced,
      totalAttempts,
      accuracyPercent,
    };
  });

  enriched.sort((a, b) => {
    if (b.player.score !== a.player.score) return b.player.score - a.player.score;
    if (b.songsPlaced !== a.songsPlaced) return b.songsPlaced - a.songsPlaced;
    if (b.accuracyPercent !== a.accuracyPercent) return b.accuracyPercent - a.accuracyPercent;
    if (b.player.stealsWon !== a.player.stealsWon) return b.player.stealsWon - a.player.stealsWon;
    return a.player.seatOrder - b.player.seatOrder;
  });

  return enriched.map((item, idx) => ({
    rank: idx + 1,
    ...item,
  }));
}

/**
 * Computes rich end-of-match summary statistics across all players and discovered tracks.
 */
export function computeMatchSummaryStats(state: MatchState): MatchSummaryStats {
  const totalCorrectPlacements = state.players.reduce((sum, p) => sum + p.correctCount, 0);
  const totalWrongAttempts = state.players.reduce((sum, p) => sum + p.wrongCount, 0);
  const totalSteals = state.players.reduce((sum, p) => sum + p.stealsWon, 0);
  const totalAttempts = totalCorrectPlacements + totalWrongAttempts;
  const overallAccuracyPercent =
    totalAttempts > 0 ? Math.round((totalCorrectPlacements / totalAttempts) * 100) : 0;

  const decadeSet = new Set<number>();
  for (const item of state.discoveredHistory) {
    decadeSet.add(item.song.decade);
  }
  const decadesCovered = Array.from(decadeSet).sort((a, b) => a - b);

  let narrowestHit: { playerName: string; spanYears: number } | null = null;
  let longestStreak: { playerName: string; streak: number } | null = null;

  for (const p of state.players) {
    if (
      p.narrowestIntervalWon !== null &&
      (narrowestHit === null || p.narrowestIntervalWon < narrowestHit.spanYears)
    ) {
      narrowestHit = { playerName: p.name, spanYears: p.narrowestIntervalWon };
    }
    if (p.bestStreak > 0 && (longestStreak === null || p.bestStreak > longestStreak.streak)) {
      longestStreak = { playerName: p.name, streak: p.bestStreak };
    }
  }

  return {
    totalRounds: state.roundNumber,
    songsHeardCount: state.songsHeardCount,
    totalCorrectPlacements,
    totalWrongAttempts,
    totalSteals,
    overallAccuracyPercent,
    decadesCovered,
    narrowestHit,
    longestStreak,
  };
}
