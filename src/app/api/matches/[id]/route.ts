import { NextResponse } from "next/server";
import { getRepository } from "@/db";
import { toClientMatchView } from "@/domain/clientView";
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

    return NextResponse.json({ match: toClientMatchView(match) });
  } catch (err) {
    console.error("GET /api/matches/[id] error:", err);
    return NextResponse.json({ error: "Error cargando la partida." }, { status: 500 });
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
