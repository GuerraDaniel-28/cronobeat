"use client";

import type { PlaybackPreference } from "@/domain/types";

const SETTINGS_KEY = "cronobeat_user_settings_v1";
const LAST_MATCH_KEY = "cronobeat_last_match_id_v1";

export interface UserAppSettings {
  youtubeApiKey: string;
  defaultPlaybackPreference: PlaybackPreference;
  defaultClipDuration: number;
  volume: number;
}

export const DEFAULT_USER_SETTINGS: UserAppSettings = {
  youtubeApiKey: "",
  defaultPlaybackPreference: "spoiler_free_audio",
  defaultClipDuration: 30,
  volume: 80,
};

export function loadUserSettings(): UserAppSettings {
  if (typeof window === "undefined") return DEFAULT_USER_SETTINGS;
  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_USER_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<UserAppSettings>;
    return {
      ...DEFAULT_USER_SETTINGS,
      ...parsed,
    };
  } catch {
    return DEFAULT_USER_SETTINGS;
  }
}

export function saveUserSettings(next: UserAppSettings): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
}

export function saveLastActiveMatchId(matchId: string): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(LAST_MATCH_KEY, matchId);
}

export function getLastActiveMatchId(): string | null {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem(LAST_MATCH_KEY);
}

const DEVICE_SESSION_KEY = "cronobeat_device_session_id_v1";

export function getOrCreateDeviceSessionId(): string {
  if (typeof window === "undefined") return "ssr_device";
  const existing = window.localStorage.getItem(DEVICE_SESSION_KEY);
  if (existing && existing.length >= 6) return existing;
  const generated =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? `dev_${crypto.randomUUID()}`
      : `dev_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  window.localStorage.setItem(DEVICE_SESSION_KEY, generated);
  return generated;
}

const MATCH_SNAPSHOT_KEY = "cronobeat_match_snapshot_v1";

export function saveMatchSnapshot(matchId: string, snapshot: string): void {
  if (typeof window === "undefined" || !matchId || !snapshot) return;
  try {
    window.localStorage.setItem(
      MATCH_SNAPSHOT_KEY,
      JSON.stringify({ matchId, snapshot })
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function getMatchSnapshot(matchId: string): string | null {
  if (typeof window === "undefined" || !matchId) return null;
  try {
    const raw = window.localStorage.getItem(MATCH_SNAPSHOT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { matchId?: string; snapshot?: string };
    return parsed.matchId === matchId && typeof parsed.snapshot === "string"
      ? parsed.snapshot
      : null;
  } catch {
    return null;
  }
}
