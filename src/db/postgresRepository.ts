import fs from "node:fs";
import path from "node:path";
import { Pool } from "pg";
import type {
  MatchState,
  OnlineRoomState,
  PlaylistRecord,
  SongMetadata,
} from "@/domain/types";
import type { IGameRepository, MatchSummaryRow } from "./types";

/**
 * Production PostgreSQL / Supabase Repository.
 * Activated automatically whenever DATABASE_URL is configured.
 * Uses the exact schema defined in supabase/migrations/001_initial_schema.sql.
 */
export class PostgresRepository implements IGameRepository {
  readonly backendName = "postgresql" as const;
  private pool: Pool;
  private initialized = false;

  constructor(connectionString: string) {
    this.pool = new Pool({
      connectionString,
      ssl: connectionString.includes("supabase")
        ? { rejectUnauthorized: false }
        : undefined,
    });
  }

  async init(): Promise<void> {
    if (this.initialized) return;
    const migrationPath = path.join(
      process.cwd(),
      "supabase",
      "migrations",
      "001_initial_schema.sql"
    );
    if (fs.existsSync(migrationPath)) {
      const sql = fs.readFileSync(migrationPath, "utf8");
      await this.pool.query(sql);
    }

    const catalogPath = path.join(process.cwd(), "src", "data", "verifiedCatalog.json");
    if (fs.existsSync(catalogPath)) {
      const raw = JSON.parse(fs.readFileSync(catalogPath, "utf8")) as {
        playlists?: PlaylistRecord[];
      };
      for (const playlist of raw.playlists ?? []) {
        if (playlist.songs.length > 0) {
          await this.savePlaylist(playlist);
        }
      }
    }
    this.initialized = true;
  }

  private mapSongRow(row: Record<string, unknown>): SongMetadata {
    let aiVerification: SongMetadata["aiVerification"] = null;
    if (row.ai_verification_json) {
      aiVerification =
        typeof row.ai_verification_json === "string"
          ? JSON.parse(row.ai_verification_json)
          : (row.ai_verification_json as SongMetadata["aiVerification"]);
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
      isEmbeddable: Boolean(row.is_embeddable),
      verificationStatus: row.verification_status
        ? (String(row.verification_status) as SongMetadata["verificationStatus"])
        : "pending",
      aiVerification,
    };
  }

  async saveSong(song: SongMetadata): Promise<void> {
    await this.init();
    await this.pool.query(
      `INSERT INTO songs (
        id, title, artist, original_year, album, cover_url, youtube_video_id,
        playback_url, preview_audio_url, genre, decade, year_source, year_confidence,
        release_type, musicbrainz_id, itunes_track_id, wikidata_id, raw_channel_title,
        is_embeddable, verification_status, ai_verification_json
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21)
      ON CONFLICT(id) DO UPDATE SET
        title = EXCLUDED.title,
        artist = EXCLUDED.artist,
        original_year = EXCLUDED.original_year,
        album = EXCLUDED.album,
        cover_url = EXCLUDED.cover_url,
        preview_audio_url = EXCLUDED.preview_audio_url,
        decade = EXCLUDED.decade,
        year_source = EXCLUDED.year_source,
        year_confidence = EXCLUDED.year_confidence,
        wikidata_id = COALESCE(EXCLUDED.wikidata_id, songs.wikidata_id),
        raw_channel_title = COALESCE(EXCLUDED.raw_channel_title, songs.raw_channel_title),
        is_embeddable = EXCLUDED.is_embeddable,
        verification_status = EXCLUDED.verification_status,
        ai_verification_json = COALESCE(EXCLUDED.ai_verification_json, songs.ai_verification_json)`,
      [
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
        song.isEmbeddable,
        song.verificationStatus ?? "pending",
        song.aiVerification ? JSON.stringify(song.aiVerification) : null,
      ]
    );
  }

  async savePlaylist(playlist: PlaylistRecord): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(
        `INSERT INTO playlists (
          id, title, description, source_type, source_url, external_playlist_id,
          cover_url, total_scanned, total_verified, total_rejected
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
        ON CONFLICT(id) DO UPDATE SET
          title = EXCLUDED.title,
          description = EXCLUDED.description,
          cover_url = EXCLUDED.cover_url,
          total_scanned = EXCLUDED.total_scanned,
          total_verified = EXCLUDED.total_verified,
          total_rejected = EXCLUDED.total_rejected,
          updated_at = NOW()`,
        [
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
        ]
      );

