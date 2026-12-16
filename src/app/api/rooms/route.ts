import { NextResponse } from "next/server";
import { z } from "zod";
import { getRepository } from "@/db";
import {
  PLAYER_ACCENT_PALETTE,
  generateRoomCode,
  getPresetConfigForMode,
} from "@/domain/gameEngine";
import type { OnlineRoomState } from "@/domain/types";

const createRoomSchema = z.object({
  hostName: z.string().trim().min(1, "Introduce tu nombre.").max(28),
  hostAccentColor: z.string().optional(),
  deviceSessionId: z.string().trim().min(4).max(100),
  playlistId: z.string().trim().min(1),
  targetSongs: z.number().int().min(3).max(30).default(10),
  clipDurationSeconds: z.number().int().min(0).max(120).default(30),
  gameMode: z.enum(["cascade_steal", "standard", "expert"]).default("cascade_steal"),
  cascadeSteal: z.boolean().optional(),
  allowReplay: z.boolean().optional(),
  missPenalty: z.enum(["none", "minus_point"]).optional(),
  playbackPreference: z
    .enum(["spoiler_free_audio", "youtube_iframe"])
    .default("spoiler_free_audio"),
});

export async function GET() {
  try {
    const repo = await getRepository();
    const rooms = await repo.listActiveOnlineRooms(12);
    return NextResponse.json({ rooms });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Error listando salas online.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = createRoomSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Datos inválidos para crear la sala." },
        { status: 400 }
      );
    }

    const input = parsed.data;
    const repo = await getRepository();
    const playlist = await repo.getPlaylistById(input.playlistId);
    if (!playlist) {
      return NextResponse.json(
        { error: "La playlist seleccionada no existe." },
        { status: 404 }
      );
    }

    // Generate unique 6-character code
    let roomCode = generateRoomCode();
    for (let attempt = 0; attempt < 6; attempt++) {
      const existing = await repo.getOnlineRoomByCode(roomCode);
      if (!existing) break;
      roomCode = generateRoomCode();
    }

    const now = new Date().toISOString();
    const modeDefaults = getPresetConfigForMode(input.gameMode);

    const room: OnlineRoomState = {
      roomCode,
      status: "lobby",
      hostDeviceSessionId: input.deviceSessionId,
      playlistId: playlist.id,
      playlistTitle: playlist.title,
      config: {
        targetSongs: input.targetSongs,
        clipDurationSeconds: input.clipDurationSeconds,
        gameMode: input.gameMode,
        cascadeSteal: input.cascadeSteal ?? modeDefaults.cascadeSteal,
        allowReplay: input.allowReplay ?? modeDefaults.allowReplay,
        maxReplaysPerTurn: modeDefaults.maxReplaysPerTurn,
        pointsPerHit: modeDefaults.pointsPerHit,
        missPenalty: input.missPenalty ?? modeDefaults.missPenalty,
        playbackPreference: input.playbackPreference,
      },
      participants: [
        {
          id: `part_${Date.now()}_host`,
          deviceSessionId: input.deviceSessionId,
          name: input.hostName,
          accentColor: input.hostAccentColor || PLAYER_ACCENT_PALETTE[0],
          isHost: true,
          joinedAt: now,
          lastSeenAt: now,
        },
      ],
      matchId: null,
      createdAt: now,
      updatedAt: now,
    };

    await repo.saveOnlineRoom(room);
    return NextResponse.json({ room }, { status: 201 });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Error creando la sala online.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
