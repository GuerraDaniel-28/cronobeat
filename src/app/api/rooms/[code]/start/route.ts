import { NextResponse } from "next/server";
import { z } from "zod";
import { getRepository } from "@/db";
import { toClientMatchView } from "@/domain/clientView";
import { createMatch } from "@/domain/gameEngine";
import { sealMatchSnapshot } from "@/lib/matchSnapshot";
import { ensureVerifiedPlayableCurrentSong } from "@/services/music/progressiveMatchGatekeeper";

const startSchema = z.object({
  deviceSessionId: z.string().trim().min(4).max(100),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ code: string }> }
) {
  try {
    const { code } = await context.params;
    const normalized = code.trim().toUpperCase();
    const body = await request.json();
    const parsed = startSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Sesión de anfitrión inválida." },
        { status: 400 }
      );
    }

    const repo = await getRepository();
    const room = await repo.getOnlineRoomByCode(normalized);
    if (!room) {
      return NextResponse.json(
        { error: `Sala ${normalized} no encontrada.` },
        { status: 404 }
      );
    }

    if (room.hostDeviceSessionId !== parsed.data.deviceSessionId) {
      return NextResponse.json(
        { error: "Solo el anfitrión de la sala puede iniciar la partida." },
        { status: 403 }
      );
    }

    if (room.matchId && room.status === "playing") {
      const existingMatch = await repo.getMatchById(room.matchId);
      if (existingMatch) {
        return NextResponse.json({ room, match: toClientMatchView(existingMatch) });
      }
    }

    if (room.participants.length < 2) {
      return NextResponse.json(
        {
          error:
            "Se necesitan al menos 2 jugadores conectados en la sala para comenzar.",
        },
        { status: 400 }
      );
    }

    const playlist = await repo.getPlaylistById(room.playlistId);
    if (!playlist || playlist.songs.length === 0) {
      return NextResponse.json(
        { error: "La playlist de la sala no tiene canciones disponibles." },
        { status: 400 }
      );
    }

    let match = createMatch({
      roomCode: room.roomCode,
      multiplayerMode: "online_realtime",
      players: room.participants.map((p) => ({
        name: p.name,
        accentColor: p.accentColor,
        deviceSessionId: p.deviceSessionId,
      })),
      config: {
        ...room.config,
        playlistId: playlist.id,
        playlistTitle: playlist.title,
      },
      songs: playlist.songs,
    });

    match = await ensureVerifiedPlayableCurrentSong(match, { repo });
    await repo.saveMatch(match);

    room.status = "playing";
    room.matchId = match.id;
    room.updatedAt = new Date().toISOString();
    await repo.saveOnlineRoom(room);

    return NextResponse.json(
      {
        room,
        match: toClientMatchView(match),
        matchSnapshot: sealMatchSnapshot(match),
      },
      { status: 201 }
    );
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "No se pudo iniciar la partida online.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
