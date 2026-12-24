import { NextResponse } from "next/server";
import { z } from "zod";
import { getRepository } from "@/db";
import { toClientMatchView } from "@/domain/clientView";
import { createMatch, getPresetConfigForMode } from "@/domain/gameEngine";
import type { MatchConfig } from "@/domain/types";
import { isGeminiConfigured } from "@/services/music/aiYearVerifier";
import { ensureVerifiedPlayableCurrentSong } from "@/services/music/progressiveMatchGatekeeper";
import { sealMatchSnapshot } from "@/lib/matchSnapshot";

const createMatchSchema = z.object({
  playlistId: z.string().min(1),
  players: z
    .array(
      z.object({
        name: z.string().min(1).max(32),
        accentColor: z.string().optional(),
      })
    )
    .min(2, "Se necesitan al menos 2 jugadores.")
    .max(12, "Máximo 12 jugadores por partida."),
  targetSongs: z.number().int().min(3).max(30).default(10),
  clipDurationSeconds: z.number().int().min(0).max(120).default(30),
  gameMode: z.enum(["cascade_steal", "standard", "expert"]).default("cascade_steal"),
  cascadeSteal: z.boolean().optional(),
  allowReplay: z.boolean().optional(),
  maxReplaysPerTurn: z.number().int().min(0).max(10).optional(),
  missPenalty: z.enum(["none", "minus_point"]).optional(),
  playbackPreference: z
    .enum(["spoiler_free_audio", "youtube_iframe"])
    .default("spoiler_free_audio"),
});

export async function GET() {
  try {
    const repo = await getRepository();
    const matches = await repo.listRecentMatches(12);
    return NextResponse.json({
      backend: repo.backendName,
      hasServerYouTubeApiKey: Boolean(process.env.YOUTUBE_API_KEY?.trim()),
      hasServerGeminiApiKey: isGeminiConfigured(),
      matches,
    });
  } catch (err) {
    console.error("GET /api/matches error:", err);
    return NextResponse.json(
      { error: "No se pudieron obtener las partidas guardadas." },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = createMatchSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Configuración de partida inválida." },
        { status: 400 }
      );
    }

    const repo = await getRepository();
    const playlist = await repo.getPlaylistById(parsed.data.playlistId);
    if (!playlist || playlist.songs.length === 0) {
      return NextResponse.json(
        { error: "La playlist seleccionada no existe o no tiene canciones disponibles." },
        { status: 404 }
      );
    }

    const preset = getPresetConfigForMode(parsed.data.gameMode);
    const config: MatchConfig = {
      ...preset,
      targetSongs: parsed.data.targetSongs,
      clipDurationSeconds: parsed.data.clipDurationSeconds,
      cascadeSteal: parsed.data.cascadeSteal ?? preset.cascadeSteal,
      allowReplay: parsed.data.allowReplay ?? preset.allowReplay,
      maxReplaysPerTurn: parsed.data.maxReplaysPerTurn ?? preset.maxReplaysPerTurn,
      missPenalty: parsed.data.missPenalty ?? preset.missPenalty,
      playbackPreference: parsed.data.playbackPreference,
      playlistId: playlist.id,
      playlistTitle: playlist.title,
    };

    const initialMatch = createMatch({
      players: parsed.data.players,
      config,
      songs: playlist.songs,
    });

    // AI Gatekeeper verifies Round 1 candidate song (and skips any unverified/unplayable tracks) before playing!
    const verifiedMatch = await ensureVerifiedPlayableCurrentSong(initialMatch, { repo });

    await repo.saveMatch(verifiedMatch);

    return NextResponse.json(
      {
        match: toClientMatchView(verifiedMatch),
        matchSnapshot: sealMatchSnapshot(verifiedMatch),
      },
      { status: 201 }
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : "Error creando la partida.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
