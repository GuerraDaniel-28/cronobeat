// ============================================================================
// CRONOBEAT — Core Domain Types (Music-Provider & UI Agnostic)
// ============================================================================

export type YearConfidence =
  | "ai_verified_high"
  | "verified_multi_source"
  | "verified_single_source"
  | "unverified_candidate";
export type SongVerificationStatus = "pending" | "ai_verified" | "rejected";
export type AiVerifierEngine = "gemini_ai_grounded" | "multi_source_consensus";
export type ReleaseType = "single" | "album" | "ep";
export type GameMode = "cascade_steal" | "standard" | "expert";
export type MissPenalty = "none" | "minus_point";
export type PlaybackPreference = "spoiler_free_audio" | "youtube_iframe";
export type MatchStatus = "playing" | "awaiting_steal" | "revealing" | "finished";
export type MultiplayerMode = "local_pass_and_play" | "online_realtime";

export interface AiVerificationAudit {
  verified: boolean;
  engine: AiVerifierEngine;
  model?: string | null;
  confidence: number;
  reasoning: string;
  sourcesChecked: string[];
  playableAudioVerified: boolean;
  playableYoutubeVerified: boolean;
  verifiedAt: string;
}

export interface DiscardedSongAudit {
  songId: string;
  rawTitle: string;
  artist: string;
  youtubeVideoId?: string | null;
  reason: string;
  engine: AiVerifierEngine;
  roundNumber: number;
  discardedAt: string;
}

export interface SongMetadata {
  id: string;
  title: string;
  artist: string;
  originalYear: number;
  album: string;
  coverUrl: string;
  youtubeVideoId: string | null;
  playbackUrl: string;
  previewAudioUrl: string | null;
  genre: string;
  decade: number;
  yearSource: string;
  yearConfidence: YearConfidence;
  releaseType: ReleaseType;
  musicbrainzId?: string | null;
  itunesTrackId?: string | null;
  wikidataId?: string | null;
  rawChannelTitle?: string | null;
  isEmbeddable: boolean;
  verificationStatus?: SongVerificationStatus;
  aiVerification?: AiVerificationAudit | null;
}

/**
 * Spoiler-free projection sent to the playback surface during an active turn.
 * Deliberately strips title, artist, cover, album, genre, decade, and year,
 * while confirming AI verification & stream playability status.
 */
export interface BlindTrackView {
  trackToken: string;
  youtubeVideoId: string | null;
  previewAudioUrl: string | null;
  isEmbeddable: boolean;
  aiVerified: boolean;
  verifierEngine: AiVerifierEngine;
  confidencePercent: number;
  playableAudioVerified: boolean;
  playableYoutubeVerified: boolean;
  discardedBeforeThisTurn: number;
}

export interface PlaylistRecord {
  id: string;
  title: string;
  description: string;
  sourceType: "youtube_api" | "youtube_rss" | "curated_verified";
  sourceUrl: string | null;
  externalPlaylistId: string | null;
  coverUrl: string | null;
  totalScanned: number;
  totalVerified: number;
  totalRejected: number;
  songs: SongMetadata[];
  createdAt: string;
}

export interface RejectedTrackReport {
  rawTitle: string;
  youtubeVideoId?: string;
  reason: string;
}

export interface TimelineEntry {
  id: string;
  year: number;
  isInitialAnchor: boolean;
  song: SongMetadata | null;
  placedOrder: number;
  placedViaSteal: boolean;
  roundNumber: number;
}

/**
 * Visual column grouping entries that share the exact same release year
 * so same-year songs never break chronological ordering or create empty gaps.
 */
export interface TimelineYearColumn {
  year: number;
  entries: TimelineEntry[];
}

export interface TimelineInterval {
  /** Index from 0 to distinctYears.length */
  index: number;
  /** Lower bound year (inclusive), null for leftmost open interval */
  minYear: number | null;
  /** Upper bound year (inclusive), null for rightmost open interval */
  maxYear: number | null;
  /** Human-readable Spanish label, e.g. "Antes de 1988" or "Entre 1988 y 1992" */
  label: string;
  /** Compact chip label, e.g. "< 1988", "1988 – 1992", "> 1995" */
  shortLabel: string;
  /** Width in years for bounded intervals; null for unbounded ends */
  spanWidth: number | null;
}

export interface PlayerConfigInput {
  name: string;
  accentColor?: string;
  initialYear?: number;
  deviceSessionId?: string | null;
}

