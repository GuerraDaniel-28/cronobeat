import { NextResponse } from "next/server";
import { getRepository } from "@/db";

export async function GET(
  request: Request,
  context: { params: Promise<{ code: string }> }
) {
  try {
    const { code } = await context.params;
    const normalized = code.trim().toUpperCase();
    const repo = await getRepository();
    const room = await repo.getOnlineRoomByCode(normalized);

    if (!room) {
      return NextResponse.json(
        { error: `No encontramos ninguna sala con el código ${normalized}.` },
        { status: 404 }
      );
    }

    // Refresh presence timestamp if caller provides deviceSessionId
    const url = new URL(request.url);
    const deviceSessionId = url.searchParams.get("deviceSessionId")?.trim();
    if (deviceSessionId) {
      const participant = room.participants.find(
        (p) => p.deviceSessionId === deviceSessionId
      );
      if (participant) {
        participant.lastSeenAt = new Date().toISOString();
        await repo.saveOnlineRoom(room);
      }
    }

    return NextResponse.json({ room });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Error cargando la sala.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
