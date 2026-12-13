import type { MatchState, MultiplayerMode } from "./types";

// ============================================================================
// CRONOBEAT — Multiplayer Transport Architecture (Section 14)
//
// V1 executes via LocalPassAndPlayTransport on a single device.
// The same command/event protocol enables online rooms where each player joins
// from their own phone via a 6-character room code (e.g. Supabase Realtime or
// WebSocket channel) without changing a single line of game engine rules.
// ============================================================================

export type GameCommand =
  | { type: "SUBMIT_PLACEMENT"; playerId: string; intervalIndex: number }
  | { type: "BEGIN_STEAL_TURN" }
  | { type: "ADVANCE_AFTER_REVEAL" }
  | { type: "SKIP_UNPLAYABLE_SONG" }
  | { type: "REGISTER_REPLAY"; playerId: string }
  | { type: "FINISH_MATCH_EARLY" };

export interface RoomParticipant {
  playerId: string;
  name: string;
  seatOrder: number;
  connected: boolean;
  isHost: boolean;
}

export interface RoomDescriptor {
  roomCode: string;
  matchId: string;
  mode: MultiplayerMode;
  participants: RoomParticipant[];
}

export type MatchStateListener = (state: MatchState) => void;

/**
 * Transport contract separating how commands travel (local HTTP/memory vs
 * Supabase Realtime / WebSockets) from core game state transitions.
 */
export interface IMatchTransport {
  readonly mode: MultiplayerMode;
  getRoomDescriptor(state: MatchState): RoomDescriptor;
  subscribe(matchId: string, listener: MatchStateListener): () => void;
  dispatch(matchId: string, command: GameCommand): Promise<MatchState>;
}

/**
 * V1 Implementation: Single-device Pass-and-Play backed by the Next.js API
 * and relational persistence layer.
 */
export class LocalPassAndPlayTransport implements IMatchTransport {
  readonly mode: MultiplayerMode = "local_pass_and_play";
  private listeners = new Map<string, Set<MatchStateListener>>();

  getRoomDescriptor(state: MatchState): RoomDescriptor {
    return {
      roomCode: state.roomCode,
      matchId: state.id,
      mode: this.mode,
      participants: state.players.map((p, idx) => ({
        playerId: p.id,
        name: p.name,
        seatOrder: p.seatOrder,
        connected: true,
        isHost: idx === 0,
      })),
    };
  }

  subscribe(matchId: string, listener: MatchStateListener): () => void {
    const bucket = this.listeners.get(matchId) ?? new Set<MatchStateListener>();
    bucket.add(listener);
    this.listeners.set(matchId, bucket);
    return () => {
      bucket.delete(listener);
    };
  }

  async dispatch(matchId: string, command: GameCommand): Promise<MatchState> {
    const response = await fetch(`/api/matches/${encodeURIComponent(matchId)}/action`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(command),
    });

    if (!response.ok) {
      const payload = (await response.json().catch(() => ({}))) as { error?: string };
      throw new Error(payload.error || "Error al ejecutar la acción de la partida.");
    }

    const updated = (await response.json()) as { match: MatchState };
    const bucket = this.listeners.get(matchId);
    if (bucket) {
      for (const listener of bucket) {
        listener(updated.match);
      }
    }
    return updated.match;
  }
}

/**
 * Blueprint adapter for V2 Online Rooms (Supabase Realtime Broadcast + Presence).
 * Kept cleanly decoupled so switching to multi-device rooms only requires binding
 * Supabase channels and host-authoritative state broadcasts.
 */
export interface OnlineRoomProtocolSpec {
  channelPrefix: "cronobeat:room:";
  presenceEvent: "player_joined" | "player_left" | "player_ready";
  broadcastEvent: "match_state_patch" | "playback_sync" | "turn_action";
  antiSpoilerRule: "Server broadcasts BlindTrackView until status === 'revealing'";
}

export const ONLINE_ROOM_PROTOCOL_SPEC: OnlineRoomProtocolSpec = {
  channelPrefix: "cronobeat:room:",
  presenceEvent: "player_joined",
  broadcastEvent: "match_state_patch",
  antiSpoilerRule: "Server broadcasts BlindTrackView until status === 'revealing'",
};
