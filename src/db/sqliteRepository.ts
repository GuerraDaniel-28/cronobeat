import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import type {
  MatchState,
  OnlineRoomState,
  PlaylistRecord,
  SongMetadata,
} from "@/domain/types";
import type { IGameRepository, MatchSummaryRow } from "./types";

const SQLITE_SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS playlists (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT DEFAULT '',
  source_type TEXT NOT NULL,
  source_url TEXT,
  external_playlist_id TEXT,
  cover_url TEXT,
  total_scanned INTEGER NOT NULL DEFAULT 0,
  total_verified INTEGER NOT NULL DEFAULT 0,
  total_rejected INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS songs (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  artist TEXT NOT NULL,
  original_year INTEGER NOT NULL,
  album TEXT NOT NULL DEFAULT '',
  cover_url TEXT NOT NULL,
  youtube_video_id TEXT,
  playback_url TEXT NOT NULL,
  preview_audio_url TEXT,
  genre TEXT NOT NULL DEFAULT 'Pop',
  decade INTEGER NOT NULL,
  year_source TEXT NOT NULL,
  year_confidence TEXT NOT NULL,
  release_type TEXT NOT NULL DEFAULT 'single',
  musicbrainz_id TEXT,
  itunes_track_id TEXT,
  wikidata_id TEXT,
  raw_channel_title TEXT,
  is_embeddable INTEGER NOT NULL DEFAULT 1,
  verification_status TEXT NOT NULL DEFAULT 'pending',
  ai_verification_json TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS playlist_songs (
  playlist_id TEXT NOT NULL REFERENCES playlists(id) ON DELETE CASCADE,
  song_id TEXT NOT NULL REFERENCES songs(id) ON DELETE CASCADE,
  position INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (playlist_id, song_id)
);

CREATE TABLE IF NOT EXISTS rooms (
  id TEXT PRIMARY KEY,
  room_code TEXT UNIQUE NOT NULL,
  mode TEXT NOT NULL DEFAULT 'local_pass_and_play',
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS matches (
  id TEXT PRIMARY KEY,
  room_code TEXT NOT NULL,
  playlist_id TEXT,
  playlist_title TEXT NOT NULL,
  status TEXT NOT NULL,
  config_json TEXT NOT NULL,
  state_json TEXT NOT NULL,
  owner_player_index INTEGER NOT NULL DEFAULT 0,
  active_player_index INTEGER NOT NULL DEFAULT 0,
  round_number INTEGER NOT NULL DEFAULT 1,
  songs_heard_count INTEGER NOT NULL DEFAULT 0,
  winner_player_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS match_players (
  id TEXT PRIMARY KEY,
  match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  seat_order INTEGER NOT NULL,
  accent_color TEXT NOT NULL,
  initial_year INTEGER NOT NULL,
  score INTEGER NOT NULL DEFAULT 0,
  correct_count INTEGER NOT NULL DEFAULT 0,
  wrong_count INTEGER NOT NULL DEFAULT 0,
  steals_won INTEGER NOT NULL DEFAULT 0,
  best_streak INTEGER NOT NULL DEFAULT 0,
  current_streak INTEGER NOT NULL DEFAULT 0,
  narrowest_interval_won INTEGER
);

CREATE TABLE IF NOT EXISTS timeline_entries (
  id TEXT PRIMARY KEY,
  match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  player_id TEXT NOT NULL REFERENCES match_players(id) ON DELETE CASCADE,
  song_id TEXT,
  year INTEGER NOT NULL,
  is_initial_anchor INTEGER NOT NULL DEFAULT 0,
  placed_order INTEGER NOT NULL DEFAULT 0,
  placed_via_steal INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS online_rooms (
  room_code TEXT PRIMARY KEY,
  status TEXT NOT NULL DEFAULT 'lobby',
  match_id TEXT,
  state_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
`;

interface CatalogFileShape {
  playlists?: PlaylistRecord[];
}

export class SqliteRepository implements IGameRepository {
  readonly backendName = "sqlite" as const;
  private db: DatabaseSync | null = null;
  private initialized = false;
  private readonly dbPath: string;

  constructor(dbPath?: string) {
    const defaultDir = process.env.VERCEL ? "/tmp" : path.join(process.cwd(), "data");
    this.dbPath = dbPath ?? path.join(defaultDir, "cronobeat.db");
  }

  private getDb(): DatabaseSync {
    if (!this.db) {
      fs.mkdirSync(path.dirname(this.dbPath), { recursive: true });
      this.db = new DatabaseSync(this.dbPath);
    }
    return this.db;
  }

  async init(): Promise<void> {
    if (this.initialized) return;
    const db = this.getDb();
    db.exec(SQLITE_SCHEMA);

    // Safe online column migration for pre-existing local SQLite databases
    const alterStatements = [
      `ALTER TABLE songs ADD COLUMN wikidata_id TEXT`,
      `ALTER TABLE songs ADD COLUMN raw_channel_title TEXT`,
      `ALTER TABLE songs ADD COLUMN verification_status TEXT NOT NULL DEFAULT 'pending'`,
      `ALTER TABLE songs ADD COLUMN ai_verification_json TEXT`,
    ];
    for (const stmt of alterStatements) {
      try {
        db.exec(stmt);
      } catch {
        // Column already exists
      }
    }

    await this.seedVerifiedCatalogIfNeeded();
    this.initialized = true;
  }

  private async seedVerifiedCatalogIfNeeded(): Promise<void> {
    const catalogPath = path.join(process.cwd(), "src", "data", "verifiedCatalog.json");
    if (!fs.existsSync(catalogPath)) return;

    const raw = JSON.parse(fs.readFileSync(catalogPath, "utf8")) as CatalogFileShape;
    for (const playlist of raw.playlists ?? []) {
      if (playlist.songs.length > 0) {
        await this.savePlaylist(playlist);
      }
    }
  }

  private mapSongRow(row: Record<string, unknown>): SongMetadata {
    let aiVerification: SongMetadata["aiVerification"] = null;
    if (typeof row.ai_verification_json === "string" && row.ai_verification_json) {
      try {
        aiVerification = JSON.parse(row.ai_verification_json);
      } catch {
        aiVerification = null;
      }
    }

    return {
      id: String(row.id),
      title: String(row.title),
      artist: String(row.artist),
      originalYear: Number(row.original_year),
      album: String(row.album ?? ""),
      coverUrl: String(row.cover_url),
      youtubeVideoId: row.youtube_video_id ? String(row.youtube_video_id) : null,
      playbackUrl: String(row.playback_url),
      previewAudioUrl: row.preview_audio_url ? String(row.preview_audio_url) : null,
      genre: String(row.genre ?? "Pop"),
      decade: Number(row.decade),
      yearSource: String(row.year_source),
      yearConfidence: String(row.year_confidence) as SongMetadata["yearConfidence"],
      releaseType: String(row.release_type ?? "single") as SongMetadata["releaseType"],
      musicbrainzId: row.musicbrainz_id ? String(row.musicbrainz_id) : null,
      itunesTrackId: row.itunes_track_id ? String(row.itunes_track_id) : null,
      wikidataId: row.wikidata_id ? String(row.wikidata_id) : null,
      rawChannelTitle: row.raw_channel_title ? String(row.raw_channel_title) : null,
      isEmbeddable: Number(row.is_embeddable) === 1,
      verificationStatus: row.verification_status
        ? (String(row.verification_status) as SongMetadata["verificationStatus"])
        : "pending",
      aiVerification,
    };
  }

  async saveSong(song: SongMetadata): Promise<void> {
    await this.init();
    const db = this.getDb();
    const now = new Date().toISOString();

    db.prepare(
      `INSERT INTO songs (
        id, title, artist, original_year, album, cover_url, youtube_video_id,
        playback_url, preview_audio_url, genre, decade, year_source, year_confidence,
        release_type, musicbrainz_id, itunes_track_id, wikidata_id, raw_channel_title,
        is_embeddable, verification_status, ai_verification_json, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        title = excluded.title,
        artist = excluded.artist,
        original_year = excluded.original_year,
        album = excluded.album,
        cover_url = excluded.cover_url,
        youtube_video_id = excluded.youtube_video_id,
        playback_url = excluded.playback_url,
        preview_audio_url = excluded.preview_audio_url,
        genre = excluded.genre,
        decade = excluded.decade,
        year_source = excluded.year_source,
        year_confidence = excluded.year_confidence,
        release_type = excluded.release_type,
        musicbrainz_id = COALESCE(excluded.musicbrainz_id, songs.musicbrainz_id),
        itunes_track_id = COALESCE(excluded.itunes_track_id, songs.itunes_track_id),
        wikidata_id = COALESCE(excluded.wikidata_id, songs.wikidata_id),
        raw_channel_title = COALESCE(excluded.raw_channel_title, songs.raw_channel_title),
        is_embeddable = excluded.is_embeddable,
        verification_status = excluded.verification_status,
        ai_verification_json = COALESCE(excluded.ai_verification_json, songs.ai_verification_json)`
    ).run(
      song.id,
      song.title,
      song.artist,
      song.originalYear,
      song.album,
      song.coverUrl,
      song.youtubeVideoId,
      song.playbackUrl,
      song.previewAudioUrl,
      song.genre,
      song.decade,
      song.yearSource,
      song.yearConfidence,
      song.releaseType,
      song.musicbrainzId ?? null,
      song.itunesTrackId ?? null,
      song.wikidataId ?? null,
      song.rawChannelTitle ?? null,
      song.isEmbeddable ? 1 : 0,
      song.verificationStatus ?? "pending",
      song.aiVerification ? JSON.stringify(song.aiVerification) : null,
      now
    );
  }

  async savePlaylist(playlist: PlaylistRecord): Promise<void> {
    const db = this.getDb();
    const now = new Date().toISOString();

    db.exec("BEGIN");
    try {
      db.prepare(
        `INSERT INTO playlists (
          id, title, description, source_type, source_url, external_playlist_id,
          cover_url, total_scanned, total_verified, total_rejected, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          title = excluded.title,
          description = excluded.description,
          source_type = excluded.source_type,
          source_url = excluded.source_url,
          cover_url = excluded.cover_url,
          total_scanned = excluded.total_scanned,
          total_verified = excluded.total_verified,
          total_rejected = excluded.total_rejected,
          updated_at = excluded.updated_at`
      ).run(
        playlist.id,
        playlist.title,
        playlist.description,
        playlist.sourceType,
        playlist.sourceUrl,
        playlist.externalPlaylistId,
        playlist.coverUrl,
        playlist.totalScanned,
        playlist.totalVerified,
        playlist.totalRejected,
        playlist.createdAt || now,
        now
      );

      const upsertSong = db.prepare(
        `INSERT INTO songs (
          id, title, artist, original_year, album, cover_url, youtube_video_id,
          playback_url, preview_audio_url, genre, decade, year_source, year_confidence,
          release_type, musicbrainz_id, itunes_track_id, wikidata_id, raw_channel_title,
          is_embeddable, verification_status, ai_verification_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          title = CASE WHEN songs.verification_status = 'ai_verified' AND excluded.verification_status = 'pending' THEN songs.title ELSE excluded.title END,
          artist = CASE WHEN songs.verification_status = 'ai_verified' AND excluded.verification_status = 'pending' THEN songs.artist ELSE excluded.artist END,
          original_year = CASE WHEN songs.verification_status = 'ai_verified' AND excluded.verification_status = 'pending' THEN songs.original_year ELSE excluded.original_year END,
          album = excluded.album,
          cover_url = excluded.cover_url,
          youtube_video_id = excluded.youtube_video_id,
          playback_url = excluded.playback_url,
          preview_audio_url = COALESCE(excluded.preview_audio_url, songs.preview_audio_url),
          genre = excluded.genre,
          decade = CASE WHEN songs.verification_status = 'ai_verified' AND excluded.verification_status = 'pending' THEN songs.decade ELSE excluded.decade END,
          year_source = CASE WHEN songs.verification_status = 'ai_verified' AND excluded.verification_status = 'pending' THEN songs.year_source ELSE excluded.year_source END,
          year_confidence = CASE WHEN songs.verification_status = 'ai_verified' AND excluded.verification_status = 'pending' THEN songs.year_confidence ELSE excluded.year_confidence END,
          release_type = excluded.release_type,
          wikidata_id = COALESCE(excluded.wikidata_id, songs.wikidata_id),
          raw_channel_title = COALESCE(excluded.raw_channel_title, songs.raw_channel_title),
          is_embeddable = excluded.is_embeddable,
          verification_status = CASE WHEN songs.verification_status IN ('ai_verified', 'rejected') AND excluded.verification_status = 'pending' THEN songs.verification_status ELSE excluded.verification_status END,
          ai_verification_json = COALESCE(excluded.ai_verification_json, songs.ai_verification_json)`
      );

      db.prepare(`DELETE FROM playlist_songs WHERE playlist_id = ?`).run(playlist.id);

      const linkSong = db.prepare(
        `INSERT OR REPLACE INTO playlist_songs (playlist_id, song_id, position) VALUES (?, ?, ?)`
      );

      playlist.songs.forEach((song, idx) => {
        upsertSong.run(
          song.id,
          song.title,
          song.artist,
          song.originalYear,
          song.album,
          song.coverUrl,
          song.youtubeVideoId,
          song.playbackUrl,
          song.previewAudioUrl,
          song.genre,
          song.decade,
          song.yearSource,
          song.yearConfidence,
          song.releaseType,
          song.musicbrainzId ?? null,
          song.itunesTrackId ?? null,
          song.wikidataId ?? null,
          song.rawChannelTitle ?? null,
          song.isEmbeddable ? 1 : 0,
          song.verificationStatus ?? "pending",
          song.aiVerification ? JSON.stringify(song.aiVerification) : null,
          now
        );
        linkSong.run(playlist.id, song.id, idx);
      });

      db.exec("COMMIT");
    } catch (err) {
      db.exec("ROLLBACK");
      throw err;
    }
  }

  async listPlaylists(): Promise<PlaylistRecord[]> {
    await this.init();
    const db = this.getDb();
    const rows = db
      .prepare(`SELECT * FROM playlists ORDER BY CASE WHEN source_type = 'curated_verified' THEN 0 ELSE 1 END, updated_at DESC`)
      .all() as Array<Record<string, unknown>>;

    const result: PlaylistRecord[] = [];
    for (const row of rows) {
      const songs = db
        .prepare(
          `SELECT s.* FROM songs s
           JOIN playlist_songs ps ON ps.song_id = s.id
           WHERE ps.playlist_id = ?
           ORDER BY ps.position ASC`
        )
        .all(String(row.id)) as Array<Record<string, unknown>>;

      result.push({
        id: String(row.id),
        title: String(row.title),
        description: String(row.description ?? ""),
        sourceType: String(row.source_type) as PlaylistRecord["sourceType"],
        sourceUrl: row.source_url ? String(row.source_url) : null,
        externalPlaylistId: row.external_playlist_id ? String(row.external_playlist_id) : null,
        coverUrl: row.cover_url ? String(row.cover_url) : null,
        totalScanned: Number(row.total_scanned),
        totalVerified: Number(row.total_verified),
        totalRejected: Number(row.total_rejected),
        songs: songs.map((s) => this.mapSongRow(s)),
        createdAt: String(row.created_at),
      });
    }

    return result;
  }

  async getPlaylistById(id: string): Promise<PlaylistRecord | null> {
    await this.init();
    const db = this.getDb();
    const row = db.prepare(`SELECT * FROM playlists WHERE id = ?`).get(id) as
      | Record<string, unknown>
      | undefined;
    if (!row) return null;

    const songs = db
      .prepare(
        `SELECT s.* FROM songs s
         JOIN playlist_songs ps ON ps.song_id = s.id
         WHERE ps.playlist_id = ?
         ORDER BY ps.position ASC`
      )
      .all(id) as Array<Record<string, unknown>>;

    return {
      id: String(row.id),
      title: String(row.title),
      description: String(row.description ?? ""),
      sourceType: String(row.source_type) as PlaylistRecord["sourceType"],
      sourceUrl: row.source_url ? String(row.source_url) : null,
      externalPlaylistId: row.external_playlist_id ? String(row.external_playlist_id) : null,
      coverUrl: row.cover_url ? String(row.cover_url) : null,
      totalScanned: Number(row.total_scanned),
      totalVerified: Number(row.total_verified),
      totalRejected: Number(row.total_rejected),
      songs: songs.map((s) => this.mapSongRow(s)),
      createdAt: String(row.created_at),
    };
  }

  async saveMatch(match: MatchState): Promise<void> {
    await this.init();
    const db = this.getDb();

    db.exec("BEGIN");
    try {
      db.prepare(
        `INSERT OR IGNORE INTO rooms (id, room_code, mode, status, created_at)
         VALUES (?, ?, ?, ?, ?)`
      ).run(
        `room_${match.roomCode}`,
        match.roomCode,
        match.multiplayerMode,
        match.status === "finished" ? "finished" : "active",
        match.createdAt
      );

      db.prepare(
        `INSERT INTO matches (
          id, room_code, playlist_id, playlist_title, status, config_json, state_json,
          owner_player_index, active_player_index, round_number, songs_heard_count,
          winner_player_id, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          status = excluded.status,
          config_json = excluded.config_json,
          state_json = excluded.state_json,
          owner_player_index = excluded.owner_player_index,
          active_player_index = excluded.active_player_index,
          round_number = excluded.round_number,
          songs_heard_count = excluded.songs_heard_count,
          winner_player_id = excluded.winner_player_id,
          updated_at = excluded.updated_at`
      ).run(
        match.id,
        match.roomCode,
        match.config.playlistId,
        match.config.playlistTitle,
        match.status,
        JSON.stringify(match.config),
        JSON.stringify(match),
        match.ownerPlayerIndex,
        match.activePlayerIndex,
        match.roundNumber,
        match.songsHeardCount,
        match.winnerPlayerId,
        match.createdAt,
        match.updatedAt
      );

      db.prepare(`DELETE FROM timeline_entries WHERE match_id = ?`).run(match.id);
      db.prepare(`DELETE FROM match_players WHERE match_id = ?`).run(match.id);

      const insertPlayer = db.prepare(
        `INSERT INTO match_players (
          id, match_id, name, seat_order, accent_color, initial_year,
          score, correct_count, wrong_count, steals_won, best_streak,
          current_streak, narrowest_interval_won
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );

      const insertEntry = db.prepare(
        `INSERT INTO timeline_entries (
          id, match_id, player_id, song_id, year, is_initial_anchor, placed_order, placed_via_steal
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      );

      for (const player of match.players) {
        insertPlayer.run(
          player.id,
          match.id,
          player.name,
          player.seatOrder,
          player.accentColor,
          player.initialYear,
          player.score,
          player.correctCount,
          player.wrongCount,
          player.stealsWon,
          player.bestStreak,
          player.currentStreak,
          player.narrowestIntervalWon
        );

        for (const entry of player.timeline) {
          insertEntry.run(
            entry.id,
            match.id,
            player.id,
            entry.song?.id ?? null,
            entry.year,
            entry.isInitialAnchor ? 1 : 0,
            entry.placedOrder,
            entry.placedViaSteal ? 1 : 0
          );
        }
      }

      db.exec("COMMIT");
    } catch (err) {
      db.exec("ROLLBACK");
      throw err;
    }
  }

  async getMatchById(id: string): Promise<MatchState | null> {
    await this.init();
    const db = this.getDb();
    const row = db.prepare(`SELECT state_json FROM matches WHERE id = ?`).get(id) as
      | { state_json: string }
      | undefined;
    if (!row) return null;
    return JSON.parse(row.state_json) as MatchState;
  }

  async listRecentMatches(limit = 12): Promise<MatchSummaryRow[]> {
    await this.init();
    const db = this.getDb();
    const rows = db
      .prepare(`SELECT state_json FROM matches ORDER BY updated_at DESC LIMIT ?`)
      .all(limit) as Array<{ state_json: string }>;

    return rows.map((row) => {
      const m = JSON.parse(row.state_json) as MatchState;
      return {
        id: m.id,
        roomCode: m.roomCode,
        playlistTitle: m.config.playlistTitle,
        status: m.status,
        roundNumber: m.roundNumber,
        songsHeardCount: m.songsHeardCount,
        targetSongs: m.config.targetSongs,
        players: m.players.map((p) => ({
          id: p.id,
          name: p.name,
          score: p.score,
          accentColor: p.accentColor,
          initialYear: p.initialYear,
        })),
        winnerPlayerId: m.winnerPlayerId,
        updatedAt: m.updatedAt,
      };
    });
  }

  async deleteMatch(id: string): Promise<void> {
    await this.init();
    const db = this.getDb();
    db.prepare(`DELETE FROM matches WHERE id = ?`).run(id);
  }

  async getSongById(id: string): Promise<SongMetadata | null> {
    await this.init();
    const db = this.getDb();
    const row = db.prepare(`SELECT * FROM songs WHERE id = ?`).get(id) as
      | Record<string, unknown>
      | undefined;
    return row ? this.mapSongRow(row) : null;
  }

  async saveOnlineRoom(room: OnlineRoomState): Promise<void> {
    await this.init();
    const db = this.getDb();
    db.prepare(
      `INSERT INTO online_rooms (room_code, status, match_id, state_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(room_code) DO UPDATE SET
         status = excluded.status,
         match_id = excluded.match_id,
         state_json = excluded.state_json,
         updated_at = excluded.updated_at`
    ).run(
      room.roomCode.toUpperCase(),
      room.status,
      room.matchId,
      JSON.stringify(room),
      room.createdAt,
      room.updatedAt
    );
  }

  async getOnlineRoomByCode(roomCode: string): Promise<OnlineRoomState | null> {
    await this.init();
    const db = this.getDb();
    const row = db
      .prepare(`SELECT state_json FROM online_rooms WHERE room_code = ?`)
      .get(roomCode.trim().toUpperCase()) as { state_json: string } | undefined;
    return row ? (JSON.parse(row.state_json) as OnlineRoomState) : null;
  }

  async listActiveOnlineRooms(limit = 10): Promise<OnlineRoomState[]> {
    await this.init();
    const db = this.getDb();
    const rows = db
      .prepare(`SELECT state_json FROM online_rooms ORDER BY updated_at DESC LIMIT ?`)
      .all(limit) as Array<{ state_json: string }>;
    return rows.map((row) => JSON.parse(row.state_json) as OnlineRoomState);
  }
}
