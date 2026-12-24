import { NextResponse } from "next/server";
import { z } from "zod";
import { getRepository } from "@/db";
import { toClientMatchView } from "@/domain/clientView";
import {
  advanceAfterReveal,
  beginStealTurn,
  finishMatchEarly,
  registerReplay,
  skipUnplayableSong,
  submitPlacement,
} from "@/domain/gameEngine";
import { sealMatchSnapshot, unsealMatchSnapshot } from "@/lib/matchSnapshot";
import { ensureVerifiedPlayableCurrentSong } from "@/services/music/progressiveMatchGatekeeper";

const actionSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("SUBMIT_PLACEMENT"),
    intervalIndex: z.number().int().min(0),
    playerId: z.string().optional(),
    deviceSessionId: z.string().optional(),
  }),
  z.object({
    type: z.literal("BEGIN_STEAL_TURN"),
    deviceSessionId: z.string().optional(),
  }),
  z.object({
    type: z.literal("ADVANCE_AFTER_REVEAL"),
    deviceSessionId: z.string().optional(),
  }),
  z.object({
    type: z.literal("SKIP_UNPLAYABLE_SONG"),
    reason: z.string().max(240).optional(),
    deviceSessionId: z.string().optional(),
  }),
  z.object({
    type: z.literal("REGISTER_REPLAY"),
    playerId: z.string().optional(),
    deviceSessionId: z.string().optional(),
  }),
  z.object({
    type: z.literal("FINISH_MATCH_EARLY"),
    deviceSessionId: z.string().optional(),
  }),
]);

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const rawBody = (await request.json()) as Record<string, unknown>;
    const incomingSnapshot =
      typeof rawBody?.matchSnapshot === "string" ? rawBody.matchSnapshot : "";
    const parsed = actionSchema.safeParse(rawBody);

    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Acción de juego inválida." },
        { status: 400 }
      );
    }

    const repo = await getRepository();
    let current = await repo.getMatchById(id);
    if (!current && incomingSnapshot) {
      const restored = unsealMatchSnapshot(incomingSnapshot, id);
      if (restored) {
        await repo.saveMatch(restored);
        current = restored;
      }
    }
    if (!current) {
      return NextResponse.json({ error: "Partida no encontrada." }, { status: 404 });
    }

    // Online multi-device turn guard
    if (current.multiplayerMode === "online_realtime") {
      const callerSession = parsed.data.deviceSessionId?.trim() || "";
      const activePlayer = current.players[current.activePlayerIndex];
      const hostPlayer = current.players[0];

      if (
        parsed.data.type === "SUBMIT_PLACEMENT" &&
        activePlayer?.deviceSessionId &&
        callerSession !== activePlayer.deviceSessionId
      ) {
        return NextResponse.json(
          {
            error: `Es el turno de ${activePlayer.name}. Espera tu turno en tu dispositivo.`,
          },
          { status: 403 }
        );
      }

      if (
        (parsed.data.type === "FINISH_MATCH_EARLY" ||
          parsed.data.type === "SKIP_UNPLAYABLE_SONG") &&
        hostPlayer?.deviceSessionId &&
        activePlayer?.deviceSessionId &&
        callerSession !== hostPlayer.deviceSessionId &&
        callerSession !== activePlayer.deviceSessionId
      ) {
        return NextResponse.json(
          {
            error: "Solo el anfitrión o el jugador en turno puede realizar esta acción.",
          },
          { status: 403 }
        );
      }
    }

    let nextState = current;
    let replayAllowed = true;

    switch (parsed.data.type) {
      case "SUBMIT_PLACEMENT":
        nextState = submitPlacement(current, parsed.data.intervalIndex);
        break;
      case "BEGIN_STEAL_TURN":
        nextState = beginStealTurn(current);
        break;
      case "ADVANCE_AFTER_REVEAL":
        nextState = advanceAfterReveal(current);
        if (nextState.status === "playing" && nextState.currentSong) {
          // Verify next turn's song with AI before playing; skip any track that cannot be verified!
          nextState = await ensureVerifiedPlayableCurrentSong(nextState, { repo });
        }
        break;
      case "SKIP_UNPLAYABLE_SONG":
        nextState = skipUnplayableSong(current, undefined, parsed.data.reason);
        if (nextState.status === "playing" && nextState.currentSong) {
          nextState = await ensureVerifiedPlayableCurrentSong(nextState, {
            repo,
            forceReverify: true,
          });
        }
        break;
      case "REGISTER_REPLAY": {
        const res = registerReplay(current);
        replayAllowed = res.allowed;
        nextState = res.state;
        break;
      }
      case "FINISH_MATCH_EARLY":
        nextState = finishMatchEarly(current);
        break;
    }

    await repo.saveMatch(nextState);

    return NextResponse.json({
      match: toClientMatchView(nextState),
      matchSnapshot: sealMatchSnapshot(nextState),
      replayAllowed,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Error procesando el turno.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
