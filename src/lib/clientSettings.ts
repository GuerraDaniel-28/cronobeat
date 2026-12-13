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
