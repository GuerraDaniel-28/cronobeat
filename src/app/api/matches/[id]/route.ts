import { NextResponse } from "next/server";
import { getRepository } from "@/db";
import { toClientMatchView } from "@/domain/clientView";
import { sealMatchSnapshot, unsealMatchSnapshot } from "@/lib/matchSnapshot";
import { ensureVerifiedPlayableCurrentSong } from "@/services/music/progressiveMatchGatekeeper";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const repo = await getRepository();
    let match = await repo.getMatchById(id);

    if (!match) {
      return NextResponse.json({ error: "Partida no encontrada." }, { status: 404 });
    }

    // If resuming an active turn whose current song was not yet AI-verified, verify before playing!
    if (
      match.status === "playing" &&
      match.currentSong &&
      match.currentSong.verificationStatus !== "ai_verified"
    ) {
      match = await ensureVerifiedPlayableCurrentSong(match, { repo });
      await repo.saveMatch(match);
    }

    return NextResponse.json({
      match: toClientMatchView(match),
      matchSnapshot: sealMatchSnapshot(match),
    });
  } catch (err) {
    console.error("GET /api/matches/[id] error:", err);
    return NextResponse.json({ error: "Error cargando la partida." }, { status: 500 });
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = (await request.json().catch(() => ({}))) as { matchSnapshot?: string };
    const snapshot = typeof body?.matchSnapshot === "string" ? body.matchSnapshot : "";

    if (!snapshot) {
      return NextResponse.json(
        { error: "No se proporcionó un respaldo de partida válido." },
        { status: 400 }
      );
    }

    const restored = unsealMatchSnapshot(snapshot, id);
    if (!restored) {
      return NextResponse.json(
        { error: "El respaldo de la partida no es válido o fue alterado." },
        { status: 400 }
      );
    }

    const repo = await getRepository();
    const existing = await repo.getMatchById(id);
    const chosen = existing && existing.updatedAt >= restored.updatedAt ? existing : restored;

    if (chosen === restored) {
      await repo.saveMatch(chosen);
    }

    return NextResponse.json({
      match: toClientMatchView(chosen),
      matchSnapshot: sealMatchSnapshot(chosen),
    });
  } catch (err) {
    console.error("POST /api/matches/[id] restore error:", err);
    return NextResponse.json({ error: "Error restaurando la partida." }, { status: 500 });
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const repo = await getRepository();
    await repo.deleteMatch(id);
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("DELETE /api/matches/[id] error:", err);
    return NextResponse.json({ error: "Error eliminando la partida." }, { status: 500 });
  }
}