      await client.query(`DELETE FROM playlist_songs WHERE playlist_id = $1`, [playlist.id]);

      for (let i = 0; i < playlist.songs.length; i++) {
        const song = playlist.songs[i];
        await client.query(
          `INSERT INTO songs (
            id, title, artist, original_year, album, cover_url, youtube_video_id,
            playback_url, preview_audio_url, genre, decade, year_source, year_confidence,
            release_type, musicbrainz_id, itunes_track_id, wikidata_id, raw_channel_title,
            is_embeddable, verification_status, ai_verification_json
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21)
          ON CONFLICT(id) DO UPDATE SET
            title = EXCLUDED.title,
            artist = EXCLUDED.artist,
            original_year = EXCLUDED.original_year,
            album = EXCLUDED.album,
            cover_url = EXCLUDED.cover_url,
            preview_audio_url = EXCLUDED.preview_audio_url,
            year_source = EXCLUDED.year_source,
            year_confidence = EXCLUDED.year_confidence,
            wikidata_id = COALESCE(EXCLUDED.wikidata_id, songs.wikidata_id),
            raw_channel_title = COALESCE(EXCLUDED.raw_channel_title, songs.raw_channel_title),
            verification_status = CASE WHEN songs.verification_status IN ('ai_verified', 'rejected') AND EXCLUDED.verification_status = 'pending' THEN songs.verification_status ELSE EXCLUDED.verification_status END,
            ai_verification_json = COALESCE(EXCLUDED.ai_verification_json, songs.ai_verification_json)`,
          [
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
            song.isEmbeddable,
            song.verificationStatus ?? "pending",
            song.aiVerification ? JSON.stringify(song.aiVerification) : null,
          ]
        );
        await client.query(
          `INSERT INTO playlist_songs (playlist_id, song_id, position)
           VALUES ($1, $2, $3) ON CONFLICT (playlist_id, song_id) DO UPDATE SET position = $3`,
          [playlist.id, song.id, i]
        );
      }