export interface MatchConfig {
  targetSongs: number;
  clipDurationSeconds: number;
  gameMode: GameMode;
  cascadeSteal: boolean;
  allowReplay: boolean;
  maxReplaysPerTurn: number;
  pointsPerHit: number;
  missPenalty: MissPenalty;
  playbackPreference: PlaybackPreference;
  playlistId: string;
  playlistTitle: string;
}

export interface PlayerState {
  id: string;
  name: string;
  seatOrder: number;
  accentColor: string;
  /** Every player begins with ONE single random year between 1960 and 2025 */
  initialYear: number;
  /** Always strictly sorted by year ASC, placedOrder ASC */
  timeline: TimelineEntry[];
  /** Game score — explicitly separated from total songs heard */
  score: number;
  correctCount: number;
  wrongCount: number;
  stealsWon: number;
  currentStreak: number;
  bestStreak: number;
  narrowestIntervalWon: number | null;
  deviceSessionId?: string | null;
}

export interface TurnAttemptRecord {
  playerId: string;
  playerName: string;
  isStealAttempt: boolean;
  selectedIntervalIndex: number;
  selectedIntervalLabel: string;
  correctIntervalIndex: number;
  correctIntervalLabel: string;
  isCorrect: boolean;
  pointsDelta: number;
}

export interface StealPromptPayload {
  failedPlayerId: string;
  failedPlayerName: string;
  failedIntervalLabel: string;
  nextPlayerId: string;
  nextPlayerName: string;
  attemptNumber: number;
  totalPlayers: number;
}

export interface SubdivisionSummary {
  previousIntervalLabel: string;
  leftIntervalLabel: string;
  rightIntervalLabel: string;
  sameYearStack: boolean;
}

export interface RevealPayload {
  song: SongMetadata;
  outcome: "correct" | "steal_correct" | "incorrect_all_missed" | "incorrect_single";
  respondingPlayerId: string;
  respondingPlayerName: string;
  selectedInterval: TimelineInterval;
  correctInterval: TimelineInterval;
  explanation: string;
  subdivisionSummary?: SubdivisionSummary;
  insertedEntryId?: string;
  pointsDelta: number;
  attemptsThisRound: TurnAttemptRecord[];
}

export interface DiscoveredSongRecord {
  roundNumber: number;
  song: SongMetadata;
  wonByPlayerId: string | null;
  wonByPlayerName: string | null;
  wasSteal: boolean;
  discoveredAt: string;
}

export interface MatchState {
  id: string;
  roomCode: string;
  multiplayerMode: MultiplayerMode;
  status: MatchStatus;
  config: MatchConfig;
  players: PlayerState[];
  deck: SongMetadata[];
  usedSongIds: string[];
  discardedSongIds?: string[];
  discardedSongs?: DiscardedSongAudit[];
  discardedBeforeCurrentTurn?: number;
  currentSong: SongMetadata | null;
  roundNumber: number;
  /** Total distinct songs played/heard in the match — separated from player scores */
  songsHeardCount: number;
  /** Index of the player who owns the current rotating turn */
  ownerPlayerIndex: number;
  /** Index of the player currently answering (changes during cascade steals) */
  activePlayerIndex: number;
  attemptedPlayerIdsThisRound: string[];
  attemptsThisRound: TurnAttemptRecord[];
  replaysUsedThisTurn: number;
  pendingSteal: StealPromptPayload | null;
  lastReveal: RevealPayload | null;
  discoveredHistory: DiscoveredSongRecord[];
  winnerPlayerId: string | null;
  finishReason: "target_reached" | "deck_exhausted" | "manual_end" | null;
  createdAt: string;
  updatedAt: string;
}

export interface LeaderboardEntry {
  rank: number;
  player: PlayerState;
  accuracyPercent: number;
  songsPlaced: number;
  totalAttempts: number;
}

export interface MatchSummaryStats {
  totalRounds: number;
  songsHeardCount: number;
  totalCorrectPlacements: number;
  totalWrongAttempts: number;
  totalSteals: number;
  overallAccuracyPercent: number;
  decadesCovered: number[];
  narrowestHit: { playerName: string; spanYears: number } | null;
  longestStreak: { playerName: string; streak: number } | null;
}

export interface OnlineRoomParticipant {
  id: string;
  deviceSessionId: string;
  name: string;
  accentColor: string;
  isHost: boolean;
  joinedAt: string;
  lastSeenAt: string;
}

export interface OnlineRoomState {
  roomCode: string;
  status: "lobby" | "playing" | "finished";
  hostDeviceSessionId: string;
  playlistId: string;
  playlistTitle: string;
  config: Omit<MatchConfig, "playlistId" | "playlistTitle">;
  participants: OnlineRoomParticipant[];
  matchId: string | null;
  createdAt: string;
  updatedAt: string;
}
