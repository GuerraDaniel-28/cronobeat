-- ============================================================================
-- CRONOBEAT — Hitster Musical Timeline Database Schema (PostgreSQL / Supabase)
-- Phase 1: Relational architecture supporting local pass-and-play & future
--          real-time online multiplayer rooms.
-- ============================================================================

-- 1. Playlists imported from YouTube Music / YouTube or verified curated sets
CREATE TABLE IF NOT EXISTS playlists (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT DEFAULT '',
  source_type TEXT NOT NULL CHECK (source_type IN ('youtube_api', 'youtube_rss', 'curated_verified')),
  source_url TEXT,
  external_playlist_id TEXT,
  cover_url TEXT,
  total_scanned INTEGER NOT NULL DEFAULT 0,
  total_verified INTEGER NOT NULL DEFAULT 0,
  total_rejected INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Verified musical tracks with original release year attribution
CREATE TABLE IF NOT EXISTS songs (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  artist TEXT NOT NULL,
  original_year INTEGER NOT NULL CHECK (original_year BETWEEN 1900 AND 2030),
  album TEXT NOT NULL DEFAULT '',
  cover_url TEXT NOT NULL,
  youtube_video_id TEXT,
  playback_url TEXT NOT NULL,
  preview_audio_url TEXT,
  genre TEXT NOT NULL DEFAULT 'Pop',
  decade INTEGER NOT NULL,
  year_source TEXT NOT NULL,
  year_confidence TEXT NOT NULL CHECK (year_confidence IN ('ai_verified_high', 'verified_multi_source', 'verified_single_source', 'unverified_candidate')),
  release_type TEXT NOT NULL DEFAULT 'single' CHECK (release_type IN ('single', 'album', 'ep')),
  musicbrainz_id TEXT,
  itunes_track_id TEXT,
  wikidata_id TEXT,
  raw_channel_title TEXT,
  is_embeddable BOOLEAN NOT NULL DEFAULT TRUE,
  verification_status TEXT NOT NULL DEFAULT 'pending' CHECK (verification_status IN ('pending', 'ai_verified', 'rejected')),
  ai_verification_json JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_songs_original_year ON songs (original_year);
CREATE INDEX IF NOT EXISTS idx_songs_decade ON songs (decade);
CREATE INDEX IF NOT EXISTS idx_songs_youtube_video_id ON songs (youtube_video_id);

-- 3. Many-to-many playlist track membership
CREATE TABLE IF NOT EXISTS playlist_songs (
  playlist_id TEXT NOT NULL REFERENCES playlists(id) ON DELETE CASCADE,
  song_id TEXT NOT NULL REFERENCES songs(id) ON DELETE CASCADE,
  position INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (playlist_id, song_id)
);

-- 4. Multiplayer rooms (local now, Supabase Realtime / WebSocket ready)
CREATE TABLE IF NOT EXISTS rooms (
  id TEXT PRIMARY KEY,
  room_code TEXT UNIQUE NOT NULL,
  mode TEXT NOT NULL DEFAULT 'local_pass_and_play' CHECK (mode IN ('local_pass_and_play', 'online_realtime')),
  host_session_id TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('lobby', 'active', 'finished')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_rooms_code ON rooms (room_code);

-- 5. Match records & canonical persisted state
CREATE TABLE IF NOT EXISTS matches (
  id TEXT PRIMARY KEY,
  room_id TEXT REFERENCES rooms(id) ON DELETE SET NULL,
  playlist_id TEXT REFERENCES playlists(id) ON DELETE SET NULL,
  status TEXT NOT NULL CHECK (status IN ('setup', 'playing', 'awaiting_steal', 'revealing', 'finished')),
  config_json JSONB NOT NULL,
  state_json JSONB NOT NULL,
  owner_player_index INTEGER NOT NULL DEFAULT 0,
  active_player_index INTEGER NOT NULL DEFAULT 0,
  round_number INTEGER NOT NULL DEFAULT 1,
  songs_heard_count INTEGER NOT NULL DEFAULT 0,
  winner_player_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_matches_status_updated ON matches (status, updated_at DESC);

-- 6. Players participating in a match (each receives ONE random initial anchor year)
CREATE TABLE IF NOT EXISTS match_players (
  id TEXT PRIMARY KEY,
  match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  seat_order INTEGER NOT NULL,
  accent_color TEXT NOT NULL,
  initial_year INTEGER NOT NULL CHECK (initial_year BETWEEN 1960 AND 2025),
  score INTEGER NOT NULL DEFAULT 0,
  correct_count INTEGER NOT NULL DEFAULT 0,
  wrong_count INTEGER NOT NULL DEFAULT 0,
  steals_won INTEGER NOT NULL DEFAULT 0,
  best_streak INTEGER NOT NULL DEFAULT 0,
  current_streak INTEGER NOT NULL DEFAULT 0,
  narrowest_interval_won INTEGER,
  device_session_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_match_players_match ON match_players (match_id, seat_order);

-- 7. Chronological timeline entries per player (anchor + earned songs)
CREATE TABLE IF NOT EXISTS timeline_entries (
  id TEXT PRIMARY KEY,
  match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  player_id TEXT NOT NULL REFERENCES match_players(id) ON DELETE CASCADE,
  song_id TEXT REFERENCES songs(id) ON DELETE SET NULL,
  year INTEGER NOT NULL,
  is_initial_anchor BOOLEAN NOT NULL DEFAULT FALSE,
  placed_order INTEGER NOT NULL DEFAULT 0,
  placed_via_steal BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_timeline_entries_player_year ON timeline_entries (player_id, year ASC, placed_order ASC);

-- 8. Turn-by-turn audit history
CREATE TABLE IF NOT EXISTS match_turns (
  id TEXT PRIMARY KEY,
  match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  round_number INTEGER NOT NULL,
  song_id TEXT NOT NULL REFERENCES songs(id) ON DELETE CASCADE,
  player_id TEXT NOT NULL REFERENCES match_players(id) ON DELETE CASCADE,
  is_steal_attempt BOOLEAN NOT NULL DEFAULT FALSE,
  selected_interval_index INTEGER NOT NULL,
  selected_interval_label TEXT NOT NULL,
  correct_interval_label TEXT NOT NULL,
  is_correct BOOLEAN NOT NULL,
  points_delta INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_match_turns_match_round ON match_turns (match_id, round_number ASC);

-- 9. Online multiplayer rooms (multi-device lobby & live match sync)
CREATE TABLE IF NOT EXISTS online_rooms (
  room_code TEXT PRIMARY KEY,
  status TEXT NOT NULL DEFAULT 'lobby',
  match_id TEXT,
  state_json JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_online_rooms_updated ON online_rooms (updated_at DESC);
