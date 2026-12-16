import { NextResponse } from "next/server";
import { z } from "zod";
import { getRepository } from "@/db";
import { PLAYER_ACCENT_PALETTE } from "@/domain/gameEngine";

const joinSchema = z.object({
  name: z.string().trim().min(1, "Escribe tu nombre.").max(28),
  accentColor: z.string().optional(),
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
    const parsed = joinSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Datos inválidos para unirte." },
        { status: 400 }
      );
    }

    const repo = await getRepository();
    const room = await repo.getOnlineRoomByCode(normalized);
    if (!room) {
      return NextResponse.json(
        { error: `La sala ${normalized} no existe o expiró.` },
        { status: 404 }
      );
    }

    const now = new Date().toISOString();
    const existing = room.participants.find(
      (p) => p.deviceSessionId === parsed.data.deviceSessionId
    );

    if (existing) {
      existing.name = parsed.data.name;
      if (parsed.data.accentColor) existing.accentColor = parsed.data.accentColor;
      existing.lastSeenAt = now;
      room.updatedAt = now;
      await repo.saveOnlineRoom(room);
      return NextResponse.json({ room, participant: existing });
    }

    if (room.status !== "lobby") {
      return NextResponse.json(
        { error: "Esta sala ya comenzó la partida. Pide al anfitrión una nueva sala." },
        { status: 409 }
      );
    }

    if (room.participants.length >= 12) {
      return NextResponse.json(
        { error: "La sala alcanzó el máximo de 12 jugadores." },
        { status: 409 }
      );
    }

    const nextParticipant = {
      id: `part_${Date.now()}_${Math.floor(Math.random() * 1e4).toString(36)}`,
      deviceSessionId: parsed.data.deviceSessionId,
      name: parsed.data.name,
      accentColor:
        parsed.data.accentColor ||
        PLAYER_ACCENT_PALETTE[room.participants.length % PLAYER_ACCENT_PALETTE.length],
      isHost: false,
      joinedAt: now,
      lastSeenAt: now,
    };

    room.participants.push(nextParticipant);
    room.updatedAt = now;
    await repo.saveOnlineRoom(room);

    return NextResponse.json({ room, participant: nextParticipant });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Error al unirse a la sala.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