      await client.query("COMMIT");
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  }

  async listPlaylists(): Promise<PlaylistRecord[]> {
    await this.init();
    const res = await this.pool.query(
      `SELECT * FROM playlists ORDER BY CASE WHEN source_type = 'curated_verified' THEN 0 ELSE 1 END, updated_at DESC`
    );

    const playlists: PlaylistRecord[] = [];
    for (const row of res.rows) {
      const songsRes = await this.pool.query(
        `SELECT s.* FROM songs s
         JOIN playlist_songs ps ON ps.song_id = s.id
         WHERE ps.playlist_id = $1
         ORDER BY ps.position ASC`,
        [row.id]
      );
      playlists.push({
        id: row.id,
        title: row.title,
        description: row.description ?? "",
        sourceType: row.source_type,
        sourceUrl: row.source_url,
        externalPlaylistId: row.external_playlist_id,
        coverUrl: row.cover_url,
        totalScanned: Number(row.total_scanned),
        totalVerified: Number(row.total_verified),
        totalRejected: Number(row.total_rejected),
        songs: songsRes.rows.map((r) => this.mapSongRow(r)),
        createdAt: new Date(row.created_at).toISOString(),
      });
    }
    return playlists;
  }

  async getPlaylistById(id: string): Promise<PlaylistRecord | null> {
    await this.init();
    const res = await this.pool.query(`SELECT * FROM playlists WHERE id = $1`, [id]);
    const row = res.rows[0];
    if (!row) return null;

    const songsRes = await this.pool.query(
      `SELECT s.* FROM songs s
       JOIN playlist_songs ps ON ps.song_id = s.id
       WHERE ps.playlist_id = $1
       ORDER BY ps.position ASC`,
      [id]
    );

    return {
      id: row.id,
      title: row.title,
      description: row.description ?? "",
      sourceType: row.source_type,
      sourceUrl: row.source_url,
      externalPlaylistId: row.external_playlist_id,
      coverUrl: row.cover_url,
      totalScanned: Number(row.total_scanned),
      totalVerified: Number(row.total_verified),
      totalRejected: Number(row.total_rejected),
      songs: songsRes.rows.map((r) => this.mapSongRow(r)),
      createdAt: new Date(row.created_at).toISOString(),
    };
  }

  async saveMatch(match: MatchState): Promise<void> {
    await this.init();
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const roomId = `room_${match.roomCode}`;
      await client.query(
        `INSERT INTO rooms (id, room_code, mode, status)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (room_code) DO UPDATE SET status = EXCLUDED.status`,
        [roomId, match.roomCode, match.multiplayerMode, match.status === "finished" ? "finished" : "active"]
      );

      await client.query(
        `INSERT INTO matches (
          id, room_id, playlist_id, status, config_json, state_json,
          owner_player_index, active_player_index, round_number, songs_heard_count,
          winner_player_id, updated_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,NOW())
        ON CONFLICT(id) DO UPDATE SET
          status = EXCLUDED.status,
          config_json = EXCLUDED.config_json,
          state_json = EXCLUDED.state_json,
          owner_player_index = EXCLUDED.owner_player_index,
          active_player_index = EXCLUDED.active_player_index,
          round_number = EXCLUDED.round_number,
          songs_heard_count = EXCLUDED.songs_heard_count,
          winner_player_id = EXCLUDED.winner_player_id,
          updated_at = NOW()`,
        [
          match.id,
          roomId,
          match.config.playlistId,
          match.status,
          JSON.stringify(match.config),
          JSON.stringify(match),
          match.ownerPlayerIndex,
          match.activePlayerIndex,
          match.roundNumber,
          match.songsHeardCount,
          match.winnerPlayerId,
        ]
      );
      await client.query("COMMIT");
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  }

  async getMatchById(id: string): Promise<MatchState | null> {
    await this.init();
    const res = await this.pool.query(`SELECT state_json FROM matches WHERE id = $1`, [id]);
    const row = res.rows[0];
    if (!row) return null;
    return typeof row.state_json === "string"
      ? (JSON.parse(row.state_json) as MatchState)
      : (row.state_json as MatchState);
  }

  async listRecentMatches(limit = 12): Promise<MatchSummaryRow[]> {
    await this.init();
    const res = await this.pool.query(
      `SELECT state_json FROM matches ORDER BY updated_at DESC LIMIT $1`,
      [limit]
    );
    return res.rows.map((row) => {
      const m: MatchState =
        typeof row.state_json === "string" ? JSON.parse(row.state_json) : row.state_json;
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
    await this.pool.query(`DELETE FROM matches WHERE id = $1`, [id]);
  }

  async getSongById(id: string): Promise<SongMetadata | null> {
    await this.init();
    const res = await this.pool.query(`SELECT * FROM songs WHERE id = $1`, [id]);
    return res.rows[0] ? this.mapSongRow(res.rows[0]) : null;
  }

  async saveOnlineRoom(room: OnlineRoomState): Promise<void> {
    await this.init();
    await this.pool.query(
      `INSERT INTO online_rooms (room_code, status, match_id, state_json, created_at, updated_at)
       VALUES ($1, $2, $3, $4::jsonb, $5, $6)
       ON CONFLICT (room_code) DO UPDATE SET
         status = EXCLUDED.status,
         match_id = EXCLUDED.match_id,
         state_json = EXCLUDED.state_json,
         updated_at = EXCLUDED.updated_at`,
      [
        room.roomCode.toUpperCase(),
        room.status,
        room.matchId,
        JSON.stringify(room),
        room.createdAt,
        room.updatedAt,
      ]
    );
  }

  async getOnlineRoomByCode(roomCode: string): Promise<OnlineRoomState | null> {
    await this.init();
    const res = await this.pool.query(
      `SELECT state_json FROM online_rooms WHERE room_code = $1`,
      [roomCode.trim().toUpperCase()]
    );
    const row = res.rows[0];
    if (!row) return null;
    return typeof row.state_json === "string"
      ? (JSON.parse(row.state_json) as OnlineRoomState)
      : (row.state_json as OnlineRoomState);
  }

  async listActiveOnlineRooms(limit = 10): Promise<OnlineRoomState[]> {
    await this.init();
    const res = await this.pool.query(
      `SELECT state_json FROM online_rooms ORDER BY updated_at DESC LIMIT $1`,
      [limit]
    );
    return res.rows.map((row) =>
      typeof row.state_json === "string"
        ? (JSON.parse(row.state_json) as OnlineRoomState)
        : (row.state_json as OnlineRoomState)
    );
  }
}
