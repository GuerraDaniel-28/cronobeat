import type {
  MatchState,
  OnlineRoomState,
  PlaylistRecord,
  SongMetadata,
} from "@/domain/types";

export interface MatchSummaryRow {
  id: string;
  roomCode: string;
  playlistTitle: string;
  status: MatchState["status"];
  roundNumber: number;
  songsHeardCount: number;
  targetSongs: number;
  players: Array<{
    id: string;
    name: string;
    score: number;
    accentColor: string;
    initialYear: number;
  }>;
  winnerPlayerId: string | null;
  updatedAt: string;
}

export interface IGameRepository {
  readonly backendName: "postgresql" | "sqlite";
  init(): Promise<void>;
  listPlaylists(): Promise<PlaylistRecord[]>;
  getPlaylistById(id: string): Promise<PlaylistRecord | null>;
  savePlaylist(playlist: PlaylistRecord): Promise<void>;
  saveSong(song: SongMetadata): Promise<void>;
  saveMatch(match: MatchState): Promise<void>;
  getMatchById(id: string): Promise<MatchState | null>;
  listRecentMatches(limit?: number): Promise<MatchSummaryRow[]>;
  deleteMatch(id: string): Promise<void>;
  getSongById(id: string): Promise<SongMetadata | null>;
  saveOnlineRoom(room: OnlineRoomState): Promise<void>;
  getOnlineRoomByCode(roomCode: string): Promise<OnlineRoomState | null>;
  listActiveOnlineRooms(limit?: number): Promise<OnlineRoomState[]>;
}
